import { describe, expect, it } from 'vitest';
import { listQuerySchema } from '../common/pagination.js';
import {
  createPropertySchema,
  createOrganizationSchema,
  replaceHubPropertiesSchema,
  unitCodeSchema,
} from './org.schemas.js';

describe('unitCodeSchema', () => {
  it('trims and upper-cases codes', () => {
    expect(unitCodeSchema.parse('  gdn-01 ')).toBe('GDN-01');
  });

  it('rejects empty codes and unsupported characters', () => {
    expect(unitCodeSchema.safeParse('').success).toBe(false);
    expect(unitCodeSchema.safeParse('A B').success).toBe(false);
    expect(unitCodeSchema.safeParse('-LEADING').success).toBe(false);
    expect(unitCodeSchema.safeParse('X'.repeat(33)).success).toBe(false);
  });
});

describe('createOrganizationSchema', () => {
  it('accepts a supported locale and a valid time zone', () => {
    const parsed = createOrganizationSchema.parse({
      name: ' Acme ',
      code: 'acme',
      defaultLocale: 'pl',
      defaultTimezone: 'Europe/Warsaw',
    });
    expect(parsed).toEqual({
      name: 'Acme',
      code: 'ACME',
      defaultLocale: 'pl',
      defaultTimezone: 'Europe/Warsaw',
    });
  });

  it('rejects unknown locales and time zones', () => {
    const base = { name: 'A', code: 'A', defaultLocale: 'en', defaultTimezone: 'UTC' };
    expect(createOrganizationSchema.safeParse({ ...base, defaultLocale: 'xx' }).success).toBe(
      false,
    );
    expect(
      createOrganizationSchema.safeParse({ ...base, defaultTimezone: 'Mars/Olympus' }).success,
    ).toBe(false);
  });
});

describe('createPropertySchema', () => {
  it('requires a UUID parent', () => {
    expect(
      createPropertySchema.safeParse({ divisionId: 'not-a-uuid', name: 'F', code: 'F' }).success,
    ).toBe(false);
  });
});

describe('replaceHubPropertiesSchema', () => {
  it('rejects duplicate property ids', () => {
    const id = '0190c3b0-0000-7000-8000-000000000001';
    expect(replaceHubPropertiesSchema.safeParse({ propertyIds: [id, id] }).success).toBe(false);
    expect(replaceHubPropertiesSchema.safeParse({ propertyIds: [id] }).success).toBe(true);
  });
});

describe('listQuerySchema', () => {
  it('coerces query-string numbers and applies defaults', () => {
    expect(listQuerySchema.parse({ page: '2' })).toEqual({ page: 2, pageSize: 25, order: 'asc' });
  });

  it('caps the page size', () => {
    expect(listQuerySchema.safeParse({ pageSize: '101' }).success).toBe(false);
  });
});
