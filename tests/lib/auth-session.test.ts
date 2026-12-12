/** @jest-environment node */

jest.mock("@/lib/database/client", () => ({
  query: jest.fn(),
  transaction: jest.fn(),
}));

import {
  createUserSession,
  digestAuthToken,
} from "@/lib/auth/self-hosted";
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
      .mockResolvedValueOnce({ rows: [{ id: "user-id" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: "session-id",
            user_id: "user-id",
            token: "synthetic-token",
            expires_at: new Date(),
            created_at: new Date(),
            ip_address: null,
            user_agent: null,
          },
        ],
      });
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
    const { token } = await createUserSession(
      "user-id",
      "student@example.test",
      forwardedFor,
    );

    expect(clientQueryMock.mock.calls.map(([sql]) => sql)).toEqual([
      "SELECT id FROM auth.users WHERE id = $1 FOR UPDATE",
      expect.stringMatching(
        /SELECT suspended_at\s+FROM auth\.account_access\s+WHERE user_id = \$1/,
      ),
      expect.stringContaining("INSERT INTO auth.sessions"),
    ]);

    const insertCall = clientQueryMock.mock.calls.find(
      ([sql]) =>
        typeof sql === "string" && sql.includes("INSERT INTO auth.sessions"),
    );
    const parameters = insertCall?.[1];
    expect(parameters?.[1]).toBe(digestAuthToken(token));
    expect(parameters?.[1]).not.toBe(token);
    expect(parameters?.[3]).toBe(expectedIp);
  });
});
