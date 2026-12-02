import { type MessageFormatElement, TYPE, parse } from '@formatjs/icu-messageformat-parser';

/** Result of validating one ICU message. */
export type IcuParseResult = { ok: true; arguments: Set<string> } | { ok: false; error: string };

/**
 * Parses an ICU MessageFormat string and collects the names of its arguments
 * (`{name}`, `{count, plural, ...}`, `<tag>...</tag>`), including nested ones.
 *
 * The argument set lets the checker spot translations that dropped or renamed a
 * placeholder, which would otherwise only show up at runtime.
 * @param message The raw message.
 */
export function parseIcu(message: string): IcuParseResult {
  try {
    const ast = parse(message);
    const names = new Set<string>();
    collectArguments(ast, names);
    return { ok: true, arguments: names };
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
}

function collectArguments(elements: MessageFormatElement[], names: Set<string>): void {
  for (const element of elements) {
    switch (element.type) {
      case TYPE.argument:
      case TYPE.number:
      case TYPE.date:
      case TYPE.time:
        names.add(element.value);
        break;
      case TYPE.select:
      case TYPE.plural:
        names.add(element.value);
        for (const option of Object.values(element.options)) {
          collectArguments(option.value, names);
        }
        break;
      case TYPE.tag:
        names.add(element.value);
        collectArguments(element.children, names);
        break;
      default:
        break;
    }
  }
}
