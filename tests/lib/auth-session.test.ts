/** @jest-environment node */

jest.mock("@/lib/database/client", () => ({
  query: jest.fn(),
  transaction: jest.fn(),
}));

import { createUserSession } from "@/lib/auth/self-hosted";
import { transaction } from "@/lib/database/client";
import type { PoolClient } from "pg";

const transactionMock = jest.mocked(transaction);
const clientQueryMock = jest.fn();
const mockedClient = { query: clientQueryMock } as unknown as PoolClient;
const TEST_JWT_SECRET =
  "9f3c1a7d5e8b2c4f6a0d3e7b1c9f5a2d8e4b6c0f3a7d1e5b9c2f4a8d6e0b3c7f";

describe("createUserSession IP metadata", () => {
  let originalJwtSecret: string | undefined;

  beforeEach(() => {
    originalJwtSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    clientQueryMock
      .mockReset()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{}] });
    transactionMock.mockReset();
    transactionMock.mockImplementation(async (callback) =>
      callback(mockedClient),
    );
  });

  afterEach(() => {
    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  });

  it.each([
    ["203.0.113.9, 10.0.0.4", "203.0.113.9"],
    ["not-an-ip, 10.0.0.4", null],
    [undefined, null],
  ])("stores a safe IP value for %s", async (forwardedFor, expectedIp) => {
    await createUserSession(
      "user-id",
      "student@example.test",
      forwardedFor,
    );

    expect(clientQueryMock.mock.calls.map(([sql]) => sql)).toEqual([
      "SELECT id FROM auth.users WHERE id = $1 FOR UPDATE",
      "SELECT suspended_at FROM auth.account_access WHERE user_id = $1",
      expect.stringContaining("INSERT INTO auth.sessions"),
    ]);

    const insertCall = clientQueryMock.mock.calls.find(
      ([sql]) =>
        typeof sql === "string" && sql.includes("INSERT INTO auth.sessions"),
    );
    const parameters = insertCall?.[1];
    expect(parameters?.[3]).toBe(expectedIp);
  });
});
