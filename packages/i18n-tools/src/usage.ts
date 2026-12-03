import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/** A translation call whose key could not be determined statically. */
export interface DynamicUsage {
  /** `path:line` of the call. */
  location: string;
  /** Namespace bound to the translator, if known. */
  namespace: string | undefined;
  /**
   * Static start of the full key: the namespace plus, for a template literal, its head
   * (`useTranslations('errors')` + `` t(`codes.${code}`) `` gives `errors.codes.`);
   * undefined when nothing is static.
   */
  prefix?: string;
}

/** Keys referenced by source code. */
export interface UsageReport {
  /** Fully qualified keys (`namespace.key`) used with a literal key. */
  used: Set<string>;
  /** Calls with computed keys/namespaces; they are reported so they can be reviewed. */
  dynamic: DynamicUsage[];
}

/** next-intl functions that return a translator bound to an optional namespace. */
const TRANSLATOR_FACTORIES = new Set(['useTranslations', 'getTranslations']);
/** Translator methods that take a key as their first argument. */
const TRANSLATOR_METHODS = new Set(['rich', 'markup', 'raw', 'has']);

/**
 * Collects the translation keys used in `.ts`/`.tsx` files under `roots`.
 *
 * Uses the TypeScript checker rather than regexes so that each `t(...)` call is linked
 * to the exact `const t = useTranslations('ns')` declaration it refers to, even when
 * several functions in one file bind `t` to different namespaces.
 * @param roots Absolute directories to scan.
 * @param repoRoot Used to print short, relative locations.
 */
export function collectUsage(roots: string[], repoRoot: string): UsageReport {
  const files = roots.flatMap((root) => listSourceFiles(root));
  const report: UsageReport = { used: new Set(), dynamic: [] };
  if (files.length === 0) return report;

  // noResolve: only local bindings matter, so imports need not be resolved (fast).
  const program = ts.createProgram(files, {
    noResolve: true,
    noEmit: true,
    allowJs: false,
    jsx: ts.JsxEmit.Preserve,
    target: ts.ScriptTarget.ES2022,
  });
  const checker = program.getTypeChecker();
  const scanned = new Set(files.map((file) => path.resolve(file)));

  for (const sourceFile of program.getSourceFiles()) {
    // Skip lib.d.ts and other files the compiler added on its own.
    if (!scanned.has(path.resolve(sourceFile.fileName))) continue;

    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        inspectCall(node, sourceFile, checker, report, repoRoot);
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  return report;
}

function inspectCall(
  call: ts.CallExpression,
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker,
  report: UsageReport,
  repoRoot: string,
): void {
  // Accept both `t('key')` and `t.rich('key', ...)`.
  let translatorId: ts.Identifier | undefined;
  if (ts.isIdentifier(call.expression)) {
    translatorId = call.expression;
  } else if (
    ts.isPropertyAccessExpression(call.expression) &&
    ts.isIdentifier(call.expression.expression) &&
    TRANSLATOR_METHODS.has(call.expression.name.text)
  ) {
    translatorId = call.expression.expression;
  }
  if (!translatorId) return;

  const binding = resolveTranslatorBinding(translatorId, checker);
  if (!binding) return;

  const location = () => {
    const { line } = sourceFile.getLineAndCharacterOfPosition(call.getStart(sourceFile));
    return `${path.relative(repoRoot, sourceFile.fileName).split(path.sep).join('/')}:${line + 1}`;
  };

  // `t(\`x.${y}\` as SomeKey)`: the cast only satisfies next-intl's typed keys.
  const keyArg = call.arguments[0] ? skipCasts(call.arguments[0]) : undefined;
  const key = keyArg ? literalText(keyArg) : undefined;
  if (binding.dynamicNamespace || key === undefined) {
    // Static part known so far: the namespace plus a template literal's head.
    const head = keyArg && ts.isTemplateExpression(keyArg) ? keyArg.head.text : '';
    const known = binding.namespace ? `${binding.namespace}.${head}` : head;
    const prefix = !binding.dynamicNamespace && known ? known : undefined;
    report.dynamic.push({ location: location(), namespace: binding.namespace, prefix });
    return;
  }
  report.used.add(binding.namespace ? `${binding.namespace}.${key}` : key);
}

interface TranslatorBinding {
  namespace: string | undefined;
  dynamicNamespace: boolean;
}

/**
 * Follows `identifier` to its declaration and, if it is
 * `const x = [await] useTranslations|getTranslations(<namespace>)`, returns the namespace.
 */
function resolveTranslatorBinding(
  identifier: ts.Identifier,
  checker: ts.TypeChecker,
): TranslatorBinding | undefined {
  const declaration = checker.getSymbolAtLocation(identifier)?.valueDeclaration;
  if (!declaration || !ts.isVariableDeclaration(declaration) || !declaration.initializer) {
    return undefined;
  }
  let init: ts.Expression = declaration.initializer;
  if (ts.isAwaitExpression(init)) init = init.expression;
  if (
    !ts.isCallExpression(init) ||
    !ts.isIdentifier(init.expression) ||
    !TRANSLATOR_FACTORIES.has(init.expression.text)
  ) {
    return undefined;
  }

  const arg = init.arguments[0];
  if (!arg) return { namespace: undefined, dynamicNamespace: false };

  // getTranslations({ locale, namespace: 'x' })
  if (ts.isObjectLiteralExpression(arg)) {
    const prop = arg.properties.find(
      (p): p is ts.PropertyAssignment =>
        ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'namespace',
    );
    if (!prop) return { namespace: undefined, dynamicNamespace: false };
    const namespace = literalText(prop.initializer);
    return { namespace, dynamicNamespace: namespace === undefined };
  }

  const namespace = literalText(arg);
  return { namespace, dynamicNamespace: namespace === undefined };
}

function skipCasts(node: ts.Expression): ts.Expression {
  let current = node;
  while (
    ts.isAsExpression(current) ||
    ts.isParenthesizedExpression(current) ||
    ts.isSatisfiesExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function literalText(node: ts.Expression): string | undefined {
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)
    ? node.text
    : undefined;
}

function listSourceFiles(dir: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const entry of entries) {
    if (entry === 'node_modules' || entry.startsWith('.')) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...listSourceFiles(full));
    } else if (
      /\.tsx?$/.test(entry) &&
      !/\.(spec|test)\.tsx?$/.test(entry) &&
      !entry.endsWith('.d.ts')
    ) {
      files.push(path.normalize(full));
    }
  }
  return files;
}
