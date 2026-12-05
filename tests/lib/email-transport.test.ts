/** @jest-environment node */

const mockCreateTransport = jest.fn();
const mockSendMail = jest.fn();

jest.mock("nodemailer", () => ({
  __esModule: true,
  default: {
    createTransport: mockCreateTransport,
  },
}));

const environmentKeys = [
  "APP_URL",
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

describe("SMTP transport security", () => {
  beforeEach(() => {
    jest.resetModules();
    mockCreateTransport.mockReset();
    mockSendMail.mockReset().mockResolvedValue({ messageId: "synthetic-id" });
    process.env.APP_URL = "https://campusconnect.example.test";
    process.env.SMTP_HOST = "smtp-relay.brevo.com";
    process.env.SMTP_PORT = "2525";
    process.env.SMTP_REQUIRE_TLS = "true";
    process.env.SMTP_USER = "synthetic-smtp-login";
    process.env.SMTP_PASS = "synthetic-smtp-key";
    process.env.SMTP_FROM = "CampusConnect <sender@example.test>";
    mockCreateTransport.mockReturnValue({ sendMail: mockSendMail });
  });

  afterAll(() => {
    for (const key of environmentKeys) {
      const value = originalEnvironment[key];
      if (value === undefined) {
        Reflect.deleteProperty(process.env, key);
      } else {
        Reflect.set(process.env, key, value);
      }
    }
  });

  it("requires STARTTLS and verifies the SMTP certificate for Brevo", async () => {
    const { sendEmail } = require("@/lib/email/service") as typeof import("@/lib/email/service");

    await sendEmail("student@example.test", "Test", "Synthetic message");

    expect(mockCreateTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "smtp-relay.brevo.com",
        port: 2525,
        secure: false,
        requireTLS: true,
        tls: { rejectUnauthorized: true },
        auth: {
          user: "synthetic-smtp-login",
          pass: "synthetic-smtp-key",
        },
      }),
    );
    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "CampusConnect <sender@example.test>",
        to: "student@example.test",
      }),
    );
  });

  it("does not log recipients or provider message IDs on success", async () => {
    const recipient = "synthetic-recipient-marker@example.test";
    const logSpies = [
      jest.spyOn(console, "info").mockImplementation(() => {}),
      jest.spyOn(console, "warn").mockImplementation(() => {}),
      jest.spyOn(console, "error").mockImplementation(() => {}),
    ];
    const { sendEmail } = require("@/lib/email/service") as typeof import("@/lib/email/service");

    try {
      await sendEmail(recipient, "Synthetic subject", "Synthetic body");

      const output = JSON.stringify(logSpies.map((spy) => spy.mock.calls));
      expect(output).toContain("email.send.succeeded");
      expect(output).not.toContain(recipient);
      expect(output).not.toContain("synthetic-id");
    } finally {
      logSpies.forEach((spy) => spy.mockRestore());
    }
  });

  it("redacts message contents, SMTP configuration, and provider details on failure", async () => {
    const marker = "synthetic-sensitive-mail-marker";
    process.env.SMTP_HOST = `${marker}.example.test`;
    process.env.SMTP_USER = `${marker}@example.test`;
    process.env.SMTP_PASS = `${marker}-smtp-password`;
    mockSendMail.mockRejectedValueOnce(
      Object.assign(
        new Error(
          `Provider rejected recipient; reset token ${marker}; signed URL https://objects.example.test/?signature=${marker}`,
        ),
        {
          code: "EAUTH",
          response: `550 recipient ${marker}`,
        },
      ),
    );
    const logSpies = [
      jest.spyOn(console, "info").mockImplementation(() => {}),
      jest.spyOn(console, "warn").mockImplementation(() => {}),
      jest.spyOn(console, "error").mockImplementation(() => {}),
    ];
    const { sendEmail } = require("@/lib/email/service") as typeof import("@/lib/email/service");

    try {
      await expect(
        sendEmail(
          `${marker}@example.test`,
          "Synthetic subject",
          `Body with private marker ${marker}`,
        ),
      ).rejects.toThrow("Failed to send email");

      const output = JSON.stringify(logSpies.map((spy) => spy.mock.calls));
      expect(output).toContain("email.send.failed");
      expect(output).toContain("EAUTH");
      expect(output).toContain("requestId");
      expect(output).not.toContain(marker);
      expect(output).not.toContain("Provider rejected recipient");
      expect(output).not.toContain("550 recipient");
      expect(output).not.toContain("signature=");
    } finally {
      logSpies.forEach((spy) => spy.mockRestore());
    }
  });

  it("escapes user-controlled welcome names in HTML but preserves readable text", async () => {
    const { sendWelcomeEmail } = require("@/lib/email/service") as typeof import("@/lib/email/service");
    const name = "O'Neil <Campus> & Friends";

    await sendWelcomeEmail("student@example.test", name);

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringContaining(`Hi ${name},`),
        html: expect.stringContaining(
          "Hi O&#39;Neil &lt;Campus&gt; &amp; Friends,",
        ),
      }),
    );
  });
});
