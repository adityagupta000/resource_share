const argon2 = require("argon2");
const { Pool } = require("pg");
const { getDirectDatabaseConfig } = require("./database-connection");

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

main().catch((error) => {
  console.error(
    "Admin provisioning failed:",
    error instanceof Error ? error.message : "Unknown error",
  );
  process.exit(1);
});
