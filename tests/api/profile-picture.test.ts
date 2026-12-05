/** @jest-environment node */

const mockQuery = jest.fn();
const mockTransaction = jest.fn();
const transactionQuery = jest.fn();

jest.mock("@/lib/database/client", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
  transaction: (...args: unknown[]) => mockTransaction(...args),
}));
jest.mock("@/lib/api-utils", () => ({
  withAuth: (
    handler: (userId: string, request: unknown) => Promise<Response>,
    request: unknown,
  ) => handler("user-b", request),
  withAccountRateLimit: jest.fn(async () => ({ success: true })),
}));
jest.mock("@/lib/csrf.server", () => ({
  withCSRFProtection: (handler: unknown) => handler,
}));
jest.mock("next/cache", () => ({
  revalidateTag: jest.fn(),
  revalidatePath: jest.fn(),
}));
jest.mock("@/lib/cache", () => ({
  CACHE_TAGS: { PROFILES: "profiles" },
}));

import { NextRequest, NextResponse } from "next/server";
import { PATCH } from "@/app/api/profile/route";
import { withAccountRateLimit } from "@/lib/api-utils";

const userId = "00000000-0000-4000-8000-000000000002";
const profilePictureId = "00000000-0000-4000-8000-000000000003";
const pictureReference = `/api/files/${profilePictureId}`;

function patchRequest(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api/profile", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("PATCH /api/profile profile picture ownership", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTransaction.mockImplementation(
      async (callback: (client: { query: typeof transactionQuery }) => unknown) =>
        callback({ query: transactionQuery }),
    );
  });

  it("attaches the authenticated user's unexpired temporary profile asset", async () => {
    transactionQuery
      .mockResolvedValueOnce({ rows: [{ profile_picture: null }] })
      .mockResolvedValueOnce({ rows: [{ id: profilePictureId }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [{ id: userId, profile_picture: pictureReference }],
      })
      .mockResolvedValueOnce({ rowCount: 1 });

    const response = await PATCH(patchRequest({
      profile_picture_asset_id: profilePictureId,
    }));

    expect(response.status).toBe(200);
    expect((await response.json()).data.profile_picture).toBe(pictureReference);
    expect(transactionQuery).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("owner_id = $2"),
      [profilePictureId, "user-b"],
    );
    expect(transactionQuery).toHaveBeenNthCalledWith(
      4,
      expect.stringContaining("SET status = 'active'"),
      [profilePictureId, "user-b"],
    );
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("does not attach another user's temporary asset", async () => {
    transactionQuery
      .mockResolvedValueOnce({ rows: [{ profile_picture: null }] })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });

    const response = await PATCH(patchRequest({
      profile_picture_asset_id: profilePictureId,
    }));

    expect(response.status).toBe(404);
    expect(transactionQuery).toHaveBeenCalledTimes(2);
    expect(transactionQuery).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("owner_id = $2"),
      [profilePictureId, "user-b"],
    );
  });

  it("does not update profile or attach an asset after the account limit is reached", async () => {
    jest.mocked(withAccountRateLimit).mockResolvedValueOnce({
      success: false,
      response: NextResponse.json(
        { error: "Too many requests. Please try again later." },
        { status: 429, headers: { "Retry-After": "60" } },
      ),
    });

    const response = await PATCH(
      patchRequest({ profile_picture_asset_id: profilePictureId }),
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockQuery).not.toHaveBeenCalled();
  });
});
