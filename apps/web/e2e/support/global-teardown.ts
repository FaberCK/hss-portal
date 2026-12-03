import { removeTestUsers } from './db';

/** Disables the accounts the browser tests created. */
export default async function globalTeardown(): Promise<void> {
  await removeTestUsers();
}
