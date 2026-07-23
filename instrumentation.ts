export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { query } = await import("@/lib/database/client");
    const { hashPassword } = await import("@/lib/auth/self-hosted");

    try {
      const { rows } = await query("SELECT COUNT(*) AS count FROM auth.users");
      const userCount = parseInt(rows[0]?.count ?? "0", 10);

      if (userCount > 0) return;

      const email = process.env.ADMIN_EMAIL;
      const password = process.env.ADMIN_PASSWORD;
      const name = process.env.ADMIN_NAME ?? "Administrator";

      if (!email || !password) {
        console.warn(
          "[seed] No users in DB. Set ADMIN_EMAIL and ADMIN_PASSWORD in .env to auto-create an admin on first boot.",
        );
        return;
      }

      const hash = await hashPassword(password);

      await query("BEGIN");
      const userResult = await query(
        `INSERT INTO auth.users (email, encrypted_password, email_confirmed_at, raw_user_meta_data)
         VALUES ($1, $2, NOW(), $3)
         RETURNING id`,
        [
          email.toLowerCase().trim(),
          hash,
          JSON.stringify({ name, role: "admin" }),
        ],
      );
      const userId = userResult.rows[0].id;

      // The on_auth_user_created trigger already created the profile row.
      // Just promote it to admin.
      await query(
        `UPDATE profiles SET role = 'admin', name = $2 WHERE id = $1`,
        [userId, name],
      );
      await query("COMMIT");

      console.log(`[seed] Admin account created: ${email}`);
      console.log("[seed] Change ADMIN_PASSWORD in .env after first login.");
    } catch (err) {
      await query("ROLLBACK").catch(() => {});
      console.error("[seed] Failed to seed admin:", err);
    }
  }
}
