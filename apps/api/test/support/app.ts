import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';

/** A booted application plus helpers shared by the e2e suites. */
export interface TestApp {
  app: NestFastifyApplication;
  prisma: PrismaService;
  /** Supertest agent bound to the app. */
  http: () => ReturnType<typeof request>;
}

/** Boots the full AppModule with the production URL layout (`configureApp`). */
export async function createTestApp(): Promise<TestApp> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  configureApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return { app, prisma: app.get(PrismaService), http: () => request(app.getHttpServer()) };
}

/** Empties every application table (fast, resets nothing else). */
export async function resetDatabase(prisma: PrismaService): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE hub_facilities, hubs, departments, facilities, divisions, organizations, audit_logs CASCADE',
  );
}
