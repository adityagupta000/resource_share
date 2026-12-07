import { NextResponse } from "next/server";
import type { PoolClient, QueryResultRow } from "pg";
import { withAccountRateLimit } from "@/lib/api-utils";
import { query } from "@/lib/database/client";
import { verifyPassword } from "@/lib/auth/self-hosted";

type StaffCredentialRow = QueryResultRow & {
  role: string;
  is_suspended: boolean;
  password_hash: string | null;
};

type QueryExecutor = Pick<PoolClient, "query">;

export type StaffRole = "admin" | "moderator";

export async function verifyStaffActionPassword(
  userId: string,
  password: string | undefined,
  allowedRoles: readonly StaffRole[],
  executor?: QueryExecutor,
): Promise<{ ok: true } | { ok: false; response: NextResponse }> {
  const rateLimit = await withAccountRateLimit(
    userId,
    "staff-action-password",
    5,
  );
  if (!rateLimit.success) {
    return { ok: false, response: rateLimit.response };
  }

  const sql = `SELECT p.role,
                      COALESCE(a.suspended_at IS NOT NULL, FALSE) AS is_suspended,
                      c.password_hash
               FROM public.profiles AS p
               LEFT JOIN auth.account_access AS a ON a.user_id = p.id
               LEFT JOIN auth.staff_action_credentials AS c ON c.user_id = p.id
               WHERE p.id = $1${executor ? " FOR UPDATE OF p" : ""}`;
  const result = executor
    ? await executor.query<StaffCredentialRow>(sql, [userId])
    : await query<StaffCredentialRow>(sql, [userId]);
  const staff = result.rows[0];

  if (
    !staff ||
    !allowedRoles.includes(staff.role as StaffRole) ||
    staff.is_suspended
  ) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    };
  }

  if (!staff.password_hash) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            "An action password has not been configured for this staff account. Contact a campus administrator.",
        },
        { status: 428 },
      ),
    };
  }

  if (!password) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Action password is required." },
        { status: 400 },
      ),
    };
  }

  if (password.length > 1024) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Action password is too long." },
        { status: 400 },
      ),
    };
  }

  if (!(await verifyPassword(password, staff.password_hash))) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "The action password is incorrect." },
        { status: 403 },
      ),
    };
  }

  return { ok: true };
}
