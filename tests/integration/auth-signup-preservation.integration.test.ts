/** @jest-environment node */

import { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { closePool, query } from "@/lib/database/client";

type CapturedMail = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

const mockCreateTransport = jest.fn();
const mockSendMail = jest.fn(
  async (_message: CapturedMail) => ({ messageId: "synthetic-mail-id" }),
);

jest.mock("nodemailer", () => ({
  __esModule: true,
  default: {
    createTransport: mockCreateTransport,
  },
}));

const enabled = process.env.PHASE01_INTEGRATION_DB === "true";
const describeIfEnabled = enabled ? describe : describe.skip;

const environmentKeys = [
  "APP_URL",
  "EMAIL_CONFIRMATION_REQUIRED",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_REQUIRE_TLS",
  "SMTP_USER",
  "SMTP_PASS",
  "SMTP_FROM",
] as const;
const originalEnvironment = Object.fromEntries(
  environmentKeys.map((key) => [key, process.env[key]]),
);

describeIfEnabled("PostgreSQL signup data preservation", () => {
  let signupPost: typeof import("@/app/api/auth/signup/route").POST;
  const fixtureEmails: string[] = [];

  beforeAll(async () => {
    const databaseHost = process.env.DB_HOST?.toLowerCase();
    const databaseName = process.env.DB_NAME?.toLowerCase();
    if (
      !["127.0.0.1", "localhost", "::1"].includes(databaseHost || "") ||
      !databaseName ||
      !/(test|demo|ci|disposable)/.test(databaseName) ||
      !process.env.DB_USER ||
      !process.env.DB_PASSWORD
    ) {
      throw new Error(
        "Use an explicitly configured disposable local PostgreSQL database for this integration test.",
      );
    }

    process.env.APP_URL = "http://localhost:3000";
    process.env.EMAIL_CONFIRMATION_REQUIRED = "true";
    process.env.SMTP_HOST = "localhost";
    process.env.SMTP_PORT = "1025";
    process.env.SMTP_REQUIRE_TLS = "false";
    process.env.SMTP_FROM = "CampusConnect <no-reply@example.test>";
    Reflect.deleteProperty(process.env, "SMTP_USER");
    Reflect.deleteProperty(process.env, "SMTP_PASS");
    mockCreateTransport.mockReturnValue({ sendMail: mockSendMail });

    const route = await import("@/app/api/auth/signup/route");
    signupPost = route.POST;
  });

  afterEach(async () => {
    for (const email of fixtureEmails.splice(0)) {
      await query("DELETE FROM auth.users WHERE email = $1", [email]);
    }
  });

  afterAll(async () => {
    await closePool();
    for (const key of environmentKeys) {
      const value = originalEnvironment[key];
      if (value === undefined) {
        Reflect.deleteProperty(process.env, key);
      } else {
        Reflect.set(process.env, key, value);
      }
    }
  });

  it("preserves validated signup data through the profile trigger and sends to each intended mailbox", async () => {
    const suffix = randomUUID().replace(/-/g, "");
    const firstEmail = `Campus'${suffix}@Example.Test`;
    const secondEmail = `Campus${suffix}@Example.Test`;
    const normalizedFirstEmail = firstEmail.toLowerCase();
    const normalizedSecondEmail = secondEmail.toLowerCase();
    fixtureEmails.push(normalizedFirstEmail, normalizedSecondEmail);

    const firstName = "O'Neil <Campus> & Friends";
    const firstRollNumber = `CSE/${suffix.slice(0, 8)}/01`;
    const firstResponse = await signupPost(
      new NextRequest("http://localhost/api/auth/signup", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-campusconnect-client-ip": "198.51.100.10",
        },
        body: JSON.stringify({
          email: ` ${firstEmail} `,
          password: "Strong-Pass-123!",
          name: firstName,
          roll_number: firstRollNumber,
          branch: "AI/ML",
          semester: 3,
        }),
      }),
    );
    expect(firstResponse.status).toBe(201);
    const firstResult = await firstResponse.json();
    expect(firstResult).toEqual({
      success: true,
      message:
        "Account created! Please check your email to confirm your account before signing in.",
      user: {
        id: firstResult.user.id,
        email: normalizedFirstEmail,
      },
      requires_confirmation: true,
    });

    const secondResponse = await signupPost(
      new NextRequest("http://localhost/api/auth/signup", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-campusconnect-client-ip": "198.51.100.11",
        },
        body: JSON.stringify({
          email: secondEmail,
          password: "Strong-Pass-123!",
          name: "Second Student",
          roll_number: `CSE/${suffix.slice(0, 8)}/02`,
          branch: "CSE",
          semester: 4,
        }),
      }),
    );
    expect(secondResponse.status).toBe(201);
    const secondResult = await secondResponse.json();
    expect(secondResult).toEqual({
      success: true,
      message:
        "Account created! Please check your email to confirm your account before signing in.",
      user: {
        id: secondResult.user.id,
        email: normalizedSecondEmail,
      },
      requires_confirmation: true,
    });

    const stored = await query<{
      auth_email: string;
      metadata_name: string;
      metadata_roll_number: string;
      metadata_branch: string;
      profile_email: string;
      profile_name: string;
      profile_roll_number: string;
      profile_branch: string;
    }>(
      `SELECT u.email AS auth_email,
              u.raw_user_meta_data ->> 'name' AS metadata_name,
              u.raw_user_meta_data ->> 'roll_number' AS metadata_roll_number,
              u.raw_user_meta_data ->> 'branch' AS metadata_branch,
              p.email AS profile_email,
              p.name AS profile_name,
              p.roll_number AS profile_roll_number,
              p.branch AS profile_branch
       FROM auth.users u
       JOIN public.profiles p ON p.id = u.id
       WHERE u.id = $1`,
      [firstResult.user.id],
    );

    expect(stored.rows[0]).toEqual({
      auth_email: normalizedFirstEmail,
      metadata_name: firstName,
      metadata_roll_number: firstRollNumber,
      metadata_branch: "AI/ML",
      profile_email: normalizedFirstEmail,
      profile_name: firstName,
      profile_roll_number: firstRollNumber,
      profile_branch: "AI/ML",
    });

    const secondAccount = await query<{ email: string }>(
      "SELECT email FROM auth.users WHERE id = $1",
      [secondResult.user.id],
    );
    expect(secondAccount.rows[0].email).toBe(normalizedSecondEmail);
    expect(secondAccount.rows[0].email).not.toBe(stored.rows[0].auth_email);

    expect(mockSendMail).toHaveBeenCalledTimes(2);
    expect(mockSendMail).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        to: normalizedFirstEmail,
        text: expect.stringContaining(
          "http://localhost:3000/api/auth/confirm?token=",
        ),
      }),
    );
    expect(mockSendMail).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ to: normalizedSecondEmail }),
    );
  });
});
