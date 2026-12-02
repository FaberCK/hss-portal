// Prisma CLI configuration (migrations, seed, datasource). The application itself
// connects through the pg driver adapter in src/prisma/prisma.service.ts.
//
// No dotenv: inside the containers the environment is injected by docker compose.
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? '',
  },
});
