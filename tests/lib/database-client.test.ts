import {
  getDatabaseConfig,
  validateDatabaseConfig,
} from "@/lib/database/client";

describe("getDatabaseConfig TLS", () => {
  it("uses explicit app credentials outside production when provided", () => {
    const config = getDatabaseConfig({
      NODE_ENV: "test",
      DB_USER: "local-owner",
      DB_PASSWORD: "local-owner-password",
      DB_APP_USER: "campusconnect_app_login",
      DB_APP_PASSWORD: "synthetic-app-password",
    });

    expect(config).toMatchObject({
      user: "campusconnect_app_login",
      password: "synthetic-app-password",
    });
  });

  it("uses a credential-free pooled Neon endpoint with the restricted app login", () => {
    const config = getDatabaseConfig({
      DATABASE_URL:
        "postgresql://ep-example-pooler.ap-southeast-1.aws.neon.tech/campusconnect?sslmode=require",
      DB_APP_USER: "campusconnect_app_login",
      DB_APP_PASSWORD: "synthetic-app-password",
    });

    expect(config).toMatchObject({
      host: "ep-example-pooler.ap-southeast-1.aws.neon.tech",
      port: 5432,
      database: "campusconnect",
      user: "campusconnect_app_login",
      password: "synthetic-app-password",
      ssl: { rejectUnauthorized: true },
    });
  });

  it("rejects pooled URLs containing credentials or a direct endpoint", () => {
    expect(() =>
      getDatabaseConfig({
        DATABASE_URL:
          "postgresql://owner:owner-secret@ep-example-pooler.ap-southeast-1.aws.neon.tech/campusconnect",
        DB_APP_USER: "campusconnect_app_login",
        DB_APP_PASSWORD: "synthetic-app-password",
      }),
    ).toThrow(/credential-free Neon pooled endpoint/);

    expect(() =>
      getDatabaseConfig({
        DATABASE_URL:
          "postgresql://ep-example.ap-southeast-1.aws.neon.tech/campusconnect",
        DB_APP_USER: "campusconnect_app_login",
        DB_APP_PASSWORD: "synthetic-app-password",
      }),
    ).toThrow(/credential-free Neon pooled endpoint/);
  });

  it("verifies TLS certificates and accepts a configured CA", () => {
    const config = getDatabaseConfig({
      DB_SSL: "true",
      DB_SSL_CA: "test CA certificate",
    });

    expect(config.ssl).toEqual({
      rejectUnauthorized: true,
      ca: "test CA certificate",
    });
  });

  it("keeps TLS disabled only when explicitly not enabled", () => {
    expect(getDatabaseConfig({ DB_SSL: "false" }).ssl).toBeUndefined();
  });

  it("rejects IP-literal database hosts when TLS hostname validation is enabled", () => {
    expect(() =>
      getDatabaseConfig({ DB_HOST: "127.0.0.1", DB_SSL: "true" }),
    ).toThrow(
      "DB_HOST must be a DNS hostname when DB_SSL=true so the server certificate name can be verified",
    );
  });

  it("requires a separate runtime login in production", () => {
    const config = getDatabaseConfig({
      DB_USER: "database-owner",
      DB_PASSWORD: "owner-only-test-password",
    });
    expect(() =>
      validateDatabaseConfig(config, {
        NODE_ENV: "production",
        DB_USER: "database-owner",
        DB_PASSWORD: "owner-only-test-password",
      }),
    ).toThrow(
      "DB_APP_USER and DB_APP_PASSWORD are required for production database access",
    );
  });

  it("rejects incomplete application-role credentials", () => {
    const config = getDatabaseConfig({
      DB_USER: "local-owner",
      DB_PASSWORD: "local-owner-password",
      DB_APP_USER: "campusconnect_app_login",
    });

    expect(() =>
      validateDatabaseConfig(config, {
        NODE_ENV: "test",
        DB_USER: "local-owner",
        DB_PASSWORD: "local-owner-password",
        DB_APP_USER: "campusconnect_app_login",
      }),
    ).toThrow("DB_APP_USER and DB_APP_PASSWORD must be configured together");
  });

  it("requires the restricted app credentials for a pooled connection", () => {
    const config = getDatabaseConfig({
      DATABASE_URL:
        "postgresql://ep-example-pooler.ap-southeast-1.aws.neon.tech/campusconnect",
    });

    expect(() =>
      validateDatabaseConfig(config, {
        NODE_ENV: "production",
        DATABASE_URL:
          "postgresql://ep-example-pooler.ap-southeast-1.aws.neon.tech/campusconnect",
      }),
    ).toThrow("DB_APP_USER and DB_APP_PASSWORD are required for pooled database access");
  });
});
