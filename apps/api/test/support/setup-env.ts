import { testDatabaseUrl } from './test-database.js';

// Runs in every e2e worker before the test files are imported, so the app's config
// (read when AppModule initializes) points at the test database.
process.env.DATABASE_URL = testDatabaseUrl();
process.env.LOG_LEVEL = 'silent';
// The demo subsystem is the fixture of the grant and permission tests.
process.env.ENABLE_DEMO_SUBSYSTEM = 'true';

// Rate-limit counters live in Redis; tests use their own logical database (flushed
// between tests) so they never touch development data.
const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://redis:6379/0');
redisUrl.pathname = '/15';
process.env.REDIS_URL = redisUrl.toString();
