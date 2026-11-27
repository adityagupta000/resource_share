import { NextRequest, NextResponse } from 'next/server';


/**
 * Serve uploaded files dynamically
 * This handles files uploaded after the Next.js build
 */
export async function GET(
  _request: NextRequest,
  _context: { params: Promise<{ path: string[] }> },
) {
  return NextResponse.json(
    { error: "Legacy public uploads are unavailable" },
    { status: 404, headers: { "Cache-Control": "private, no-store" } },
  );
}
