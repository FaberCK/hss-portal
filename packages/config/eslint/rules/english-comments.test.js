// Tests for the `portal/english-comments` rule, run with the built-in Node test runner
// so the config package needs no build step and no test framework.
import { test } from 'node:test';
import { RuleTester } from 'eslint';
import { englishCommentsRule, findNonAsciiLetter } from './english-comments.js';

test('findNonAsciiLetter ignores ASCII text and non-letter symbols', () => {
  if (findNonAsciiLetter('Plain English comment -> with arrows → and – dashes') !== undefined) {
    throw new Error('expected no match');
  }
});

test('findNonAsciiLetter finds Polish diacritics', () => {
  if (findNonAsciiLetter('Komentarz po polsku: zażółć') !== 'ż') {
    throw new Error('expected to find "ż"');
  }
});

test('rule reports non-English comments', () => {
  const tester = new RuleTester();
  tester.run('english-comments', englishCommentsRule, {
    valid: ['// Resolve the scope first, then filter.\nconst a = 1;', '/** Box ─┐ diagram */'],
    invalid: [
      { code: '// Pobierz użytkownika\nconst a = 1;', errors: [{ messageId: 'nonEnglish' }] },
      { code: '/* Привет */', errors: [{ messageId: 'nonEnglish' }] },
    ],
  });
});
