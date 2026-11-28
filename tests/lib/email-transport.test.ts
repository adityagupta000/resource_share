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
});
