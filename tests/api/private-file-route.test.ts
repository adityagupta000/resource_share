/** @jest-environment node */

jest.mock("@/lib/auth/middleware", () => ({
  requireAuth: jest.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));
jest.mock("@/lib/storage/assets", () => ({
  getAccessibleFileAsset: jest.fn(),
}));
jest.mock("@/lib/storage/server", () => ({
  servePrivateFile: jest.fn(),
}));

import { NextRequest } from "next/server";
import {
  requireAuth,
  UnauthorizedError,
} from "@/lib/auth/middleware";
import { getAccessibleFileAsset } from "@/lib/storage/assets";
import { servePrivateFile } from "@/lib/storage/server";
import { GET } from "@/app/api/files/[id]/route";

const FILE_ID = "00000000-0000-4000-8000-000000000001";
const USER_ID = "00000000-0000-4000-8000-000000000002";
const OWNER_ID = "00000000-0000-4000-8000-000000000007";
const asset = {
  id: FILE_ID,
  owner_id: OWNER_ID,
  purpose: "resource" as const,
  storage_key: "resources/00000000-0000-4000-8000-000000000003.pdf",
  original_name: "notes.pdf",
  content_type: "application/pdf",
  size_bytes: 10,
  sha256: "a".repeat(64),
  status: "active" as const,
  resource_id: "00000000-0000-4000-8000-000000000004",
  lost_item_id: null,
};

function request(): NextRequest {
  return new NextRequest(`http://localhost/api/files/${FILE_ID}`);
}

describe("authenticated private-file route", () => {
  const mockRequireAuth = jest.mocked(requireAuth);
  const mockGetAsset = jest.mocked(getAccessibleFileAsset);
  const mockServeFile = jest.mocked(servePrivateFile);

  beforeEach(() => {
    mockRequireAuth.mockResolvedValue({ id: USER_ID } as never);
    mockGetAsset.mockResolvedValue(asset);
    mockServeFile.mockResolvedValue(new Response("synthetic file bytes"));
  });

  it("serves a linked file to an authenticated campus member", async () => {
    const response = await GET(request(), {
      params: Promise.resolve({ id: FILE_ID }),
    });

    expect(response.status).toBe(200);
    expect(mockGetAsset).toHaveBeenCalledWith(FILE_ID, USER_ID);
    expect(mockServeFile).toHaveBeenCalledWith(asset, expect.anything());
  });

  it("returns not found when an unrelated member has no linked-file access", async () => {
    mockRequireAuth.mockResolvedValue({ id: "00000000-0000-4000-8000-000000000008" } as never);
    mockGetAsset.mockResolvedValue(null);

    const response = await GET(request(), {
      params: Promise.resolve({ id: FILE_ID }),
    });

    expect(response.status).toBe(404);
    expect(mockServeFile).not.toHaveBeenCalled();
  });

  it("fails closed when the session is missing or revoked", async () => {
    mockRequireAuth.mockRejectedValue(new UnauthorizedError());

    const response = await GET(request(), {
      params: Promise.resolve({ id: FILE_ID }),
    });

    expect(response.status).toBe(401);
    expect(mockGetAsset).not.toHaveBeenCalled();
  });

  it.each([
    "../secret.pdf",
    "%2e%2e%2fsecret.pdf",
    "resources\\secret.pdf",
    "not-a-uuid",
  ])("rejects malformed or traversal-shaped file IDs: %s", async (fileId) => {
    const response = await GET(request(), {
      params: Promise.resolve({ id: fileId }),
    });

    expect(response.status).toBe(404);
    expect(mockGetAsset).not.toHaveBeenCalled();
    expect(mockServeFile).not.toHaveBeenCalled();
  });

  it("reports storage permission failures as server errors without leaking paths", async () => {
    mockServeFile.mockRejectedValue(
      new Error("EACCES while reading C:\\private\\student-document.pdf"),
    );

    const response = await GET(request(), {
      params: Promise.resolve({ id: FILE_ID }),
    });

    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("student-document.pdf");
  });

  it("does not convert database failures into not-found authorization results", async () => {
    mockGetAsset.mockRejectedValue(new Error("synthetic database outage"));

    const response = await GET(request(), {
      params: Promise.resolve({ id: FILE_ID }),
    });

    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("database outage");
  });
});
