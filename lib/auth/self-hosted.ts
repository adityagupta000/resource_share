/**
 * Self-Hosted Authentication System
 * Replaces Supabase Auth with PostgreSQL-based authentication
 */

import argon2 from 'argon2';
import { SignJWT, jwtVerify } from 'jose';
import { query, transaction } from '@/lib/database/client';
import { randomBytes } from 'crypto';

// Argon2id parameters (OWASP recommended minimums; t=3,m=64MiB,p=4 is well above them)
const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536, // 64 MiB
  timeCost: 3,       // 3 iterations
  parallelism: 4,
} as const;
const JWT_SECRET = new TextEncoder().encode(process.env.JWT_SECRET || 'change-me-in-production');
const JWT_EXPIRY = process.env.JWT_EXPIRY || '30d';
const SESSION_EXPIRY_DAYS = 30;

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

interface AuthResult {
  user: User;
  session: Session;
  token: string;
}

export async function hashPassword(password: string): Promise<string> {
  return await argon2.hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch (error) {
    console.error('Password verification error:', error);
    return false;
  }
}

/**
 * Generate a JWT token for a user
 */
export async function generateJWT(userId: string, email: string): Promise<string> {
  const token = await new SignJWT({ sub: userId, email })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(JWT_EXPIRY)
    .sign(JWT_SECRET);

  return token;
}

/**
 * Verify and decode a JWT token
 */
export async function verifyJWT(token: string): Promise<{ sub: string; email: string } | null> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET);
    return payload as { sub: string; email: string };
  } catch (error) {
    console.error('JWT verification failed:', error);
    return null;
  }
}

/**
 * Generate a random token for email confirmation or password reset
 */
export function generateToken(): string {
  return randomBytes(32).toString('hex');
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
): Promise<{ user: User; confirmation_token: string }> {
  email = email.toLowerCase().trim();

  // Validate password strength
  if (password.length < 8) {
    throw new Error('Password must be at least 8 characters long');
  }

  // Hash password
  const encrypted_password = await hashPassword(password);

  // Generate email confirmation token
  const confirmation_token = generateToken();

  // Insert user in transaction
  const result = await transaction(async (client) => {
    // Insert into auth.users
    const userResult = await client.query<User>(
      `INSERT INTO auth.users (email, encrypted_password, confirmation_token, confirmation_sent_at, raw_user_meta_data)
       VALUES ($1, $2, $3, NOW(), $4)
       RETURNING *`,
      [email, encrypted_password, confirmation_token, JSON.stringify(metadata)]
    );

    const user = userResult.rows[0];

    // Insert into public.profiles (trigger should handle this, but we'll do it explicitly)
    await client.query(
      `INSERT INTO public.profiles (id, name, email, roll_number, semester, branch, role, created_at, last_login, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'student', NOW(), NOW(), NOW())
       ON CONFLICT (id) DO NOTHING`,
      [user.id, metadata.name, email, metadata.roll_number || null, metadata.semester || null, metadata.branch || null]
    );

    return { user, confirmation_token };
  });

  return result;
}

/**
 * Confirm user email
 */
export async function confirmEmail(token: string): Promise<User | null> {
  const result = await query<User>(
    `UPDATE auth.users
     SET email_confirmed_at = NOW(), confirmation_token = NULL
     WHERE confirmation_token = $1 AND email_confirmed_at IS NULL
     RETURNING *`,
    [token]
  );

  return result.rows[0] || null;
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
  email = email.toLowerCase().trim();

  // Get user from database
  const userResult = await query<User & { encrypted_password: string }>(
    `SELECT * FROM auth.users WHERE LOWER(email) = $1`,
    [email]
  );

  const user = userResult.rows[0];

  if (!user) {
    throw new Error('Invalid email or password');
  }

  // Verify password
  const isValid = await verifyPassword(password, user.encrypted_password);

  if (!isValid) {
    throw new Error('Invalid email or password');
  }

  // ALWAYS require email confirmation (security requirement)
  // Only skip for development if explicitly set to false
  const requireConfirmation = process.env.EMAIL_CONFIRMATION_REQUIRED !== 'false';

  if (requireConfirmation && !user.email_confirmed_at) {
    throw new Error('Please confirm your email before signing in. Check your inbox for the confirmation link.');
  }

  // Generate JWT token
  const token = await generateJWT(user.id, user.email);

  // Create session
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + SESSION_EXPIRY_DAYS);

  const sessionResult = await query<Session>(
    `INSERT INTO auth.sessions (user_id, token, expires_at, ip_address, user_agent)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [user.id, token, expiresAt, ipAddress || null, userAgent || null]
  );

  const session = sessionResult.rows[0];

  // Update last sign in timestamp
  await query(
    `UPDATE auth.users SET last_sign_in_at = NOW() WHERE id = $1`,
    [user.id]
  );

  // Remove encrypted_password from user object
  const { encrypted_password, ...userWithoutPassword } = user;

  return {
    user: userWithoutPassword as User,
    session,
    token,
  };
}

/**
 * Sign out a user (revoke session)
 */
export async function signOut(token: string): Promise<void> {
  await query(
    `DELETE FROM auth.sessions WHERE token = $1`,
    [token]
  );
}

/**
 * Get user from session token
 */
export async function getUserFromToken(token: string): Promise<User | null> {
  // Verify JWT
  const payload = await verifyJWT(token);

  if (!payload) {
    return null;
  }

  // Check if session exists and is not expired
  const sessionResult = await query<Session>(
    `SELECT * FROM auth.sessions WHERE token = $1 AND expires_at > NOW()`,
    [token]
  );

  if (sessionResult.rows.length === 0) {
    return null;
  }

  // Get user
  const userResult = await query<User>(
    `SELECT id, email, email_confirmed_at, created_at, updated_at, last_sign_in_at, raw_user_meta_data
     FROM auth.users
     WHERE id = $1`,
    [payload.sub]
  );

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
 * Extend session expiry (sliding window)
 */
export async function extendSession(token: string): Promise<void> {
  const newExpiresAt = new Date();
  newExpiresAt.setDate(newExpiresAt.getDate() + SESSION_EXPIRY_DAYS);

  await query(
    `UPDATE auth.sessions SET expires_at = $1 WHERE token = $2`,
    [newExpiresAt, token]
  );
}

/**
 * Request password reset
 */
export async function requestPasswordReset(email: string): Promise<{ token: string; user: User } | null> {
  email = email.toLowerCase().trim();

  const recoveryToken = generateToken();
  const expiresAt = new Date();
  expiresAt.setHours(expiresAt.getHours() + 1); // 1 hour expiry

  const result = await query<User>(
    `UPDATE auth.users
     SET recovery_token = $1, recovery_sent_at = NOW()
     WHERE LOWER(email) = $2
     RETURNING id, email, email_confirmed_at, created_at, updated_at, last_sign_in_at, raw_user_meta_data`,
    [recoveryToken, email]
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
export async function resetPassword(token: string, newPassword: string): Promise<User | null> {
  // Validate password strength
  if (newPassword.length < 8) {
    throw new Error('Password must be at least 8 characters long');
  }

  // Hash new password
  const encrypted_password = await hashPassword(newPassword);

  // Update password and clear recovery token
  const result = await query<User>(
    `UPDATE auth.users
     SET encrypted_password = $1, recovery_token = NULL, recovery_sent_at = NULL, updated_at = NOW()
     WHERE recovery_token = $2 AND recovery_sent_at > NOW() - INTERVAL '1 hour'
     RETURNING id, email, email_confirmed_at, created_at, updated_at, last_sign_in_at, raw_user_meta_data`,
    [encrypted_password, token]
  );

  // Revoke all existing sessions for security
  if (result.rows[0]) {
    await query(`DELETE FROM auth.sessions WHERE user_id = $1`, [result.rows[0].id]);
  }

  return result.rows[0] || null;
}

/**
 * Change password (requires current password verification)
 */
export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  // Get current encrypted password
  const userResult = await query<{ encrypted_password: string }>(
    `SELECT encrypted_password FROM auth.users WHERE id = $1`,
    [userId]
  );

  if (userResult.rows.length === 0) {
    throw new Error('User not found');
  }

  // Verify current password
  const isValid = await verifyPassword(currentPassword, userResult.rows[0].encrypted_password);

  if (!isValid) {
    throw new Error('Current password is incorrect');
  }

  // Validate new password
  if (newPassword.length < 8) {
    throw new Error('New password must be at least 8 characters long');
  }

  // Hash new password
  const encrypted_password = await hashPassword(newPassword);

  // Update password
  await query(
    `UPDATE auth.users SET encrypted_password = $1, updated_at = NOW() WHERE id = $2`,
    [encrypted_password, userId]
  );

  // Revoke all other sessions for security (keep current session)
  // This would require passing the current token, so we'll revoke all for simplicity
  await query(`DELETE FROM auth.sessions WHERE user_id = $1`, [userId]);
}
