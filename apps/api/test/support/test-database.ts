/**
 * Location of the e2e test database.
 *
 * Tests never touch the development database: they use a sibling database whose name
 * ends with `_test` (created on demand). If DATABASE_URL already points at a `_test`
 * database (CI), it is used as is.
 */
export function testDatabaseUrl(databaseUrl = process.env.DATABASE_URL): string {
  if (!databaseUrl) throw new Error('DATABASE_URL must be set for e2e tests');
  const url = new URL(databaseUrl);
  const name = url.pathname.replace(/^\//, '');
  if (!name.endsWith('_test')) url.pathname = `/${name}_test`;
  return url.toString();
}
