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

interface SeedFacility {
  code: string;
  name: string;
  address: string;
  departments: Array<{ code: string; name: string }>;
}

interface SeedDivision {
  code: string;
  name: string;
  facilities: SeedFacility[];
}

/** Departments every demo facility gets. */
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
    facilities: [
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
    facilities: [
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
    facilityCodes: ['GDN', 'KTW'],
  },
  {
    code: 'MANUFACTURING',
    name: 'Manufacturing HUB',
    description: 'Plants with production lines.',
    facilityCodes: ['OLS', 'KRK', 'KTW'],
  },
];

async function seed(prisma: PrismaClient): Promise<void> {
  const organization = await prisma.organization.upsert({
    where: { code: ORGANIZATION.code },
    update: {},
    create: ORGANIZATION,
  });

  const facilityIds = new Map<string, string>();
  for (const division of DIVISIONS) {
    const savedDivision = await prisma.division.upsert({
      where: { organizationId_code: { organizationId: organization.id, code: division.code } },
      update: {},
      create: { organizationId: organization.id, code: division.code, name: division.name },
    });
    for (const facility of division.facilities) {
      const savedFacility = await prisma.facility.upsert({
        where: { divisionId_code: { divisionId: savedDivision.id, code: facility.code } },
        update: {},
        create: {
          organizationId: organization.id,
          divisionId: savedDivision.id,
          code: facility.code,
          name: facility.name,
          address: facility.address,
        },
      });
      facilityIds.set(facility.code, savedFacility.id);
      for (const department of facility.departments) {
        await prisma.department.upsert({
          where: { facilityId_code: { facilityId: savedFacility.id, code: department.code } },
          update: {},
          create: {
            organizationId: organization.id,
            facilityId: savedFacility.id,
            code: department.code,
            name: department.name,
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
    for (const facilityCode of hub.facilityCodes) {
      const facilityId = facilityIds.get(facilityCode);
      if (!facilityId) throw new Error(`Unknown facility code in seed: ${facilityCode}`);
      await prisma.hubFacility.upsert({
        where: { hubId_facilityId: { hubId: savedHub.id, facilityId } },
        update: {},
        create: { hubId: savedHub.id, facilityId },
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
    });
    console.log(`Super Admin seed: ${superAdmin}`);
    await seed(prisma);
    console.log('Demo organizational structure is in place (organization ACME).');
  } finally {
    await prisma.$disconnect();
  }
}

await main();
