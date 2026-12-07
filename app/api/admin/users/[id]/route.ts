import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withAuthenticatedRateLimit } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import {
  executeAdminUserAction,
  query,
  type AdminUserAction,
} from "@/lib/database/client";
import { validateUUID } from "@/lib/authorization";
import { adminUserActionSchema } from "@/lib/validation";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";
import { verifyStaffActionPassword } from "@/lib/security/staff-action-password";

type RouteContext = { params: Promise<{ id: string }> };

const handlePUT = withCSRFProtection(
  async (request: NextRequest, context: RouteContext) => {
    const rateLimit = await withAuthenticatedRateLimit(
      request,
      "admin-user-action",
      20,
    );
    if (!rateLimit.success) {
      return rateLimit.response!;
    }
    const operatorId = rateLimit.userId;
    if (!operatorId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await context.params;
    try {
      validateUUID(id);
    } catch {
      return NextResponse.json({ error: "Invalid user ID" }, { status: 400 });
    }

    const parsed = adminUserActionSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || "Invalid user action",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 },
      );
    }

    try {
      const operatorResult = await query<{
        role: string | null;
        is_suspended: boolean;
      }>(
        `SELECT p.role,
                COALESCE(a.suspended_at IS NOT NULL, FALSE) AS is_suspended
         FROM public.profiles AS p
         LEFT JOIN auth.account_access AS a ON a.user_id = p.id
         WHERE p.id = $1`,
        [operatorId],
      );
      const operator = operatorResult.rows[0];
      if (operator?.role !== "admin" || operator.is_suspended) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }

      const { actionPassword, ...actionData } = parsed.data;
      const action: AdminUserAction =
        "role" in actionData
          ? {
              action: "change_role",
              role: actionData.role,
              reason: actionData.reason,
            }
          : actionData;

      const passwordCheck = await verifyStaffActionPassword(
        operatorId,
        actionPassword,
        ["admin"],
      );
      if (!passwordCheck.ok) {
        return passwordCheck.response;
      }

      const outcome = await executeAdminUserAction(operatorId, id, action);

      if (outcome.result_code === "forbidden") {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      if (outcome.result_code === "not_found") {
        return NextResponse.json({ error: "User not found" }, { status: 404 });
      }
      if (outcome.result_code === "last_admin") {
        return NextResponse.json(
          { error: "At least one other usable administrator must remain" },
          { status: 409 },
        );
      }
      if (outcome.result_code === "self_action") {
        return NextResponse.json(
          { error: "You cannot suspend or demote your own account" },
          { status: 409 },
        );
      }
      if (outcome.result_code === "invalid_request") {
        return NextResponse.json(
          { error: "Invalid user action" },
          { status: 400 },
        );
      }

      return NextResponse.json({
        success: true,
        unchanged: outcome.result_code === "unchanged",
        data: {
          id,
          role: outcome.account_role,
          is_suspended: outcome.is_suspended,
        },
      });
    } catch (error) {
      logSafeError("admin.user_action.failed", error, {
        operation: "manage_user_access",
        stage: "database_action",
        errorCategory: getSafeErrorCategory(error),
      });
      return NextResponse.json(
        { error: "Failed to update user access" },
        { status: 500 },
      );
    }
  },
);

export { handlePUT as PUT };
