import { NextRequest, NextResponse } from "next/server";
import {
  internalServerErrorResponse,
  withAuthenticatedRateLimit,
} from "@/lib/api-utils";
import { getAccessibleFileAsset } from "@/lib/storage/assets";
import { servePrivateFile } from "@/lib/storage/server";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const rateLimit = await withAuthenticatedRateLimit(
      request,
      "private-file-read",
      60,
    );
    if (!rateLimit.success) {
      return rateLimit.response!;
    }
    const userId = rateLimit.userId!;
    const { id } = await params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return NextResponse.json({ error: "File not found" }, { status: 404 });
    }

    const asset = await getAccessibleFileAsset(id, userId);
    if (!asset) {
      return NextResponse.json({ error: "File not found" }, { status: 404 });
    }

    return await servePrivateFile(asset, request);
  } catch (error) {
    return internalServerErrorResponse("files.serve_failed", error);
  }
}
