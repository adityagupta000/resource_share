/** @jest-environment node */

import { NextRequest } from "next/server";

const mockTransaction = jest.fn();
const mockWithAuth = jest.fn();
const mockWithAccountRateLimit = jest.fn();
const mockVerifyStaffActionPassword = jest.fn();
const mockClientQuery = jest.fn();
const resourceId = "00000000-0000-4000-8000-000000000021";
const ownerId = "00000000-0000-4000-8000-000000000022";
const moderatorId = "00000000-0000-4000-8000-000000000023";
let mockCallerId = ownerId;
let mockCallerRole: "admin" | "moderator" | "student" = "student";

jest.mock("@/lib/api-utils", () => ({
  withAuth: (...args: unknown[]) => mockWithAuth(...args),
  withAccountRateLimit: (...args: unknown[]) =>
    mockWithAccountRateLimit(...args),
}));
jest.mock("@/lib/csrf.server", () => ({
  withCSRFProtection: (handler: unknown) => handler,
}));
jest.mock("@/lib/database/client", () => ({
  query: jest.fn(),
  transaction: (...args: unknown[]) => mockTransaction(...args),
}));
jest.mock("@/lib/security/staff-action-password", () => ({
  verifyStaffActionPassword: (...args: unknown[]) =>
    mockVerifyStaffActionPassword(...args),
}));
jest.mock("next/cache", () => ({ revalidateTag: jest.fn() }));
jest.mock("@/lib/cache", () => ({
  CACHE_TAGS: { RESOURCES: "resources" },
}));
jest.mock("@/lib/storage/assets", () => ({
  getFileIdFromReference: jest.fn(),
}));
jest.mock("@/lib/storage/local", () => ({
  deletePrivateFile: jest.fn(),
}));
jest.mock("@/lib/logger", () => ({
  getSafeErrorCategory: jest.fn(),
  logSafeError: jest.fn(),
}));

import { PATCH } from "@/app/api/resources/[id]/route";

function request(body: unknown): NextRequest {
  return new NextRequest(`http://localhost/api/resources/${resourceId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("PATCH /api/resources/[id] verification permissions", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCallerId = ownerId;
    mockCallerRole = "student";
    mockWithAuth.mockImplementation(
      async (handler, apiRequest) => handler(mockCallerId, apiRequest),
    );
    mockWithAccountRateLimit.mockResolvedValue({ success: true });
    mockVerifyStaffActionPassword.mockResolvedValue({ ok: true });
    mockClientQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("SELECT uploaded_by")) {
        return { rows: [{ uploaded_by: ownerId }] };
      }
      if (sql.includes("SELECT role")) {
        return { rows: [{ role: mockCallerRole }] };
      }
      if (sql.includes("UPDATE resources")) {
        return { rows: [{ id: resourceId, verified: true }] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    });
    mockTransaction.mockImplementation(async (callback) =>
      callback({ query: mockClientQuery }),
    );
  });

  it("explains that both administrators and moderators can change verification", async () => {
    const response = await PATCH(
      request({ verified: true }),
      { params: Promise.resolve({ id: resourceId }) },
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error:
        "Only administrators and moderators can change resource verification",
    });
    expect(mockVerifyStaffActionPassword).not.toHaveBeenCalled();
    expect(mockClientQuery).toHaveBeenCalledTimes(2);
  });

  it("allows a moderator to change verification with the staff action password", async () => {
    mockCallerId = moderatorId;
    mockCallerRole = "moderator";

    const response = await PATCH(
      request({ verified: true, actionPassword: "synthetic-action-password" }),
      { params: Promise.resolve({ id: resourceId }) },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      data: { id: resourceId, verified: true },
    });
    expect(mockVerifyStaffActionPassword).toHaveBeenCalledWith(
      moderatorId,
      "synthetic-action-password",
      ["admin", "moderator"],
      expect.objectContaining({ query: mockClientQuery }),
    );
    expect(mockClientQuery).toHaveBeenCalledTimes(3);
  });
});
