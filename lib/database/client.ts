/**
 * PostgreSQL Database Client
 * Self-hosted database connection pool for CampusConnect
 */

import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';

// Singleton pool instance
let pool: Pool | null = null;

/**
 * Database configuration from environment variables
 */
const config = {
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432', 10),
  database: process.env.DB_NAME || 'campusconnect',
  user: process.env.DB_USER || 'campusconnect',
  password: process.env.DB_PASSWORD,
  max: 20, // Maximum number of clients in the pool
  idleTimeoutMillis: 30000, // Close idle clients after 30 seconds
  connectionTimeoutMillis: 5000, // Return error after 5 seconds if connection not established
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
};

/**
 * Validate database configuration
 */
function validateConfig() {
  if (!config.password) {
    throw new Error('DB_PASSWORD environment variable is required');
  }

  if (!config.host || !config.database || !config.user) {
    throw new Error('Database configuration incomplete. Check DB_HOST, DB_NAME, DB_USER environment variables.');
  }
}

/**
 * Get or create the database connection pool
 */
export function getPool(): Pool {
  if (!pool) {
    validateConfig();

    pool = new Pool(config);

    // Handle pool errors
    pool.on('error', (err) => {
      console.error('Unexpected error on idle database client', err);
    });

    // Log pool connection
    console.log(`✅ Database pool created: ${config.user}@${config.host}:${config.port}/${config.database}`);
  }

  return pool;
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
    console.error('Params:', params);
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
 * Check if database connection is healthy
 */
export async function healthCheck(): Promise<{ healthy: boolean; latency: number; error?: string }> {
  const start = Date.now();

  try {
    await query('SELECT 1');
    const latency = Date.now() - start;

    return {
      healthy: true,
      latency,
    };
  } catch (error) {
    return {
      healthy: false,
      latency: Date.now() - start,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

/**
 * Close the database pool (for graceful shutdown)
 */
export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
    console.log('✅ Database pool closed');
  }
}

// Note: Shutdown handlers removed to allow builds to succeed
// The pool will be automatically closed when the process exits
