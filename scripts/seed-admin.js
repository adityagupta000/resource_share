const argon2 = require("argon2");
const { Pool } = require("pg");
const { randomUUID } = require("node:crypto");
const { getDirectDatabaseConfig } = require("./database-connection");

const SAFE_PROVISIONING_REASONS = new Map([
  ["ADMIN_EMAIL and ADMIN_PASSWORD are required", "ADMIN_CREDENTIALS_REQUIRED"],
  ["ADMIN_PASSWORD must contain at least 12 characters", "ADMIN_PASSWORD_TOO_SHORT"],
  [
    "The configured email already belongs to a non-admin account; refusing to promote it",
    "CONFIGURED_ACCOUNT_NOT_ADMIN",
  ],
  [
    "An unrelated student account exists; refuse to silently promote or create an admin",
    "DATABASE_NOT_EMPTY",
  ],
]);

function logProvisioningFailure(error) {
  const code = error && typeof error === "object" ? error.code : undefined;
  const safeCode =
    typeof code === "string" &&
    (/^[0-9A-Z]{5}$/.test(code) ||
      /^E[A-Z][A-Z0-9_]{1,31}$/.test(code) ||
      /^ERR_[A-Z0-9_]{1,32}$/.test(code))
      ? code
      : "ADMIN_PROVISIONING_FAILED";
  const reason =
    error instanceof Error
      ? SAFE_PROVISIONING_REASONS.get(error.message)
      : undefined;

  console.error(JSON.stringify({
    event: "admin_provisioning_failed",
    run_id: randomUUID(),
    operation: "seed_admin",
    stage: "provisioning",
    code: safeCode,
    ...(reason ? { reason } : {}),
  }));
}

async function main() {
  const email = process.env.ADMIN_EMAIL?.toLowerCase().trim();
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME || "Administrator";

  if (!email || !password) {
    throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD are required");
  }
  if (password.length < 12) {
    throw new Error("ADMIN_PASSWORD must contain at least 12 characters");
  }

  const directConfig = getDirectDatabaseConfig(
    process.env,
    "DB_OWNER",
    "DB_OWNER_PASSWORD",
  );
  const pool = new Pool(
    directConfig || {
      host: process.env.DB_HOST || "localhost",
      port: Number(process.env.DB_PORT || "5432"),
      database: process.env.DB_NAME || "campusconnect",
      user: process.env.DB_USER || "campusconnect",
      password: process.env.DB_PASSWORD,
    },
  );
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('campusconnect:first-admin'))");

    const existing = await client.query(
      `SELECT u.id, p.role
       FROM auth.users u
       LEFT JOIN public.profiles p ON p.id = u.id
       WHERE LOWER(u.email) = $1`,
      [email],
    );

    if (existing.rows.length > 0) {
      if (existing.rows[0].role !== "admin") {
        throw new Error(
          "The configured email already belongs to a non-admin account; refusing to promote it",
        );
      }
      await client.query("COMMIT");
      console.log("Configured admin already exists; no changes made.");
      return;
    }

    const count = await client.query(
      "SELECT count(*)::integer AS count FROM auth.users",
    );
    if (count.rows[0].count > 0) {
      throw new Error(
        "An unrelated student account exists; refuse to silently promote or create an admin",
      );
    }

    const hash = await argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 4,
    });
    const result = await client.query(
      `INSERT INTO auth.users
       (email, encrypted_password, email_confirmed_at, raw_user_meta_data)
       VALUES ($1, $2, NOW(), $3)
       RETURNING id`,
      [email, hash, JSON.stringify({ name, role: "admin" })],
    );
    await client.query(
      "UPDATE public.profiles SET role = 'admin', name = $2 WHERE id = $1",
      [result.rows[0].id, name],
    );
    await client.query("COMMIT");
    console.log("First-admin account provisioned.");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    logProvisioningFailure(error);
    process.exitCode = 1;
  });
}

module.exports = { logProvisioningFailure };
