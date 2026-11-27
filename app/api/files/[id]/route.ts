import { NextRequest, NextResponse } from "next/server";
import { internalServerErrorResponse } from "@/lib/api-utils";
import { requireAuth, UnauthorizedError } from "@/lib/auth/middleware";
import { getAccessibleFileAsset } from "@/lib/storage/assets";
import { servePrivateFile } from "@/lib/storage/server";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireAuth(request);
    const { id } = await params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return NextResponse.json({ error: "File not found" }, { status: 404 });
    }

    const asset = await getAccessibleFileAsset(id, user.id);
    if (!asset) {
      return NextResponse.json({ error: "File not found" }, { status: 404 });
    }

    return await servePrivateFile(asset, request);
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return internalServerErrorResponse("files.serve_failed", error);
  }
}
