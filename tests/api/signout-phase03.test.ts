/** @jest-environment node */

jest.mock("@/lib/auth/self-hosted", () => ({
  signOut: jest.fn(),
}));

import { NextRequest } from "next/server";
import { signOut } from "@/lib/auth/self-hosted";
import { POST } from "@/app/api/auth/signout/route";

const mockSignOut = jest.mocked(signOut);

function requestWithSession(token?: string): NextRequest {
  const request = new NextRequest("http://localhost/api/auth/signout", {
    method: "POST",
    headers: { "x-csrf-token": "test-csrf-token" },
  });
  Object.defineProperty(request, "cookies", {
    value: {
      get: (name: string) =>
        name === "campusconnect_session" && token
          ? { value: token }
          : name === "csrf_token"
            ? { value: "test-csrf-token" }
            : undefined,
    },
  });
  return request;
}

describe("sign-out revocation contract", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("revokes the session and clears the local cookie", async () => {
    mockSignOut.mockResolvedValue();

    const response = await POST(requestWithSession("session-token"));

    expect(mockSignOut).toHaveBeenCalledWith("session-token");
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain(
      "campusconnect_session=",
    );
  });

  it("clears the cookie and reports revocation failure", async () => {
    mockSignOut.mockRejectedValue(new Error("database unavailable"));

    const response = await POST(requestWithSession("session-token"));

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "Session revocation failed",
    });
    expect(response.headers.get("set-cookie")).toContain(
      "campusconnect_session=",
    );
  });
});
