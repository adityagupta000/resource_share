import { NextResponse } from "next/server";
import { transaction } from "@/lib/database/client";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";

const READINESS_STATEMENT_TIMEOUT = "SET LOCAL statement_timeout = '1500ms'";

export async function GET() {
  try {
    const result = await transaction(async (client) => {
      await client.query(READINESS_STATEMENT_TIMEOUT);
      return client.query<{ ready: boolean }>(
        "SELECT ready FROM public.campusconnect_migration_state WHERE id = TRUE",
      );
    });

    if (result.rows[0]?.ready !== true) {
      return NextResponse.json({ status: "not_ready" }, { status: 503 });
    }

    return NextResponse.json({ status: "ready" });
  } catch (error) {
    logSafeError("health.readiness_check.failed", error, {
      operation: "health_readiness_check",
      stage: "migration_state_read",
      errorCategory: getSafeErrorCategory(error),
    });
    return NextResponse.json({ status: "not_ready" }, { status: 503 });
  }
}
