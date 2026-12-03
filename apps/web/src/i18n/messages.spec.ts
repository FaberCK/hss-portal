import { readdirSync } from 'node:fs';
import path from 'node:path';
import { SUPPORTED_LOCALES } from '@portal/shared';
import { describe, expect, it } from 'vitest';
import { NAMESPACES, loadMessages, mergeMessages } from './messages';

const messagesDir = path.resolve(import.meta.dirname, '../../messages');

describe('mergeMessages', () => {
  it('overrides leaves and keeps keys missing from the override', () => {
    const merged = mergeMessages(
      { a: 'A', nested: { b: 'B', c: 'C' } },
      { a: 'A2', nested: { b: 'B2' } },
    );
    expect(merged).toEqual({ a: 'A2', nested: { b: 'B2', c: 'C' } });
  });

  it('does not mutate its inputs', () => {
    const base = { nested: { b: 'B' } };
    mergeMessages(base, { nested: { b: 'X' } });
    expect(base).toEqual({ nested: { b: 'B' } });
  });
});

describe('NAMESPACES', () => {
  it('matches the catalog files of every supported locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const files = readdirSync(path.join(messagesDir, locale))
        .filter((file) => file.endsWith('.json'))
        .map((file) => file.replace(/\.json$/, ''))
        .sort();
      expect(files, `messages/${locale}`).toEqual([...NAMESPACES].sort());
    }
  });
});

describe('loadMessages', () => {
  it('loads every namespace for every supported locale', async () => {
    for (const locale of SUPPORTED_LOCALES) {
      const messages = (await loadMessages(locale)) as unknown as Record<string, object>;
      for (const namespace of NAMESPACES) {
        const value = namespace
          .split('.')
          .reduce<unknown>((node, segment) => (node as Record<string, unknown>)[segment], messages);
        expect(value, `${locale}: ${namespace}`).toBeTypeOf('object');
      }
    }
  });
});
