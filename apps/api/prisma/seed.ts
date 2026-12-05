/**
 * Development seed: the first Super Admin (from `SEED_SUPERADMIN_*`, same code as the
 * production seed) and a demo organizational structure (plan.md Phases 1-2).
 *
 * Idempotent: every unit is upserted by its natural key, so running the seed twice
 * changes nothing. Refuses to run in production, where the structure is entered by a
 * SUPER_ADMIN. Writes no audit entries: seed data is not a user action.
 *
 * Run with `make seed` (or `pnpm --filter @portal/api db:seed`).
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { ensureSuperAdmin } from '../src/core/users/super-admin.seed.js';
import { PrismaClient } from '../src/generated/prisma/client.js';

interface SeedProperty {
  code: string;
  name: string;
  address: string;
  departments: Array<{ code: string; name: string }>;
}

interface SeedDivision {
  code: string;
  name: string;
  properties: SeedProperty[];
}

/** Departments every demo property gets. */
const STANDARD_DEPARTMENTS = [
  { code: 'PROD', name: 'Production' },
  { code: 'WH', name: 'Warehouse' },
  { code: 'QA', name: 'Quality Assurance' },
  { code: 'HR', name: 'Human Resources' },
];

const ORGANIZATION = {
  code: 'ACME',
  name: 'ACME Group',
  defaultLocale: 'en',
  defaultTimezone: 'Europe/Warsaw',
};

const DIVISIONS: SeedDivision[] = [
  {
    code: 'NORTH',
    name: 'North Division',
    properties: [
      {
        code: 'GDN',
        name: 'Gdansk Plant',
        address: '1 Harbour Street, Gdansk',
        departments: STANDARD_DEPARTMENTS,
      },
      {
        code: 'OLS',
        name: 'Olsztyn Plant',
        address: '12 Lake Road, Olsztyn',
        departments: STANDARD_DEPARTMENTS,
      },
    ],
  },
  {
    code: 'SOUTH',
    name: 'South Division',
    properties: [
      {
        code: 'KRK',
        name: 'Krakow Plant',
        address: '5 Castle Avenue, Krakow',
        departments: STANDARD_DEPARTMENTS,
      },
      {
        code: 'KTW',
        name: 'Katowice Plant',
        address: '30 Mine Street, Katowice',
        departments: STANDARD_DEPARTMENTS,
      },
    ],
  },
];

/** HUBs deliberately span divisions: that is what distinguishes them from divisions. */
const HUBS = [
  {
    code: 'LOGISTICS',
    name: 'Logistics HUB',
    description: 'Shared transport and warehousing.',
    propertyCodes: ['GDN', 'KTW'],
  },
  {
    code: 'MANUFACTURING',
    name: 'Manufacturing HUB',
    description: 'Plants with production lines.',
    propertyCodes: ['OLS', 'KRK', 'KTW'],
  },
];

async function seed(prisma: PrismaClient): Promise<void> {
  const organization = await prisma.organization.upsert({
    where: { code: ORGANIZATION.code },
    update: {},
    create: ORGANIZATION,
  });

  const propertyIds = new Map<string, string>();
  for (const division of DIVISIONS) {
    const savedDivision = await prisma.division.upsert({
      where: { organizationId_code: { organizationId: organization.id, code: division.code } },
      update: {},
      create: { organizationId: organization.id, code: division.code, name: division.name },
    });
    for (const property of division.properties) {
      const savedProperty = await prisma.property.upsert({
        where: { divisionId_code: { divisionId: savedDivision.id, code: property.code } },
        update: {},
        create: {
          organizationId: organization.id,
          divisionId: savedDivision.id,
          code: property.code,
          name: property.name,
          address: property.address,
        },
      });
      propertyIds.set(property.code, savedProperty.id);
      for (const department of property.departments) {
        // Departments come from the organization's catalog (Phase 6a); the same code at
        // two properties is one catalog department assigned twice.
        const catalog = await prisma.department.upsert({
          where: {
            organizationId_code: { organizationId: organization.id, code: department.code },
          },
          update: {},
          create: { organizationId: organization.id, code: department.code, name: department.name },
        });
        await prisma.propertyDepartment.upsert({
          where: {
            propertyId_departmentId: { propertyId: savedProperty.id, departmentId: catalog.id },
          },
          update: {},
          create: {
            organizationId: organization.id,
            propertyId: savedProperty.id,
            departmentId: catalog.id,
          },
        });
      }
    }
  }

  for (const hub of HUBS) {
    const savedHub = await prisma.hub.upsert({
      where: { organizationId_code: { organizationId: organization.id, code: hub.code } },
      update: {},
      create: {
        organizationId: organization.id,
        code: hub.code,
        name: hub.name,
        description: hub.description,
      },
    });
    for (const propertyCode of hub.propertyCodes) {
      const propertyId = propertyIds.get(propertyCode);
      if (!propertyId) throw new Error(`Unknown property code in seed: ${propertyCode}`);
      await prisma.hubProperty.upsert({
        where: { hubId_propertyId: { hubId: savedHub.id, propertyId } },
        update: {},
        create: { hubId: savedHub.id, propertyId },
      });
    }
  }
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('The demo seed must not run in production.');
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set.');

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    const superAdmin = await ensureSuperAdmin(prisma, {
      email: process.env.SEED_SUPERADMIN_EMAIL,
      password: process.env.SEED_SUPERADMIN_PASSWORD,
      eid: process.env.SEED_SUPERADMIN_EID,
    });
    console.log(`Super Admin seed: ${superAdmin}`);
    await seed(prisma);
    console.log('Demo organizational structure is in place (organization ACME).');
  } finally {
    await prisma.$disconnect();
  }
}

await main();
