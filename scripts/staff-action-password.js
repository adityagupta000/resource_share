"use strict";

const argon2 = require("argon2");
const { Pool } = require("pg");
const readline = require("node:readline");
const readlinePromises = require("node:readline/promises");
const { getDirectDatabaseConfig } = require("./database-connection");

function readMasked(prompt) {
  const input = process.stdin;
  if (!input.isTTY || typeof input.setRawMode !== "function") {
    return Promise.reject(
      new Error("Action-password enrollment requires an interactive terminal."),
    );
  }

  readline.emitKeypressEvents(input);
  input.setEncoding("utf8");

  return new Promise((resolve, reject) => {
    let value = "";
    const cleanup = () => {
      input.removeListener("keypress", onKeypress);
      input.setRawMode(false);
      input.pause();
      process.stdout.write("\n");
    };
    const onKeypress = (character, key) => {
      if (key.ctrl && key.name === "c") {
        cleanup();
        reject(new Error("Operation cancelled."));
        return;
      }
      if (key.name === "return") {
        cleanup();
        resolve(value);
        return;
      }
      if (key.name === "backspace") {
        value = value.slice(0, -1);
        process.stdout.write("\b \b");
        return;
      }
      if (!key.ctrl && !key.meta && character) {
        value += character;
        process.stdout.write("*");
      }
    };

    process.stdout.write(prompt);
    input.setRawMode(true);
    input.resume();
    input.on("keypress", onKeypress);
  });
}

async function askEmail() {
  const prompt = readlinePromises.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    return (await prompt.question("Staff account email: "))
      .trim()
      .toLowerCase();
  } finally {
    prompt.close();
  }
}

async function verifyHash(password, hash) {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

async function main() {
  const operation = process.argv[2];
  if (!["enroll", "change", "recover"].includes(operation)) {
    throw new Error("Use enroll, change, or recover.");
  }

  const config = getDirectDatabaseConfig(
    process.env,
    "DB_OWNER",
    "DB_OWNER_PASSWORD",
  );
  if (!config) {
    throw new Error("A direct database owner connection is required.");
  }

  const pool = new Pool(config);
  const client = await pool.connect();
  try {
    const email = await askEmail();
    if (!email) {
      throw new Error("A staff account email is required.");
    }

    await client.query("BEGIN");
    const staffResult = await client.query(
      `SELECT u.id, u.encrypted_password,
              p.role, COALESCE(a.suspended_at IS NOT NULL, FALSE) AS is_suspended,
              c.password_hash
       FROM auth.users AS u
       JOIN public.profiles AS p ON p.id = u.id
       LEFT JOIN auth.account_access AS a ON a.user_id = u.id
       LEFT JOIN auth.staff_action_credentials AS c ON c.user_id = u.id
       WHERE LOWER(u.email) = $1
       FOR UPDATE OF u, p`,
      [email],
    );
    const staff = staffResult.rows[0];
    if (
      !staff ||
      !["admin", "moderator"].includes(staff.role) ||
      staff.is_suspended
    ) {
      throw new Error(
        "The account is not an active administrator or moderator.",
      );
    }

    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      `campusconnect:staff-action-password:${staff.id}`,
    ]);

    if (operation === "enroll" && staff.password_hash) {
      throw new Error("The account already has an action password.");
    }
    if (operation === "change" && !staff.password_hash) {
      throw new Error("Enroll an action password before changing it.");
    }
    if (operation === "change") {
      const currentPassword = await readMasked("Current action password: ");
      if (!(await verifyHash(currentPassword, staff.password_hash))) {
        throw new Error("The current action password is incorrect.");
      }
    }

    const newPassword = await readMasked("New action password: ");
    const confirmation = await readMasked("Confirm action password: ");
    if (newPassword !== confirmation) {
      throw new Error("The action-password entries do not match.");
    }
    if (
      newPassword.length < 12 ||
      Buffer.byteLength(newPassword, "utf8") > 1024
    ) {
      throw new Error(
        "Action passwords must contain at least 12 characters and at most 1024 UTF-8 bytes.",
      );
    }
    if (await verifyHash(newPassword, staff.encrypted_password)) {
      throw new Error(
        "The action password must differ from the login password.",
      );
    }

    const passwordHash = await argon2.hash(newPassword, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 4,
    });
    await client.query(
      `INSERT INTO auth.staff_action_credentials (user_id, password_hash)
       VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE
         SET password_hash = EXCLUDED.password_hash,
             updated_at = NOW()`,
      [staff.id, passwordHash],
    );
    await client.query("COMMIT");
    console.log(
      `Action-password ${operation} completed for active staff account.`,
    );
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
    const message =
      error instanceof Error
        ? error.message
        : "Action-password operation failed.";
    console.error(message);
    process.exitCode = 1;
  });
}

module.exports = { main, readMasked };
