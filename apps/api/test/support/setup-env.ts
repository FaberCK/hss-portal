import { testDatabaseUrl } from './test-database.js';

// Runs in every e2e worker before the test files are imported, so the app's config
// (read when AppModule initializes) points at the test database.
process.env.DATABASE_URL = testDatabaseUrl();
process.env.LOG_LEVEL = 'silent';
