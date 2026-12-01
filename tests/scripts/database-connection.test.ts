const {
  getDirectDatabaseConfig,
  getDirectDatabaseUrl,
  validateDiagnosticDatabaseUrl,
} = require("../../scripts/database-connection");

describe("hosted direct database connection settings", () => {
  const env = {
    DATABASE_DIRECT_URL:
      "postgresql://ep-example.ap-southeast-1.aws.neon.tech/campusconnect?sslmode=verify-full",
    DB_OWNER: "campusconnect_owner",
    DB_OWNER_PASSWORD: "synthetic-owner-password",
  };

  it("uses explicit role credentials and verifies the direct endpoint certificate", () => {
    expect(
      getDirectDatabaseConfig(env, "DB_OWNER", "DB_OWNER_PASSWORD"),
    ).toEqual({
      host: "ep-example.ap-southeast-1.aws.neon.tech",
      port: 5432,
      database: "campusconnect",
      user: "campusconnect_owner",
      password: "synthetic-owner-password",
      ssl: { rejectUnauthorized: true },
    });
  });

  it("rejects embedded credentials, pooler endpoints, and unverified TLS modes", () => {
    expect(() =>
      getDirectDatabaseUrl({
        DATABASE_DIRECT_URL:
          "postgresql://owner:secret@ep-example.ap-southeast-1.aws.neon.tech/campusconnect?sslmode=verify-full",
      }),
    ).toThrow(
      expect.objectContaining({
        code: "DIRECT_DATABASE_URL_EMBEDDED_CREDENTIALS",
      }),
    );

    expect(() =>
      getDirectDatabaseUrl({
        DATABASE_DIRECT_URL:
          "postgresql://ep-example-pooler.ap-southeast-1.aws.neon.tech/campusconnect?sslmode=verify-full",
      }),
    ).toThrow(
      expect.objectContaining({
        code: "DIRECT_DATABASE_URL_POOLED_ENDPOINT",
      }),
    );

    expect(() =>
      getDirectDatabaseUrl({
        DATABASE_DIRECT_URL:
          "postgresql://ep-example.ap-southeast-1.aws.neon.tech/campusconnect?sslmode=require",
      }),
    ).toThrow(/sslmode=verify-full/);
  });

  it("preserves required channel binding for direct database connections", () => {
    const config = getDirectDatabaseConfig(
      {
        ...env,
        DATABASE_DIRECT_URL:
          "postgresql://ep-example.ap-southeast-1.aws.neon.tech/campusconnect?sslmode=verify-full&channel_binding=require",
      },
      "DB_OWNER",
      "DB_OWNER_PASSWORD",
    );

    expect(config).toMatchObject({
      channelBinding: "require",
      enableChannelBinding: true,
    });
  });

  it("rejects unsupported channel-binding settings", () => {
    expect(() =>
      getDirectDatabaseUrl({
        DATABASE_DIRECT_URL:
          "postgresql://ep-example.ap-southeast-1.aws.neon.tech/campusconnect?sslmode=verify-full&channel_binding=require%3Dinvalid",
      }),
    ).toThrow(/channel_binding must be disable, prefer, or require/);
  });

  it.each([
    ["missing", undefined, "DIRECT_DATABASE_URL_MISSING"],
    ["malformed", "not-a-url", "DIRECT_DATABASE_URL_MALFORMED"],
    [
      "pooled",
      "postgresql://ep-example-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=verify-full",
      "DIRECT_DATABASE_URL_POOLED_ENDPOINT",
    ],
    [
      "embedded credentials",
      `postgresql://${"synthetic-user"}:${"synthetic-password"}@ep-example.ap-southeast-1.aws.neon.tech/neondb?sslmode=verify-full`,
      "DIRECT_DATABASE_URL_EMBEDDED_CREDENTIALS",
    ],
    [
      "wrong database",
      "postgresql://ep-example.ap-southeast-1.aws.neon.tech/otherdb?sslmode=verify-full",
      "DIRECT_DATABASE_URL_DATABASE_MISMATCH",
    ],
    [
      "wrong SSL mode",
      "postgresql://ep-example.ap-southeast-1.aws.neon.tech/neondb?sslmode=require",
      "DIRECT_DATABASE_URL_SSL_MODE_INVALID",
    ],
    [
      "invalid channel binding",
      "postgresql://ep-example.ap-southeast-1.aws.neon.tech/neondb?sslmode=verify-full&channel_binding=require=",
      "DIRECT_DATABASE_URL_CHANNEL_BINDING_INVALID",
    ],
  ])("returns a safe failure code for %s", (_case, url, code) => {
    const testEnv: NodeJS.ProcessEnv = {
      ...process.env,
      ...env,
      DB_NAME: "neondb",
    };
    if (url === undefined) {
      delete testEnv.DATABASE_DIRECT_URL;
    } else {
      testEnv.DATABASE_DIRECT_URL = url;
    }
    try {
      validateDiagnosticDatabaseUrl(testEnv);
      throw new Error("Expected URL validation to fail");
    } catch (error) {
      const urlError = error as Error & { code: string };
      expect(urlError.code).toBe(code);
      if (url) {
        expect(urlError.message).not.toContain(url);
      }
    }
  });

  it("preserves channel_binding=require for the diagnostic URL", () => {
    const url =
      "postgresql://ep-example.ap-southeast-1.aws.neon.tech/neondb?sslmode=verify-full&channel_binding=require";
    expect(
      validateDiagnosticDatabaseUrl({
        ...env,
        DATABASE_DIRECT_URL: url,
        DB_NAME: "neondb",
      }),
    ).toBe(url);
  });
});
