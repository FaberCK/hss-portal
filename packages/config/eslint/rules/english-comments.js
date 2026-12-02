/**
 * ESLint rule `portal/english-comments`.
 *
 * The project rule is "all code comments are written in English". Detecting the
 * language of free text reliably is out of reach for a linter, so this rule uses a
 * cheap, high-signal heuristic instead: English prose uses only ASCII letters, so a
 * comment containing a non-ASCII *letter* (Polish diacritics, Cyrillic, CJK, ...) is
 * almost certainly written in another language and is reported.
 *
 * Non-letter symbols (arrows, dashes, box-drawing characters, emoji) are allowed
 * because they are common in technical English comments and diagrams.
 */

/** Highest code point of the ASCII range. */
const ASCII_MAX = 0x7f;
const LETTER = /\p{L}/u;

/**
 * Returns the first non-ASCII letter in `text`, or `undefined` if there is none.
 * @param {string} text
 * @returns {string | undefined}
 */
export function findNonAsciiLetter(text) {
  for (const char of text) {
    if ((char.codePointAt(0) ?? 0) > ASCII_MAX && LETTER.test(char)) {
      return char;
    }
  }
  return undefined;
}

/** @type {import('eslint').Rule.RuleModule} */
export const englishCommentsRule = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Require code comments to be written in English (reports non-ASCII letters in comments).',
    },
    schema: [],
    messages: {
      nonEnglish:
        'Comments must be written in English (found non-ASCII letter "{{char}}"). User-facing text belongs in the i18n catalogs.',
    },
  },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          const char = findNonAsciiLetter(comment.value);
          if (char !== undefined) {
            context.report({ loc: comment.loc, messageId: 'nonEnglish', data: { char } });
          }
        }
      },
    };
  },
};
