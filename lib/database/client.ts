/**
 * PostgreSQL Database Client
 * Self-hosted database connection pool for CampusConnect
 */

import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { Pool, PoolClient, PoolConfig, QueryResult, QueryResultRow } from 'pg';
import {
  getSafeErrorCategory,
  isSafeRequestId,
  logSafeError,
  logger,
} from '@/lib/logger';

// Singleton pool instance
let pool: Pool | null = null;
let adminActionsPool: Pool | null = null;

export type AdminUserAction =
  | {
      action: 'change_role';
      role: 'student' | 'moderator' | 'admin';
      reason: string;
    }
  | { action: 'suspend' | 'restore'; reason: string };

export type AdminUserActionResult = QueryResultRow & {
  result_code:
    | 'updated'
    | 'unchanged'
    | 'forbidden'
    | 'not_found'
    | 'self_action'
    | 'last_admin'
    | 'invalid_request';
  account_role: 'student' | 'moderator' | 'admin' | null;
  is_suspended: boolean;
};

export interface QueryTelemetryContext {
  requestId: string;
  route:
    | 'resource_search'
    | 'resource_detail'
    | 'resource_detail_view'
    | 'admin_dashboard';
  label:
    | 'session_auth'
    | 'dashboard_profile'
    | 'resource_search_count'
    | 'resource_search_results'
    | 'resource_detail'
    | 'resource_ratings'
    | 'resource_view_increment'
    | 'admin_dashboard_totals'
    | 'admin_dashboard_list';
}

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

  const configuredAppRole = Boolean(env.DB_APP_USER && env.DB_APP_PASSWORD);
  return {
    host,
    port: parseInt(env.DB_PORT || '5432', 10),
    database: env.DB_NAME || 'campusconnect',
    user: configuredAppRole
      ? env.DB_APP_USER
      : env.NODE_ENV === 'production'
        ? env.DB_APP_USER || env.DB_USER
        : env.DB_USER || 'campusconnect',
    password: configuredAppRole
      ? env.DB_APP_PASSWORD
      : env.NODE_ENV === 'production'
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
  if (Boolean(env.DB_APP_USER) !== Boolean(env.DB_APP_PASSWORD)) {
    throw new Error('DB_APP_USER and DB_APP_PASSWORD must be configured together');
  }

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
      logSafeError('database.pool.idle_client_error', err, {
        operation: 'pool',
        stage: 'idle_client',
        errorCategory: getSafeErrorCategory(err),
      });
    });

    logger.info('database.pool.created', {
      operation: 'create_pool',
    });
  }
  return pool;
}

function getAdminActionsPool(): Pool {
  if (!adminActionsPool) {
    const user = process.env.DB_ADMIN_ACTIONS_USER || 'campusconnect_admin_actions_login';
    const password = process.env.DB_ADMIN_ACTIONS_PASSWORD;
    if (!password) {
      throw new Error('DB_ADMIN_ACTIONS_PASSWORD is required for administrator actions');
    }

    const config = validateDatabaseConfig(getDatabaseConfig());
    adminActionsPool = new Pool({
      ...config,
      user,
      password,
      max: 2,
    });
    adminActionsPool.on('error', (error) => {
      logSafeError('database.admin_actions_pool.idle_client_error', error, {
        operation: 'admin_actions_pool',
        stage: 'idle_client',
        errorCategory: getSafeErrorCategory(error),
      });
    });
    logger.info('database.admin_actions_pool.created', {
      operation: 'create_admin_actions_pool',
    });
  }

  return adminActionsPool;
}

export async function executeAdminUserAction(
  actorId: string,
  targetId: string,
  action: AdminUserAction,
): Promise<AdminUserActionResult> {
  try {
    const result = await getAdminActionsPool().query<AdminUserActionResult>(
      `SELECT result_code, account_role, is_suspended
       FROM auth.admin_manage_user($1, $2, $3, $4, $5)`,
      [
        actorId,
        targetId,
        action.action,
        action.action === 'change_role' ? action.role : null,
        action.reason,
      ],
    );
    const outcome = result.rows[0];
    if (!outcome) {
      throw new Error('Admin action returned no result');
    }
    return outcome;
  } catch (error) {
    logSafeError('database.admin_action.failed', error, {
      operation: 'admin_manage_user',
      errorCategory: getSafeErrorCategory(error),
    });
    throw error;
  }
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
  params?: any[],
  telemetry?: QueryTelemetryContext,
): Promise<QueryResult<T>> {
  if (telemetry && isSafeRequestId(telemetry.requestId)) {
    return await queryWithTelemetry<T>(text, params, telemetry);
  }

  const pool = getPool();
  const start = Date.now();

  try {
    const result = await pool.query<T>(text, params);
    const duration = Date.now() - start;

    // Log slow queries (> 1 second)
    if (duration > 1000) {
      logger.warn('database.query.slow', {
        operation: getQueryOperation(text),
        durationMs: duration,
      });
    }

    return result;
  } catch (error) {
    logSafeError('database.query.failed', error, {
      operation: getQueryOperation(text),
      errorCategory: getSafeErrorCategory(error),
      durationMs: Date.now() - start,
    });
    throw error;
  }
}

async function queryWithTelemetry<T extends QueryResultRow>(
  text: string,
  params: any[] | undefined,
  telemetry: QueryTelemetryContext,
): Promise<QueryResult<T>> {
  const clientPool = getPool();
  const checkoutStartedAt = performance.now();
  let client: PoolClient | undefined;
  let poolCheckoutWaitMs = 0;
  let sqlExecutionMs = 0;

  try {
    client = await clientPool.connect();
    poolCheckoutWaitMs = performance.now() - checkoutStartedAt;
    const sqlStartedAt = performance.now();
    let result: QueryResult<T>;
    try {
      result = await client.query<T>(text, params);
    } finally {
      sqlExecutionMs = performance.now() - sqlStartedAt;
    }

    const operation = getQueryOperation(text);
    const durationMs = poolCheckoutWaitMs + sqlExecutionMs;
    if (durationMs > 1000) {
      logger.warn('database.query.slow', {
        operation,
        durationMs: Math.round(durationMs),
      });
    }

    logger.info(`performance.${telemetry.route}.query`, {
      requestId: telemetry.requestId,
      route: telemetry.route,
      label: telemetry.label,
      operation,
      queryCount: 1,
      poolCheckoutWaitMs: Number(poolCheckoutWaitMs.toFixed(3)),
      sqlExecutionMs: Number(sqlExecutionMs.toFixed(3)),
    });
    return result;
  } catch (error) {
    if (!client) {
      poolCheckoutWaitMs = performance.now() - checkoutStartedAt;
    }
    const operation = getQueryOperation(text);
    const durationMs = poolCheckoutWaitMs + sqlExecutionMs;
    logSafeError('database.query.failed', error, {
      operation,
      errorCategory: getSafeErrorCategory(error),
      durationMs: Math.round(durationMs),
    });
    logger.warn(`performance.${telemetry.route}.query_failed`, {
      requestId: telemetry.requestId,
      route: telemetry.route,
      label: telemetry.label,
      operation,
      poolCheckoutWaitMs: Number(poolCheckoutWaitMs.toFixed(3)),
      sqlExecutionMs: Number(sqlExecutionMs.toFixed(3)),
      errorCategory: getSafeErrorCategory(error),
    });
    throw error;
  } finally {
    client?.release();
  }
}

function getQueryOperation(text: string): string {
  const operation = text.trim().match(
    /^(SELECT|INSERT|UPDATE|DELETE|BEGIN|COMMIT|ROLLBACK|WITH|CREATE|ALTER|DROP)\b/i,
  )?.[1];
  return operation?.toUpperCase() || 'OTHER';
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
    logger.info('database.pool.closed', {
      operation: 'close_pool',
    });
  }
}

// Note: Shutdown handlers removed to allow builds to succeed
// The pool will be automatically closed when the process exits
