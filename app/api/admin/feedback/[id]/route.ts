import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withAccountRateLimit, withAdminAuth } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import { transaction } from "@/lib/database/client";
import { validateUUID } from "@/lib/authorization";
import { resolveFeedbackSchema } from "@/lib/validation";
import type { Feedback } from "@/lib/types";
import {
  logSecurityEvent,
  SecurityEventType,
  SecuritySeverity,
} from "@/lib/security/audit-log";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";
import { verifyStaffActionPassword } from "@/lib/security/staff-action-password";

type FeedbackStatus = Feedback["status"];
type FeedbackResolution = {
  id: string;
  status: FeedbackStatus;
  resolved_at: Date | string | null;
};

const handlePUT = withCSRFProtection(
  async (
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
  ) => {
    return withAdminAuth(async (operatorId) => {
      const { id } = await context.params;

      try {
        validateUUID(id);
      } catch {
        return NextResponse.json(
          { error: "Invalid feedback ID" },
          { status: 400 },
        );
      }

      const parsed = resolveFeedbackSchema.safeParse(
        await request.json().catch(() => null),
      );
      if (!parsed.success) {
        return NextResponse.json(
          {
            error: parsed.error.issues[0]?.message || "Invalid feedback update",
            fieldErrors: parsed.error.flatten().fieldErrors,
          },
          { status: 400 },
        );
      }

      const rateLimit = await withAccountRateLimit(
        operatorId,
        "feedback-resolution",
        30,
      );
      if (!rateLimit.success) {
        return rateLimit.response!;
      }

      try {
        const outcome = await transaction(async (client) => {
          const passwordCheck = await verifyStaffActionPassword(
            operatorId,
            parsed.data.actionPassword,
            ["admin", "moderator"],
            client,
          );
          if (!passwordCheck.ok) {
            return { kind: "unauthorized" as const, response: passwordCheck.response };
          }

          const currentResult = await client.query<FeedbackResolution>(
            `SELECT id, status, resolved_at
             FROM public.feedback
             WHERE id = $1
             FOR UPDATE`,
            [id],
          );
          const current = currentResult.rows[0];
          if (!current) {
            return { kind: "not_found" as const };
          }

          if (current.status === "resolved") {
            return { kind: "unchanged" as const, feedback: current };
          }

          if (current.status !== "open" && current.status !== "in-progress") {
            return {
              kind: "invalid_transition" as const,
              currentStatus: current.status,
            };
          }

          const updateResult = await client.query<FeedbackResolution>(
            `UPDATE public.feedback
             SET status = 'resolved', resolved_at = NOW()
             WHERE id = $1 AND status = $2
             RETURNING id, status, resolved_at`,
            [id, current.status],
          );
          const feedback = updateResult.rows[0];
          if (!feedback) {
            throw new Error("Feedback resolution update returned no row");
          }

          return {
            kind: "updated" as const,
            previousStatus: current.status,
            feedback,
          };
        });

        if (outcome.kind === "unauthorized") {
          return outcome.response;
        }
        if (outcome.kind === "not_found") {
          return NextResponse.json(
            { error: "Feedback not found" },
            { status: 404 },
          );
        }
        if (outcome.kind === "invalid_transition") {
          return NextResponse.json(
            { error: `Cannot resolve feedback from status '${outcome.currentStatus}'` },
            { status: 409 },
          );
        }

        if (outcome.kind === "updated") {
          await logSecurityEvent({
            eventType: SecurityEventType.ADMIN_ACTION,
            severity: SecuritySeverity.LOW,
            userId: operatorId,
            metadata: {
              action: "feedback_resolved",
              feedbackId: id,
              previousStatus: outcome.previousStatus,
              status: outcome.feedback.status,
            },
            message: "Staff member resolved feedback",
          });
          revalidateTag(CACHE_TAGS.FEEDBACK, {});
        }

        return NextResponse.json({
          success: true,
          unchanged: outcome.kind === "unchanged",
          data: outcome.feedback,
        });
      } catch (error) {
        logSafeError("feedback.resolve.failed", error, {
          operation: "resolve_feedback",
          stage: "database_write",
          errorCategory: getSafeErrorCategory(error),
        });
        return NextResponse.json(
          { error: "Failed to resolve feedback" },
          { status: 500 },
        );
      }
    }, request);
  },
);

export { handlePUT as PUT };
