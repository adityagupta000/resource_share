/** @jest-environment node */

describe("database client operational logs", () => {
  const environmentKeys = [
    "DB_HOST",
    "DB_PORT",
    "DB_NAME",
    "DB_USER",
    "DB_PASSWORD",
    "DB_SSL",
    "NODE_ENV",
  ] as const;
  const previousEnvironment = Object.fromEntries(
    environmentKeys.map((key) => [key, process.env[key]]),
  );

  afterEach(() => {
    jest.restoreAllMocks();
    jest.resetModules();
    for (const key of environmentKeys) {
      const value = previousEnvironment[key];
      if (value === undefined) {
        Reflect.deleteProperty(process.env, key);
      } else {
        Reflect.set(process.env, key, value);
      }
    }
  });

  it("logs safe operation and error category without SQL, credentials, or error detail", async () => {
    jest.resetModules();
    const marker = "synthetic-db-sensitive-marker";
    const databaseError = Object.assign(
      new Error(
        `postgresql://db-user:${marker}@db.example.test/app?token=${marker}`,
      ),
      { code: "23505" },
    );
    const poolQuery = jest.fn().mockRejectedValue(databaseError);
    const pool = {
      on: jest.fn(),
      query: poolQuery,
      end: jest.fn(),
    };
    jest.doMock("pg", () => ({
      Pool: jest.fn(() => pool),
    }));

    Reflect.set(process.env, "NODE_ENV", "test");
    process.env.DB_HOST = `db-${marker}.example.test`;
    process.env.DB_PORT = "5432";
    process.env.DB_NAME = "campusconnect";
    process.env.DB_USER = `db-account-${marker}`;
    process.env.DB_PASSWORD = `db-password-${marker}`;
    delete process.env.DB_SSL;

    const { query } = require("@/lib/database/client") as typeof import("@/lib/database/client");
    const consoleSpies = [
      jest.spyOn(console, "info").mockImplementation(() => {}),
      jest.spyOn(console, "warn").mockImplementation(() => {}),
      jest.spyOn(console, "error").mockImplementation(() => {}),
    ];

    await expect(
      query(
        `SELECT * FROM auth.users WHERE email = '${marker}' AND token = '${marker}'`,
        [`${marker}@example.test`, `token-${marker}`],
      ),
    ).rejects.toBe(databaseError);

    const output = consoleSpies
      .flatMap((spy) => spy.mock.calls.flat())
      .join("\n");
    expect(output).toContain("database.pool.created");
    expect(output).toContain("database.query.failed");
    expect(output).toContain('"operation":"SELECT"');
    expect(output).toContain('"errorCategory":"23505"');
    expect(output).not.toContain(marker);
    expect(output).not.toContain("SELECT *");
    expect(output).not.toContain("postgresql://");
  });
});
