/**
 * PostgreSQL Database Client
 * Self-hosted database connection pool for CampusConnect
 */

import { readFileSync } from 'node:fs';
import { Pool, PoolClient, PoolConfig, QueryResult, QueryResultRow } from 'pg';

// Singleton pool instance
let pool: Pool | null = null;
let adminActionsPool: Pool | null = null;

export type AdminUserAction =
  | {
      action: "change_role";
      role: "student" | "moderator" | "admin";
      reason: string;
    }
  | { action: "suspend" | "restore"; reason: string };

export type AdminUserActionResult = QueryResultRow & {
  result_code:
    | "updated"
    | "unchanged"
    | "forbidden"
    | "not_found"
    | "self_action"
    | "last_admin"
    | "invalid_request";
  account_role: "student" | "moderator" | "admin" | null;
  is_suspended: boolean;
};

/**
 * Database configuration from environment variables
 */
export function getDatabaseConfig(
  env: Record<string, string | undefined> = process.env,
): PoolConfig {
  if (env.DATABASE_URL) {
    let databaseUrl: URL;
    try {
      databaseUrl = new URL(env.DATABASE_URL);
    } catch {
      throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL');
    }

    if (
      !['postgres:', 'postgresql:'].includes(databaseUrl.protocol) ||
      !databaseUrl.hostname.includes('-pooler.') ||
      databaseUrl.username ||
      databaseUrl.password
    ) {
      throw new Error(
        'DATABASE_URL must be a credential-free Neon pooled endpoint; supply DB_APP_USER and DB_APP_PASSWORD separately',
      );
    }

    return {
      host: databaseUrl.hostname,
      port: databaseUrl.port ? Number(databaseUrl.port) : 5432,
      database: decodeURIComponent(databaseUrl.pathname.slice(1)),
      user: env.DB_APP_USER,
      password: env.DB_APP_PASSWORD,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
      ssl: { rejectUnauthorized: true },
    };
  }

  const sslEnabled = env.DB_SSL === 'true';
  const host = env.DB_HOST || 'localhost';
  if (sslEnabled && /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    throw new Error(
      'DB_HOST must be a DNS hostname when DB_SSL=true so the server certificate name can be verified',
    );
  }

  let ssl: PoolConfig['ssl'];
  if (sslEnabled) {
    let ca = env.DB_SSL_CA;
    if (!ca && env.DB_SSL_CA_FILE) {
      ca = readFileSync(env.DB_SSL_CA_FILE, 'utf8');
    }
    if (!ca) {
      throw new Error('DB_SSL_CA or DB_SSL_CA_FILE is required when DB_SSL=true');
    }
    ssl = { rejectUnauthorized: true, ca };
  }

  return {
    host,
    port: parseInt(env.DB_PORT || '5432', 10),
    database: env.DB_NAME || 'campusconnect',
    user:
      env.NODE_ENV === 'production'
        ? env.DB_APP_USER || env.DB_USER
        : env.DB_USER || 'campusconnect',
    password:
      env.NODE_ENV === 'production'
        ? env.DB_APP_PASSWORD || env.DB_PASSWORD
        : env.DB_PASSWORD,
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
    ssl,
  };
}

/**
 * Validate database configuration
 */
export function validateDatabaseConfig(
  config: PoolConfig,
  env: Record<string, string | undefined> = process.env,
): PoolConfig {
  if (
    (config.connectionString || env.DATABASE_URL) &&
    (!env.DB_APP_USER || !env.DB_APP_PASSWORD)
  ) {
    throw new Error(
      'DB_APP_USER and DB_APP_PASSWORD are required for pooled database access',
    );
  }

  if (!config.password) {
    if (env.NODE_ENV === 'production') {
      throw new Error(
        'DB_APP_USER and DB_APP_PASSWORD are required for production database access',
      );
    }
    throw new Error('DB_PASSWORD environment variable is required');
  }

  if (
    (!config.connectionString && !config.host) ||
    (!config.connectionString && !config.database) ||
    !config.user
  ) {
    throw new Error('Database configuration incomplete. Check DB_HOST, DB_NAME, DB_USER environment variables.');
  }
  if (env.NODE_ENV === 'production' && (!env.DB_APP_USER || !env.DB_APP_PASSWORD)) {
    throw new Error(
      'DB_APP_USER and DB_APP_PASSWORD are required for production database access',
    );
  }
  return config;
}

/**
 * Get or create the database connection pool
 */
export function getPool(): Pool {
  if (!pool) {
    const config = validateDatabaseConfig(getDatabaseConfig());
    pool = new Pool(config);

    // Handle pool errors
    pool.on('error', (err) => {
      console.error('Unexpected error on idle database client', err);
    });

    // Log pool connection
    const host = config.host || 'configured connection string';
    console.log(`✅ Database pool created: ${config.user}@${host}`);
  }

  return pool;
}

function getAdminActionsPool(): Pool {
  if (!adminActionsPool) {
    const password = process.env.DB_ADMIN_ACTIONS_PASSWORD;
    if (!password) {
      throw new Error(
        "DB_ADMIN_ACTIONS_PASSWORD is required for administrator actions",
      );
    }

    const config = validateDatabaseConfig(getDatabaseConfig());
    adminActionsPool = new Pool({
      ...config,
      user: "campusconnect_admin_actions_login",
      password,
      max: 2,
    });
    adminActionsPool.on("error", () => {
      console.error("Unexpected error on idle administrator-action database client");
    });
  }
  return adminActionsPool;
}

export async function executeAdminUserAction(
  actorId: string,
  targetId: string,
  action: AdminUserAction,
): Promise<AdminUserActionResult> {
  const result = await getAdminActionsPool().query<AdminUserActionResult>(
    `SELECT result_code, account_role, is_suspended
     FROM auth.admin_manage_user($1, $2, $3, $4, $5)`,
    [
      actorId,
      targetId,
      action.action,
      action.action === "change_role" ? action.role : null,
      action.reason,
    ],
  );
  const outcome = result.rows[0];
  if (!outcome) {
    throw new Error("Admin account action returned no result");
  }
  return outcome;
}

/**
 * Execute a SQL query
 *
 * @example
 * const result = await query('SELECT * FROM profiles WHERE id = $1', [userId]);
 * const user = result.rows[0];
 */
export async function query<T extends QueryResultRow = any>(
  text: string,
  params?: any[]
): Promise<QueryResult<T>> {
  const pool = getPool();
  const start = Date.now();

  try {
    const result = await pool.query<T>(text, params);
    const duration = Date.now() - start;

    // Log slow queries (> 1 second)
    if (duration > 1000) {
      console.warn(`⚠️  Slow query (${duration}ms): ${text.substring(0, 100)}...`);
    }

    return result;
  } catch (error) {
    console.error('Database query error:', error);
    console.error('Query:', text);
    throw error;
  }
}

/**
 * Get a client from the pool for transactions
 *
 * @example
 * const client = await getClient();
 * try {
 *   await client.query('BEGIN');
 *   await client.query('INSERT INTO ...');
 *   await client.query('UPDATE ...');
 *   await client.query('COMMIT');
 * } catch (error) {
 *   await client.query('ROLLBACK');
 *   throw error;
 * } finally {
 *   client.release();
 * }
 */
export async function getClient(): Promise<PoolClient> {
  const pool = getPool();
  return await pool.connect();
}

/**
 * Execute a transaction with automatic commit/rollback
 *
 * @example
 * await transaction(async (client) => {
 *   await client.query('INSERT INTO profiles ...');
 *   await client.query('INSERT INTO assignments ...');
 *   // Automatically commits if no error, rolls back if error thrown
 * });
 */
export async function transaction<T>(
  callback: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await getClient();

  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Close the database pool (for graceful shutdown)
 */
export async function closePool(): Promise<void> {
  const openPools = [pool, adminActionsPool].filter(
    (currentPool): currentPool is Pool => currentPool !== null,
  );
  if (openPools.length > 0) {
    await Promise.all(openPools.map((currentPool) => currentPool.end()));
    pool = null;
    adminActionsPool = null;
    console.log('✅ Database pool closed');
  }
}

// Note: Shutdown handlers removed to allow builds to succeed
// The pool will be automatically closed when the process exits
