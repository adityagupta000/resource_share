import { getCanonicalAppUrl, validateConfirmationEmailConfiguration } from "@/lib/email/service";

const environmentKeys = [
  "APP_URL",
  "NODE_ENV",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_REQUIRE_TLS",
  "SMTP_USER",
  "SMTP_PASS",
] as const;

const originalEnvironment = Object.fromEntries(
  environmentKeys.map((key) => [key, process.env[key]]),
);

describe("confirmation email configuration", () => {
  function setEnvironment(key: string, value: string) {
    Reflect.set(process.env, key, value);
  }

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

  it("allows unauthenticated local Mailpit with the local HTTP origin", () => {
    setEnvironment("NODE_ENV", "production");
    setEnvironment("APP_URL", "http://localhost:3000/");
    setEnvironment("SMTP_HOST", "mailpit");
    setEnvironment("SMTP_PORT", "1025");
    setEnvironment("SMTP_REQUIRE_TLS", "false");
    Reflect.deleteProperty(process.env, "SMTP_USER");
    Reflect.deleteProperty(process.env, "SMTP_PASS");

    expect(getCanonicalAppUrl()).toBe("http://localhost:3000");
    expect(validateConfirmationEmailConfiguration()).toBeUndefined();
  });

  it("requires HTTPS and SMTP credentials for hosted confirmation", () => {
    setEnvironment("NODE_ENV", "production");
    setEnvironment("APP_URL", "http://demo.example.test");
    setEnvironment("SMTP_HOST", "smtp.example.test");
    setEnvironment("SMTP_PORT", "2525");
    setEnvironment("SMTP_REQUIRE_TLS", "true");
    setEnvironment("SMTP_USER", "demo");
    setEnvironment("SMTP_PASS", "synthetic-password");

    expect(() => validateConfirmationEmailConfiguration()).toThrow(
      "APP_URL must use HTTPS in production",
    );

    setEnvironment("APP_URL", "https://demo.example.test");
    expect(validateConfirmationEmailConfiguration()).toBeUndefined();
  });

  it("uses STARTTLS by default for external SMTP on non-465 ports", () => {
    setEnvironment("NODE_ENV", "production");
    setEnvironment("APP_URL", "https://demo.example.test");
    setEnvironment("SMTP_HOST", "smtp.example.test");
    setEnvironment("SMTP_PORT", "2525");
    setEnvironment("SMTP_REQUIRE_TLS", "false");
    setEnvironment("SMTP_USER", "demo");
    setEnvironment("SMTP_PASS", "synthetic-password");

    expect(validateConfirmationEmailConfiguration()).toBeUndefined();
  });

  it("rejects non-origin APP_URL values", () => {
    setEnvironment("APP_URL", "https://demo.example.test/path");
    expect(() => getCanonicalAppUrl()).toThrow(
      "APP_URL must be a canonical HTTP(S) origin",
    );
  });
});
