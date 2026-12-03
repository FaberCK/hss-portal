import { expect } from 'vitest';
import { type TestApp } from './app.js';

/** Base path of version 1 of the API. */
export const V1 = '/api/v1';

type Body = Record<string, unknown>;

/**
 * Creates units through the public API (not the database), so fixtures go through the
 * same validation, locking and audit code as real requests.
 */
export class OrgFixtures {
  private seq = 0;

  constructor(private readonly t: TestApp) {}

  private next(prefix: string): string {
    this.seq += 1;
    return `${prefix}${this.seq}`;
  }

  private async post(path: string, body: Body): Promise<Body & { id: string }> {
    const res = await this.t.http().post(`${V1}/${path}`).send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as Body & { id: string };
  }

  /** Creates an active organization. */
  organization(overrides: Body = {}): Promise<Body & { id: string }> {
    return this.post('organizations', {
      code: this.next('ORG'),
      name: 'Test organization',
      defaultLocale: 'en',
      defaultTimezone: 'Europe/Warsaw',
      ...overrides,
    });
  }

  /** Creates an active division. */
  division(organizationId: string, overrides: Body = {}): Promise<Body & { id: string }> {
    return this.post('divisions', {
      organizationId,
      code: this.next('DIV'),
      name: 'Test division',
      ...overrides,
    });
  }

  /** Creates an active property. */
  property(divisionId: string, overrides: Body = {}): Promise<Body & { id: string }> {
    return this.post('properties', {
      divisionId,
      code: this.next('PROP'),
      name: 'Test property',
      ...overrides,
    });
  }

  /** Creates an active department. */
  department(propertyId: string, overrides: Body = {}): Promise<Body & { id: string }> {
    return this.post('departments', {
      propertyId,
      code: this.next('DEP'),
      name: 'Test department',
      ...overrides,
    });
  }

  /** Creates an active, empty HUB. */
  hub(organizationId: string, overrides: Body = {}): Promise<Body & { id: string }> {
    return this.post('hubs', {
      organizationId,
      code: this.next('HUB'),
      name: 'Test HUB',
      ...overrides,
    });
  }

  /** Organization → division → property → department chain. */
  async chain(): Promise<{
    organization: Body & { id: string };
    division: Body & { id: string };
    property: Body & { id: string };
    department: Body & { id: string };
  }> {
    const organization = await this.organization();
    const division = await this.division(organization.id);
    const property = await this.property(division.id);
    const department = await this.department(property.id);
    return { organization, division, property, department };
  }
}
