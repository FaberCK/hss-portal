import { expect } from 'vitest';
import { type TestApp } from './app.js';

/** Base path of version 1 of the API. */
export const V1 = '/api/v1';

type Body = Record<string, unknown>;
/** A department at a property: assignment `id` plus its catalog `departmentId`. */
type Assigned = Body & { id: string; departmentId: string; propertyId: string };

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

  /** Adds an active department to an organization's catalog. */
  catalogDepartment(organizationId: string, overrides: Body = {}): Promise<Body & { id: string }> {
    return this.post('departments', {
      organizationId,
      code: this.next('DEP'),
      name: 'Test department',
      ...overrides,
    });
  }

  /**
   * Assigns catalog departments to a property, keeping the ones it already has, and
   * returns the department at the property for each.
   */
  async assign(propertyId: string, departmentIds: string[]): Promise<Assigned[]> {
    const current = await this.t.http().get(`${V1}/properties/${propertyId}/departments`);
    expect(current.status, JSON.stringify(current.body)).toBe(200);
    const existing = (current.body as { items: Array<{ departmentId: string }> }).items.map(
      (item) => item.departmentId,
    );
    const res = await this.t
      .http()
      .put(`${V1}/properties/${propertyId}/departments`)
      .send({ departmentIds: [...new Set([...existing, ...departmentIds])] });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const items = (res.body as { items: Assigned[] }).items;
    return departmentIds.map((id) => items.find((item) => item.departmentId === id)!);
  }

  /**
   * Creates a catalog department in the property's organization and assigns it: the
   * department at the property (its `id` is what memberships and grants use).
   */
  async department(propertyId: string, overrides: Body = {}): Promise<Assigned> {
    const property = await this.t.http().get(`${V1}/properties/${propertyId}`);
    expect(property.status, JSON.stringify(property.body)).toBe(200);
    const catalog = await this.catalogDepartment(
      (property.body as { organizationId: string }).organizationId,
      overrides,
    );
    const [assigned] = await this.assign(propertyId, [catalog.id]);
    return assigned!;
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
    department: Assigned;
  }> {
    const organization = await this.organization();
    const division = await this.division(organization.id);
    const property = await this.property(division.id);
    const department = await this.department(property.id);
    return { organization, division, property, department };
  }
}
