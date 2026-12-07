/** @jest-environment node */

jest.mock("@/lib/api-utils", () => ({
  withAuth: (
    handler: (userId: string, request: unknown) => Promise<unknown>,
    request: unknown,
  ) => handler("user-1", request),
  withAccountRateLimit: jest.fn(async () => ({ success: true })),
}));
jest.mock("@/lib/authorization", () => ({
  verifyResourceOwnershipOrAdmin: jest.fn(),
  validateUUID: jest.fn(),
  AuthorizationError: class AuthorizationError extends Error {},
}));
jest.mock("@/lib/csrf.server", () => ({
  withCSRFProtection: (handler: (...args: never[]) => unknown) => handler,
}));
jest.mock("@/lib/database/client", () => ({
  query: jest.fn(),
  transaction: jest.fn(),
}));
jest.mock("@/lib/storage/local", () => ({
  deletePrivateFile: jest.fn(),
}));
jest.mock("next/cache", () => ({
  revalidateTag: jest.fn(),
}));

import { NextRequest, NextResponse } from "next/server";
import { query, transaction } from "@/lib/database/client";
import { withAccountRateLimit } from "@/lib/api-utils";
import { deletePrivateFile } from "@/lib/storage/local";
import { DELETE } from "@/app/api/resources/[id]/route";

describe("DELETE /api/resources/[id] private file cleanup", () => {
  const transactionQuery = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "";
    transactionQuery
      .mockResolvedValueOnce({
        rows: [{
          file_url: "/api/files/00000000-0000-4000-8000-000000000002",
          uploaded_by: "user-1",
        }],
      } as never)
      .mockResolvedValueOnce({
        rows: [{ role: "student" }],
      } as never)
      .mockResolvedValueOnce({
        rows: [{ storage_key: "resources/00000000-0000-4000-8000-000000000004.pdf" }],
      } as never)
      .mockResolvedValueOnce({ rowCount: 1 } as never)
      .mockResolvedValueOnce({ rows: [] } as never);
    jest.mocked(transaction).mockImplementation(async (callback) =>
      callback({ query: transactionQuery } as never),
    );
    jest.mocked(query).mockResolvedValue({ rows: [] } as never);
  });

  it("deletes private file data without requiring Supabase credentials", async () => {
    const request = new NextRequest(
      "http://localhost/api/resources/00000000-0000-4000-8000-000000000003",
      { method: "DELETE" },
    );

    const response = await DELETE(request, {
      params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000003" }),
    });

    expect(response.status).toBe(200);
    expect(deletePrivateFile).toHaveBeenCalledWith(
      "resources/00000000-0000-4000-8000-000000000004.pdf",
    );
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transactionQuery).toHaveBeenCalledTimes(5);
    expect(query).toHaveBeenCalledTimes(1);
    expect(JSON.parse(await response.text())).toEqual({ success: true });
  });

  it("does not query or delete storage after the account limit is reached", async () => {
    jest.mocked(withAccountRateLimit).mockResolvedValueOnce({
      success: false,
      response: NextResponse.json(
        { error: "Too many requests. Please try again later." },
        { status: 429, headers: { "Retry-After": "60" } },
      ),
    });

    const response = await DELETE(
      new NextRequest(
        "http://localhost/api/resources/00000000-0000-4000-8000-000000000003",
        { method: "DELETE" },
      ),
      {
        params: Promise.resolve({
          id: "00000000-0000-4000-8000-000000000003",
        }),
      },
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(transaction).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    expect(deletePrivateFile).not.toHaveBeenCalled();
  });
});
