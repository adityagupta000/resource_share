const {
  getDirectDatabaseConfig,
  getDirectDatabaseUrl,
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
    ).toThrow(/credential-free direct PostgreSQL endpoint/);

    expect(() =>
      getDirectDatabaseUrl({
        DATABASE_DIRECT_URL:
          "postgresql://ep-example-pooler.ap-southeast-1.aws.neon.tech/campusconnect?sslmode=verify-full",
      }),
    ).toThrow(/credential-free direct PostgreSQL endpoint/);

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
});
