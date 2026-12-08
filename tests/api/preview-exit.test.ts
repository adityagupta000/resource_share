/** @jest-environment node */

import { NextRequest } from "next/server";

const mockVerifyJWTOnly = jest.fn();
const mockVerifyPreviewToken = jest.fn();

jest.mock("@/lib/csrf.server", () => ({
  withCSRFProtection: (handler: unknown) => handler,
}));
jest.mock("@/lib/auth/jwt-only", () => ({
  verifyJWTOnly: (token: string) => mockVerifyJWTOnly(token),
}));
jest.mock("@/lib/preview/session", () => ({
  PREVIEW_COOKIE_NAME: "campusconnect_preview",
  verifyPreviewToken: (token: string) => mockVerifyPreviewToken(token),
}));

import { POST } from "@/app/api/preview/exit/route";

function request(cookies: string): NextRequest {
  return new NextRequest("http://localhost/api/preview/exit", {
    method: "POST",
    headers: { cookie: cookies },
  });
}

describe("POST /api/preview/exit", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns to the homepage when a demo preview has no regular session", async () => {
    mockVerifyPreviewToken.mockResolvedValue(true);

    const response = await POST(
      request("campusconnect_preview=valid-preview"),
    );

    expect(await response.json()).toEqual({ destination: "/" });
    expect(response.headers.get("set-cookie")).toContain(
      "campusconnect_preview=;",
    );
    expect(mockVerifyJWTOnly).not.toHaveBeenCalled();
  });

  it("returns to the workspace when a regular session is present", async () => {
    mockVerifyPreviewToken.mockResolvedValue(true);
    mockVerifyJWTOnly.mockResolvedValue(true);

    const response = await POST(
      request(
        "campusconnect_preview=valid-preview; campusconnect_session=valid-session",
      ),
    );

    expect(await response.json()).toEqual({ destination: "/dashboard" });
    expect(mockVerifyJWTOnly).toHaveBeenCalledWith("valid-session");
  });
});
