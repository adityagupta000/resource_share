/** @jest-environment node */

import { NextRequest } from "next/server";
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

jest.mock("@/lib/security/rate-limit", () => ({
  RATE_LIMITS: { EMAIL_VERIFICATION: {} },
  withRateLimit: (_config: unknown, handler: unknown) => handler,
}));

const resendConfirmationMock = jest.mocked(resendConfirmation);
const sendConfirmationEmailMock = jest.mocked(sendConfirmationEmail);

function resendRequest(email = "student@example.test") {
  return new NextRequest("http://localhost/api/auth/resend-confirmation", {
    method: "POST",
    headers: { "content-type": "application/json" },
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
        email_confirmed_at: null,
        created_at: new Date(),
        updated_at: new Date(),
        last_sign_in_at: null,
        raw_user_meta_data: { name: "Test Student" },
      },
      confirmation_token: "new-confirmation-token",
    });
    sendConfirmationEmailMock.mockResolvedValueOnce();

    const response = await POST(resendRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true });
    expect(sendConfirmationEmailMock).toHaveBeenCalledWith(
      "student@example.test",
      "Test Student",
      "new-confirmation-token",
    );
  });
});
