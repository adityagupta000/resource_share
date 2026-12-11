/**
 * Self-Hosted Authentication System
 * Replaces Supabase Auth with PostgreSQL-based authentication
 */

import argon2 from 'argon2';
import type { PoolClient } from 'pg';
import { SignJWT, jwtVerify } from 'jose';
import { query, transaction, type QueryTelemetryContext } from '@/lib/database/client';
import { createHash, randomBytes } from 'crypto';
import { randomUUID } from 'crypto';
import { isIP } from 'node:net';
import { getJwtSecret } from './jwt-secret';
import { JwtConfigurationError } from './jwt-secret';
import { validatePasswordStrength } from './password-validation';
import { normalizeEmail } from './email-normalization';
import { getSafeErrorCategory, logSafeError } from '@/lib/logger';

// Argon2id parameters (OWASP recommended minimums; t=3,m=64MiB,p=4 is well above them)
const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536, // 64 MiB
  timeCost: 3,       // 3 iterations
  parallelism: 4,
} as const;
const JWT_EXPIRY = process.env.JWT_EXPIRY || '30d';

// Types
export interface User {
  id: string;
  email: string;
  email_confirmed_at: Date | null;
  created_at: Date;
  updated_at: Date;
  last_sign_in_at: Date | null;
  raw_user_meta_data: {
    name?: string;
    roll_number?: string;
    branch?: string;
    semester?: number;
    role?: string;
  };
  isPreview?: boolean;
  previewRole?: 'student' | 'moderator' | 'admin';
}

interface Session {
  id: string;
  user_id: string;
  token: string;
  expires_at: Date;
  created_at: Date;
  ip_address: string | null;
  user_agent: string | null;
}

interface AuthUserIdentity {
  id: string;
  email: string;
}

type ConfirmationEmailUser = AuthUserIdentity & {
  raw_user_meta_data: User["raw_user_meta_data"];
};

interface PasswordVerificationRecord extends AuthUserIdentity {
  encrypted_password: string;
  email_confirmed_at: Date | null;
  is_suspended: boolean;
}

interface AuthResult {
  user: AuthUserIdentity;
  token: string;
}

export class SignupConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SignupConflictError";
  }
}

export class InvalidCredentialsError extends Error {
  constructor() {
    super("Invalid email or password");
    this.name = "InvalidCredentialsError";
  }
}

export class StaffActionPasswordReuseError extends Error {
  constructor() {
    super("Login password must differ from the staff action password.");
    this.name = "StaffActionPasswordReuseError";
  }
}

export class EmailNotConfirmedError extends Error {
  constructor() {
    super("Email confirmation required");
    this.name = "EmailNotConfirmedError";
  }
}

export class AuthenticationDatabaseError extends Error {
  constructor() {
    super("Authentication database unavailable");
    this.name = "AuthenticationDatabaseError";
  }
}

export class AccountSuspendedError extends Error {
  constructor() {
    super("Account access is suspended");
    this.name = "AccountSuspendedError";
  }
}

export async function hashPassword(password: string): Promise<string> {
  return await argon2.hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch (error) {
    logSafeError('auth.password_verification.failed', error, {
      operation: 'verify_password',
      stage: 'argon2_verify',
      errorCategory: getSafeErrorCategory(error),
    });
    return false;
  }
}

/**
 * Generate a JWT token for a user
 */
export async function generateJWT(userId: string, email: string): Promise<string> {
  const token = await new SignJWT({ email })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime(JWT_EXPIRY)
    .sign(getJwtSecret());

  return token;
}

function normalizeSessionIpAddress(ipAddress?: string): string | null {
  const firstAddress = ipAddress?.split(",", 1)[0]?.trim();
  return firstAddress && isIP(firstAddress) ? firstAddress : null;
}

export function getJWTExpirationDate(token: string): Date {
  const segments = token.split('.');
  if (segments.length !== 3) {
    throw new Error('Invalid JWT format');
  }
  const payload = JSON.parse(
    Buffer.from(segments[1], 'base64url').toString('utf8'),
  ) as { exp?: unknown };
  if (typeof payload.exp !== 'number') {
    throw new Error('JWT expiry is missing');
  }
  return new Date(payload.exp * 1000);
}

/**
 * Verify and decode a JWT token
 */
export async function verifyJWT(token: string): Promise<{ sub: string; email: string } | null> {
  try {
    const secret = getJwtSecret();
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    if (
      typeof payload.sub !== 'string' ||
      typeof payload.email !== 'string' ||
      typeof payload.jti !== 'string' ||
      typeof payload.iat !== 'number' ||
      typeof payload.exp !== 'number'
    ) {
      return null;
    }
    return { sub: payload.sub, email: payload.email };
  } catch (error) {
    if (error instanceof JwtConfigurationError) {
      throw error;
    }
    logSafeError('auth.jwt_verification.failed', error, {
      operation: 'verify_jwt',
      stage: 'signature_verification',
      errorCategory: getSafeErrorCategory(error),
    });
    return null;
  }
}

/**
 * Generate a random token for email confirmation or password reset
 */
export function generateToken(): string {
  return randomBytes(32).toString('hex');
}

export function digestAuthToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export async function createUserSession(
  userId: string,
  email: string,
  ipAddress?: string,
  userAgent?: string,
): Promise<{ token: string; session: Session }> {
  const token = await generateJWT(userId, email);
  const expiresAt = getJWTExpirationDate(token);
  const session = await transaction(async (client) => {
    const userResult = await client.query(
      "SELECT id FROM auth.users WHERE id = $1 FOR UPDATE",
      [userId],
    );
    if (!userResult.rows[0]) {
      throw new AuthenticationDatabaseError();
    }

    return await insertUserSession(
      client,
      userId,
      token,
      expiresAt,
      ipAddress,
      userAgent,
    );
  });

  return { token, session };
}

async function insertUserSession(
  client: Pick<PoolClient, "query">,
  userId: string,
  token: string,
  expiresAt: Date,
  ipAddress?: string,
  userAgent?: string,
): Promise<Session> {
  const accessResult = await client.query(
    `SELECT suspended_at
     FROM auth.account_access
     WHERE user_id = $1`,
    [userId],
  );
  if (accessResult.rows[0]?.suspended_at) {
    throw new AccountSuspendedError();
  }

  const result = await client.query<Session>(
    `INSERT INTO auth.sessions (user_id, token, expires_at, ip_address, user_agent)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [
      userId,
      digestAuthToken(token),
      expiresAt,
      normalizeSessionIpAddress(ipAddress),
      userAgent || null,
    ],
  );
  return result.rows[0];
}

/**
 * Sign up a new user
 */
export async function signUp(
  email: string,
  password: string,
  metadata: {
    name: string;
    roll_number?: string;
    branch?: string;
    semester?: number;
  }
): Promise<{ user: AuthUserIdentity; confirmation_token: string }> {
  email = normalizeEmail(email);

  // Validate password strength
  if (!validatePasswordStrength(password).isValid) {
    throw new Error(
      'Password must be at least 8 characters and include uppercase, lowercase, number and special character',
    );
  }

  // Hash password
  const encrypted_password = await hashPassword(password);

  // Generate email confirmation token
  const confirmation_token = generateToken();
  const confirmation_digest = digestAuthToken(confirmation_token);

  // Insert only auth.users; the database trigger owns public.profile creation.
  try {
    return await transaction(async (client) => {
      const userResult = await client.query<AuthUserIdentity>(
        `INSERT INTO auth.users (email, encrypted_password, confirmation_token, confirmation_sent_at, raw_user_meta_data)
         VALUES ($1, $2, $3, NOW(), $4)
         RETURNING id, email`,
        [email, encrypted_password, confirmation_digest, JSON.stringify(metadata)]
      );
      return { user: userResult.rows[0], confirmation_token };
    });
  } catch (error: unknown) {
    const dbError = error as { code?: string; constraint?: string; detail?: string };
    if (
      dbError.code === "23505" &&
      (dbError.constraint === "idx_profiles_roll_number_unique" ||
        dbError.detail?.includes("roll_number"))
    ) {
      throw new SignupConflictError("This roll number is already registered");
    }
    if (dbError.code === "23505") {
      throw new SignupConflictError(
        "An account with this email or roll number already exists",
      );
    }
    throw error;
  }
}

export async function resendConfirmation(
  email: string,
): Promise<{ user: ConfirmationEmailUser; confirmation_token: string } | null> {
  email = normalizeEmail(email);
  const confirmation_token = generateToken();
  const confirmation_digest = digestAuthToken(confirmation_token);
  const result = await query<ConfirmationEmailUser>(
    `UPDATE auth.users
     SET confirmation_token = $1, confirmation_sent_at = NOW()
     WHERE LOWER(email) = $2 AND email_confirmed_at IS NULL
     RETURNING id, email, raw_user_meta_data`,
    [confirmation_digest, email],
  );

  return result.rows[0]
    ? { user: result.rows[0], confirmation_token }
    : null;
}

type PendingConfirmationAccount = AuthUserIdentity & {
  encrypted_password: string;
  confirmation_token: string | null;
  email_confirmed_at: Date | null;
  confirmation_is_valid: boolean;
  is_suspended: boolean;
};

/**
 * Confirms mailbox ownership with the signup password and creates its session atomically.
 */
export async function confirmEmailWithPassword(
  token: string,
  password: string,
  ipAddress?: string,
  userAgent?: string,
): Promise<{ user: AuthUserIdentity; sessionToken: string } | null> {
  const digest = digestAuthToken(token);
  const candidateResult = await query<PendingConfirmationAccount>(
    `SELECT u.id, u.email, u.encrypted_password, u.confirmation_token,
            u.email_confirmed_at,
            u.confirmation_sent_at > NOW() - INTERVAL '24 hours'
              AS confirmation_is_valid,
            COALESCE(a.suspended_at IS NOT NULL, FALSE) AS is_suspended
     FROM auth.users AS u
     LEFT JOIN auth.account_access AS a ON a.user_id = u.id
     WHERE u.email_confirmed_at IS NULL
       AND u.confirmation_sent_at > NOW() - INTERVAL '24 hours'
       AND u.confirmation_token = $1`,
    [digest]
  );

  const candidate = candidateResult.rows[0];
  if (!candidate || candidate.is_suspended) {
    return null;
  }

  if (!(await verifyPassword(password, candidate.encrypted_password))) {
    return null;
  }

  const sessionToken = await generateJWT(candidate.id, candidate.email);
  const sessionExpiresAt = getJWTExpirationDate(sessionToken);

  const confirmed = await transaction(async (client) => {
    const lockedResult = await client.query<PendingConfirmationAccount>(
      `SELECT u.id, u.email, u.encrypted_password, u.confirmation_token,
              u.email_confirmed_at,
              u.confirmation_sent_at > NOW() - INTERVAL '24 hours'
                AS confirmation_is_valid,
              COALESCE(a.suspended_at IS NOT NULL, FALSE) AS is_suspended
       FROM auth.users AS u
       LEFT JOIN auth.account_access AS a ON a.user_id = u.id
       WHERE u.id = $1
       FOR UPDATE OF u`,
      [candidate.id],
    );
    const current = lockedResult.rows[0];
    if (
      !current ||
      current.encrypted_password !== candidate.encrypted_password ||
      current.confirmation_token !== digest ||
      current.email_confirmed_at !== null ||
      !current.confirmation_is_valid ||
      current.is_suspended
    ) {
      return null;
    }

    const updateResult = await client.query<AuthUserIdentity>(
      `UPDATE auth.users
       SET email_confirmed_at = NOW(),
           confirmation_token = NULL,
           confirmation_sent_at = NULL
       WHERE id = $1
         AND encrypted_password = $2
         AND confirmation_token = $3
         AND email_confirmed_at IS NULL
         AND confirmation_sent_at > NOW() - INTERVAL '24 hours'
       RETURNING id, email`,
      [current.id, candidate.encrypted_password, digest],
    );
    const user = updateResult.rows[0];
    if (!user) {
      return null;
    }

    await insertUserSession(
      client,
      user.id,
      sessionToken,
      sessionExpiresAt,
      ipAddress,
      userAgent,
    );

    return user;
  });

  return confirmed ? { user: confirmed, sessionToken } : null;
}

/**
 * Sign in a user
 */
export async function signIn(
  email: string,
  password: string,
  ipAddress?: string,
  userAgent?: string
): Promise<AuthResult> {
  email = normalizeEmail(email);

  // Get user from database
  let userResult;
  try {
    userResult = await query<PasswordVerificationRecord>(
    `SELECT u.id, u.email, u.encrypted_password, u.email_confirmed_at,
            EXISTS (
              SELECT 1
              FROM auth.account_access AS access
              WHERE access.user_id = u.id
                AND access.suspended_at IS NOT NULL
            ) AS is_suspended
     FROM auth.users AS u
     WHERE LOWER(u.email) = $1`,
      [email]
    );
  } catch {
    console.error("Authentication database lookup failed");
    throw new AuthenticationDatabaseError();
  }

  const verificationRecord = userResult.rows[0];

  if (!verificationRecord) {
    throw new InvalidCredentialsError();
  }

  // Verify password
  const isValid = await verifyPassword(password, verificationRecord.encrypted_password);

  if (!isValid) {
    throw new InvalidCredentialsError();
  }

  if (verificationRecord.is_suspended) {
    throw new InvalidCredentialsError();
  }

  // ALWAYS require email confirmation (security requirement)
  // Only skip for development if explicitly set to false
  const requireConfirmation = process.env.EMAIL_CONFIRMATION_REQUIRED !== 'false';

  if (requireConfirmation && !verificationRecord.email_confirmed_at) {
    throw new EmailNotConfirmedError();
  }

  let token: string;
  try {
    ({ token } = await createUserSession(
      verificationRecord.id,
      verificationRecord.email,
      ipAddress,
      userAgent,
    ));
  } catch (error) {
    if (error instanceof AccountSuspendedError) {
      throw new InvalidCredentialsError();
    }
    throw error;
  }

  // Update last sign in timestamp
  await query(
    `UPDATE auth.users SET last_sign_in_at = NOW() WHERE id = $1`,
    [verificationRecord.id]
  );

  return {
    user: {
      id: verificationRecord.id,
      email: verificationRecord.email,
    },
    token,
  };
}

/**
 * Sign out a user (revoke session)
 */
export async function signOut(token: string): Promise<void> {
  await query(
    `DELETE FROM auth.sessions WHERE token = $1`,
    [digestAuthToken(token)]
  );
}

/**
 * Get user from session token
 */
export async function getUserFromToken(
  token: string,
  telemetry?: QueryTelemetryContext,
): Promise<User | null> {
  // Verify JWT
  const payload = await verifyJWT(token);

  if (!payload) {
    return null;
  }

  const queryText =
    `SELECT u.id, u.email, u.email_confirmed_at, u.created_at, u.updated_at,
            u.last_sign_in_at, u.raw_user_meta_data
     FROM auth.sessions s
     JOIN auth.users u ON u.id = s.user_id
     WHERE s.token = $1 AND s.user_id = $2 AND s.expires_at > NOW()
       AND NOT EXISTS (
         SELECT 1
         FROM auth.account_access AS access
         WHERE access.user_id = u.id
           AND access.suspended_at IS NOT NULL
       )`;
  const queryParams = [digestAuthToken(token), payload.sub];
  const userResult = telemetry
    ? await query<User>(queryText, queryParams, telemetry)
    : await query<User>(queryText, queryParams);

  return userResult.rows[0] || null;
}

/**
 * Get user profile (joins with public.profiles)
 */
export async function getUserProfile(userId: string) {
  const result = await query(
    `SELECT
      u.id, u.email, u.email_confirmed_at, u.created_at, u.updated_at, u.last_sign_in_at,
      p.name, p.roll_number, p.semester, p.branch, p.role, p.profile_picture, p.reputation_score
     FROM auth.users u
     LEFT JOIN public.profiles p ON p.id = u.id
     WHERE u.id = $1`,
    [userId]
  );

  return result.rows[0] || null;
}

/**
 * Request password reset
 */
export async function requestPasswordReset(email: string): Promise<{ token: string; user: AuthUserIdentity } | null> {
  email = normalizeEmail(email);

  const recoveryToken = generateToken();
  const recoveryDigest = digestAuthToken(recoveryToken);

  const result = await query<AuthUserIdentity>(
    `UPDATE auth.users
     SET recovery_token = $1, recovery_sent_at = NOW()
     WHERE LOWER(email) = $2
     RETURNING id, email`,
    [recoveryDigest, email]
  );

  if (result.rows.length === 0) {
    return null;
  }

  return {
    token: recoveryToken,
    user: result.rows[0],
  };
}

/**
 * Reset password with token
 */
export async function resetPassword(token: string, newPassword: string): Promise<AuthUserIdentity | null> {
  // Validate password strength
  if (!validatePasswordStrength(newPassword).isValid) {
    throw new Error(
      'Password must be at least 8 characters and include uppercase, lowercase, number and special character',
    );
  }

  // Hash new password
  const encrypted_password = await hashPassword(newPassword);

  // Lock the account before checking the action credential so CLI updates serialize.
  const digest = digestAuthToken(token);
  return await transaction(async (client) => {
    const result = await client.query<AuthUserIdentity>(
      `SELECT u.id, u.email
       FROM auth.users AS u
       WHERE u.recovery_token = $1
         AND u.recovery_sent_at > NOW() - INTERVAL '1 hour'
       FOR UPDATE OF u`,
      [digest],
    );
    const user = result.rows[0] || null;
    if (!user) {
      return null;
    }

    const actionPasswordHash = await getStaffActionPasswordHash(
      client,
      user.id,
    );
    await assertLoginPasswordDiffersFromActionPassword(
      newPassword,
      actionPasswordHash,
    );

    await client.query(
      `UPDATE auth.users
       SET encrypted_password = $1,
           email_confirmed_at = COALESCE(email_confirmed_at, NOW()),
           confirmation_token = NULL,
           confirmation_sent_at = NULL,
           recovery_token = NULL,
           recovery_sent_at = NULL,
           updated_at = NOW()
       WHERE id = $2`,
      [encrypted_password, user.id],
    );
    await client.query(`DELETE FROM auth.sessions WHERE user_id = $1`, [
      user.id,
    ]);
    return { id: user.id, email: user.email };
  });
}

/**
 * Change password (requires current password verification)
 */
export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  // Validate new password
  if (!validatePasswordStrength(newPassword).isValid) {
    throw new Error(
      'New password must be at least 8 characters and include uppercase, lowercase, number and special character',
    );
  }

  // Hash new password
  const encrypted_password = await hashPassword(newPassword);

  await transaction(async (client) => {
    const userResult = await client.query<{ encrypted_password: string }>(
      `SELECT u.encrypted_password
       FROM auth.users AS u
       WHERE u.id = $1
       FOR UPDATE OF u`,
      [userId],
    );
    const user = userResult.rows[0];
    if (!user) {
      throw new Error('User not found');
    }

    const isValid = await verifyPassword(currentPassword, user.encrypted_password);
    if (!isValid) {
      throw new Error('Current password is incorrect');
    }

    const actionPasswordHash = await getStaffActionPasswordHash(
      client,
      userId,
    );
    await assertLoginPasswordDiffersFromActionPassword(
      newPassword,
      actionPasswordHash,
    );

    await client.query(
      `UPDATE auth.users
       SET encrypted_password = $1, recovery_token = NULL, recovery_sent_at = NULL,
           updated_at = NOW()
       WHERE id = $2`,
      [encrypted_password, userId],
    );
    await client.query(`DELETE FROM auth.sessions WHERE user_id = $1`, [userId]);
  });
}

async function getStaffActionPasswordHash(
  client: Pick<PoolClient, "query">,
  userId: string,
): Promise<string | null> {
  const result = await client.query<{ password_hash: string }>(
    `SELECT c.password_hash
     FROM public.profiles AS p
     JOIN auth.staff_action_credentials AS c ON c.user_id = p.id
     WHERE p.id = $1 AND p.role IN ('admin', 'moderator')`,
    [userId],
  );
  return result.rows[0]?.password_hash ?? null;
}

async function assertLoginPasswordDiffersFromActionPassword(
  newPassword: string,
  actionPasswordHash: string | null,
): Promise<void> {
  if (
    actionPasswordHash &&
    (await verifyPassword(newPassword, actionPasswordHash))
  ) {
    throw new StaffActionPasswordReuseError();
  }
}
