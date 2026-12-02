import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { errors as joseErrors, jwtVerify, SignJWT } from 'jose';
import { APP_CONFIG } from '../../config/config.module.js';
import { type AppConfig } from '../../config/env.js';

/** Issuer/audience pinned in every access token, so tokens of other systems that happen
 * to share the secret are never accepted. */
const ISSUER = 'portal-api';
const AUDIENCE = 'portal';
const ALGORITHM = 'HS256';

/** Identity carried by an access token. Everything else is loaded from the database. */
export interface AccessTokenClaims {
  userId: string;
  /** Session family id (`sid`). */
  sessionId: string;
}

/** Result of verifying an access token. */
export type AccessTokenResult =
  { status: 'valid'; claims: AccessTokenClaims } | { status: 'expired' } | { status: 'invalid' };

/**
 * Creates and checks the credentials used by authentication.
 *
 * - Access tokens: short-lived JWTs (HS256) with only the user id and session id. They
 *   are deliberately minimal: `JwtAuthGuard` re-reads the user and session on every
 *   request, so nothing in the token can go stale.
 * - Opaque tokens (refresh tokens, reset and invitation links): 256 random bits,
 *   base64url. Only their SHA-256 is stored, so a database leak does not expose usable
 *   tokens. SHA-256 (not a slow hash) is fine because the tokens are random, not guessable.
 */
@Injectable()
export class TokenService {
  private readonly secret: Uint8Array;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.secret = new TextEncoder().encode(config.auth.accessSecret);
  }

  /** Lifetime of access tokens in seconds (also the access cookie's max age). */
  get accessTtlSeconds(): number {
    return this.config.auth.accessTtlSeconds;
  }

  /**
   * Signs an access token.
   * @param claims User and session the token stands for.
   */
  async signAccessToken(claims: AccessTokenClaims): Promise<string> {
    return new SignJWT({ sid: claims.sessionId })
      .setProtectedHeader({ alg: ALGORITHM })
      .setSubject(claims.userId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${this.config.auth.accessTtlSeconds}s`)
      .sign(this.secret);
  }

  /**
   * Verifies signature, algorithm, issuer, audience and expiry of an access token.
   * Distinguishes "expired" (the client should refresh) from "invalid" (sign in again).
   * @param token The raw JWT from the cookie.
   */
  async verifyAccessToken(token: string): Promise<AccessTokenResult> {
    try {
      const { payload } = await jwtVerify(token, this.secret, {
        algorithms: [ALGORITHM],
        issuer: ISSUER,
        audience: AUDIENCE,
      });
      const sid = payload.sid;
      if (typeof payload.sub !== 'string' || typeof sid !== 'string') {
        return { status: 'invalid' };
      }
      return { status: 'valid', claims: { userId: payload.sub, sessionId: sid } };
    } catch (error) {
      if (error instanceof joseErrors.JWTExpired) return { status: 'expired' };
      return { status: 'invalid' };
    }
  }

  /** Generates an opaque random token (refresh token, link token). */
  generateOpaqueToken(): string {
    return randomBytes(32).toString('base64url');
  }

  /**
   * Hash under which an opaque token is stored and looked up.
   * @param token The raw token.
   */
  hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
