/** @jest-environment node */

const mockClientQuery = jest.fn();
const mockTransaction = jest.fn();

jest.mock("@/lib/database/client", () => ({
  query: jest.fn(),
  transaction: (...args: unknown[]) => mockTransaction(...args),
}));

import {
  AccountSuspendedError,
  createUserSession,
} from "@/lib/auth/self-hosted";

const jwtSecret =
  "unit-test-account-suspension-secret-value-long-enough-for-hs256";

describe("suspension-aware session creation", () => {
  let originalJwtSecret: string | undefined;

  beforeEach(() => {
    originalJwtSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = jwtSecret;
    mockClientQuery.mockReset();
    mockTransaction.mockReset();
    mockTransaction.mockImplementation(async (callback) =>
      callback({ query: mockClientQuery }),
    );
  });

  afterEach(() => {
    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  });

  it("locks the user and checks suspension before inserting a session", async () => {
    mockClientQuery
      .mockResolvedValueOnce({ rows: [{ id: "user-id" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: "session-id" }] });

    await expect(
      createUserSession("user-id", "student@example.test"),
    ).resolves.toMatchObject({
      session: { id: "session-id" },
    });

    expect(mockClientQuery.mock.calls.map(([sql]) => sql)).toEqual([
      "SELECT id FROM auth.users WHERE id = $1 FOR UPDATE",
      expect.stringMatching(
        /SELECT suspended_at\s+FROM auth\.account_access\s+WHERE user_id = \$1/,
      ),
      expect.stringContaining("INSERT INTO auth.sessions"),
    ]);
  });

  it("does not create a session for a suspended account", async () => {
    mockClientQuery
      .mockResolvedValueOnce({ rows: [{ id: "user-id" }] })
      .mockResolvedValueOnce({ rows: [{ suspended_at: new Date() }] });

    await expect(
      createUserSession("user-id", "student@example.test"),
    ).rejects.toBeInstanceOf(AccountSuspendedError);
    expect(mockClientQuery).toHaveBeenCalledTimes(2);
  });
});
