import { getDashboardProfile, getUser } from "@/lib/auth/server";
import {
  getMaintenanceTimeline,
  getPreviewMaintenanceTimelineData,
} from "@/lib/maintenance-history";
import { parseTimelineRange } from "@/lib/maintenance-timeline";
import { NextRequest, NextResponse } from "next/server";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest) {
  const { user, error } = await getUser();
  if (error || !user) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: PRIVATE_HEADERS },
    );
  }

  const profile = await getDashboardProfile(user.id);
  if (profile?.role !== "admin") {
    return NextResponse.json(
      { error: "Forbidden" },
      { status: 403, headers: PRIVATE_HEADERS },
    );
  }

  const parsedRange = parseTimelineRange(
    request.nextUrl.searchParams.get("from"),
    request.nextUrl.searchParams.get("to"),
  );
  if (!parsedRange.range) {
    return NextResponse.json(
      { error: parsedRange.error },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  const data = user.isPreview
    ? getPreviewMaintenanceTimelineData(parsedRange.range)
    : await getMaintenanceTimeline(parsedRange.range);

  return NextResponse.json(data, { headers: PRIVATE_HEADERS });
}
