/** @jest-environment node */

import { NextRequest } from "next/server";
import {
  checkRateLimit,
  RATE_LIMITS,
} from "@/lib/security/rate-limit";
import { POST } from "@/app/api/auth/resend-confirmation/route";
import { resendConfirmation } from "@/lib/auth/self-hosted";
import {
  sendConfirmationEmail,
  validateConfirmationEmailConfiguration,
} from "@/lib/email/service";

jest.mock("@/lib/auth/self-hosted", () => ({
  resendConfirmation: jest.fn(),
}));

jest.mock("@/lib/email/service", () => ({
  sendConfirmationEmail: jest.fn(),
  validateConfirmationEmailConfiguration: jest.fn(),
}));

jest.mock("@/lib/security/rate-limit", () =>
  jest.requireActual("@/lib/security/rate-limit"),
);

const resendConfirmationMock = jest.mocked(resendConfirmation);
const sendConfirmationEmailMock = jest.mocked(sendConfirmationEmail);
let clientIpSequence = 1;

function resendRequest(
  email = "student@example.test",
  clientIp = `198.51.100.${clientIpSequence++}`,
) {
  return new NextRequest("http://localhost/api/auth/resend-confirmation", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-campusconnect-client-ip": clientIp,
    },
    body: JSON.stringify({ email }),
  });
}

describe("POST /api/auth/resend-confirmation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(validateConfirmationEmailConfiguration).mockImplementation(
      () => {},
    );
  });

  it("returns an enumeration-safe response when no pending account exists", async () => {
    resendConfirmationMock.mockResolvedValueOnce(null);

    const response = await POST(resendRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      message:
        "If an unconfirmed account exists for that address, a confirmation email has been sent.",
    });
    expect(sendConfirmationEmailMock).not.toHaveBeenCalled();
  });

  it("resends using the pending account and its latest token", async () => {
    resendConfirmationMock.mockResolvedValueOnce({
      user: {
        id: "student-id",
        email: "student@example.test",
        raw_user_meta_data: { name: "Test Student" },
      },
      confirmation_token: "new-confirmation-token",
    });
    sendConfirmationEmailMock.mockResolvedValueOnce();

    const response = await POST(resendRequest());
    resendConfirmationMock.mockResolvedValueOnce(null);
    const missingResponse = await POST(resendRequest("missing@example.test"));
    const responseBody = await response.json();
    const missingBody = await missingResponse.json();

    expect(response.status).toBe(200);
    expect(response.status).toBe(missingResponse.status);
    expect(responseBody).toMatchObject({ success: true });
    expect(responseBody).toEqual(missingBody);
    expect(sendConfirmationEmailMock).toHaveBeenCalledWith(
      "student@example.test",
      "Test Student",
      "new-confirmation-token",
    );
    expect(sendConfirmationEmailMock).toHaveBeenCalledTimes(1);
  });

  it("keeps the generic response when delivery fails for an existing account", async () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const marker = "synthetic-resend-sensitive-marker";
    resendConfirmationMock.mockResolvedValueOnce({
      user: {
        id: "student-id",
        email: `${marker}@example.test`,
        raw_user_meta_data: { name: "Test Student" },
      },
      confirmation_token: marker,
    });
    sendConfirmationEmailMock.mockRejectedValueOnce(
      new Error(`synthetic SMTP response for ${marker}`),
    );

    try {
      const existingResponse = await POST(
        resendRequest(`${marker}@example.test`),
      );
      resendConfirmationMock.mockResolvedValueOnce(null);
      const missingResponse = await POST(resendRequest("missing@example.test"));

      expect(existingResponse.status).toBe(missingResponse.status);
      expect(await existingResponse.json()).toEqual(
        await missingResponse.json(),
      );
      expect(existingResponse.status).toBe(200);
      expect(sendConfirmationEmailMock).toHaveBeenCalledTimes(1);
      const output = JSON.stringify(errorSpy.mock.calls);
      expect(output).toContain("auth.confirmation_resend.delivery_failed");
      expect(output).not.toContain(marker);
      expect(output).not.toContain("synthetic SMTP response");
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("does not look up an account or send mail after the IP limit is reached", async () => {
    const request = resendRequest("student@example.test", "198.51.100.63");
    for (let attempt = 0; attempt < RATE_LIMITS.EMAIL_VERIFICATION.maxRequests; attempt += 1) {
      expect(checkRateLimit(request, RATE_LIMITS.EMAIL_VERIFICATION).allowed).toBe(
        true,
      );
    }

    const response = await POST(request);

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBeTruthy();
    expect(resendConfirmationMock).not.toHaveBeenCalled();
    expect(sendConfirmationEmailMock).not.toHaveBeenCalled();
  });

  it("returns 413 without looking up an account for an oversized body", async () => {
    const response = await POST(
      new NextRequest("http://localhost/api/auth/resend-confirmation", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": String(64 * 1024 + 1),
          "x-campusconnect-client-ip": `198.51.100.${clientIpSequence++}`,
        },
        body: '{"email":"student@example.test"}',
      }),
    );

    expect(response.status).toBe(413);
    expect(resendConfirmationMock).not.toHaveBeenCalled();
    expect(sendConfirmationEmailMock).not.toHaveBeenCalled();
  });
});
