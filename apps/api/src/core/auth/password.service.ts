import { HttpStatus, Injectable, type OnModuleInit } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import {
  ErrorCode,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  type PasswordWeakness,
} from '@portal/shared';
import { dictionary } from '@zxcvbn-ts/language-common';
import { AppException } from '../../common/errors/app.exception.js';

/**
 * The most common passwords (about 49k entries from the zxcvbn-ts dictionary), lower-cased
 * for case-insensitive matching. Loaded once per process.
 */
const COMMON_PASSWORDS: ReadonlySet<string> = new Set(
  dictionary['passwords-common'].map((entry) => entry.toLowerCase()),
);

/** Shortest e-mail name worth checking for (shorter ones match by accident). */
const MIN_EMAIL_NAME_LENGTH = 4;

/**
 * Hashes and verifies passwords and enforces the password policy (plan.md section 8).
 *
 * Hashing uses argon2id with the library defaults (m=19 MiB, t=2, p=1), which match the
 * OWASP recommendation. Parameters are stored inside each hash, so they can be raised
 * later without invalidating existing passwords.
 */
@Injectable()
export class PasswordService implements OnModuleInit {
  /**
   * A real hash of a random value, verified when the e-mail is unknown, so a failed
   * sign-in takes the same time whether or not the account exists (no enumeration via
   * timing).
   */
  private dummyHash = '';

  /** Prepares the dummy hash. */
  async onModuleInit(): Promise<void> {
    this.dummyHash = await hash(crypto.randomUUID());
  }

  /**
   * Hashes a password with argon2id.
   * @param password Plain-text password (already validated).
   */
  hash(password: string): Promise<string> {
    return hash(password);
  }

  /**
   * Checks a password against a stored hash. With a null hash (unknown user, or an
   * invited user without a password) it still spends the time of a real verification
   * and returns false.
   * @param passwordHash Stored hash or null.
   * @param password Candidate password.
   */
  async verify(passwordHash: string | null, password: string): Promise<boolean> {
    if (passwordHash === null) {
      await verify(this.dummyHash, password).catch(() => false);
      return false;
    }
    try {
      return await verify(passwordHash, password);
    } catch {
      // A malformed stored hash must not turn into a 500 or, worse, a successful login.
      return false;
    }
  }

  /**
   * Lists the policy violations of a new password (empty when acceptable).
   * @param password The new password.
   * @param context The account's e-mail and, for a change, its current password hash.
   */
  async findWeaknesses(
    password: string,
    context: { email: string; currentHash?: string | null },
  ): Promise<PasswordWeakness[]> {
    const reasons: PasswordWeakness[] = [];
    if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
      reasons.push('TOO_SHORT');
    }
    const lower = password.toLowerCase();
    if (COMMON_PASSWORDS.has(lower)) reasons.push('TOO_COMMON');
    const emailName = context.email.split('@')[0]?.toLowerCase() ?? '';
    if (emailName.length >= MIN_EMAIL_NAME_LENGTH && lower.includes(emailName)) {
      reasons.push('CONTAINS_EMAIL');
    }
    if (context.currentHash && (await this.verify(context.currentHash, password))) {
      reasons.push('SAME_AS_CURRENT');
    }
    return reasons;
  }

  /**
   * Throws `AUTH_PASSWORD_TOO_WEAK` (422) with the reasons when the password is not
   * acceptable.
   * @param password The new password.
   * @param context See {@link findWeaknesses}.
   */
  async assertAcceptable(
    password: string,
    context: { email: string; currentHash?: string | null },
  ): Promise<void> {
    const reasons = await this.findWeaknesses(password, context);
    if (reasons.length > 0) {
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        ErrorCode.AUTH_PASSWORD_TOO_WEAK,
        'The password does not meet the password policy',
        { reasons },
      );
    }
  }
}
