/** @jest-environment node */

jest.mock("@/lib/auth/middleware", () => ({
  requireAuth: jest.fn().mockResolvedValue({
    id: "00000000-0000-4000-8000-000000000001",
  }),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));
jest.mock("@/lib/database/client", () => ({
  query: jest.fn(),
  transaction: jest.fn(),
}));
jest.mock("@/lib/storage/local", () => ({
  deletePrivateFile: jest.fn(),
  uploadPrivateFile: jest.fn(),
  validateFileSize: jest.fn(),
  validateFileType: jest.fn(),
  isAllowedExtension: jest.fn(),
}));
jest.mock("@/lib/csrf.server", () => ({
  withCSRFProtection: <Handler extends (...args: never[]) => unknown>(
    handler: Handler,
  ) => handler,
}));

import { NextRequest } from "next/server";
import { query, transaction } from "@/lib/database/client";
import { deletePrivateFile } from "@/lib/storage/local";
import { apiLimiter } from "@/lib/rate-limit";
import { DELETE } from "@/app/api/upload/route";

describe("temporary private-file deletion input", () => {
  const userId = "00000000-0000-4000-8000-000000000001";

  beforeEach(() => {
    jest.clearAllMocks();
    apiLimiter.reset(`operation:upload-delete:user:${userId}`);
  });

  it.each([
    "../secret.pdf",
    "%2e%2e%2fsecret.pdf",
    "resources\\secret.pdf",
    "000000000000000000000000000000000000",
    "00000000-0000-4000-8000-00000000000g",
  ])("rejects malformed or traversal-shaped file IDs: %s", async (fileId) => {
    const request = new NextRequest(
      `http://localhost/api/upload?fileId=${encodeURIComponent(fileId)}`,
      { method: "DELETE" },
    );

    const response = await DELETE(request);

    expect(response.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it("does not interpret a legacy path query as a deletable file ID", async () => {
    const request = new NextRequest(
      "http://localhost/api/upload?path=%2Fuploads%2Fresources%2F00000000-0000-4000-8000-000000000002%2Fnotes.pdf",
      { method: "DELETE" },
    );

    const response = await DELETE(request);

    expect(response.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it("does not query or delete storage after the account limit is reached", async () => {
    const key = `operation:upload-delete:user:${userId}`;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      expect((await apiLimiter.check(key, 20)).success).toBe(true);
    }

    const response = await DELETE(
      new NextRequest(
        "http://localhost/api/upload?fileId=00000000-0000-4000-8000-000000000004",
        { method: "DELETE" },
      ),
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(transaction).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    expect(deletePrivateFile).not.toHaveBeenCalled();
  });
});
