/** @jest-environment node */

jest.mock("@/lib/database/client", () => ({
  query: jest.fn(),
  transaction: jest.fn(),
}));

import { createUserSession } from "@/lib/auth/self-hosted";
import { transaction } from "@/lib/database/client";

const transactionMock = jest.mocked(transaction);
const clientQueryMock = jest.fn();
const TEST_JWT_SECRET =
  "9f3c1a7d5e8b2c4f6a0d3e7b1c9f5a2d8e4b6c0f3a7d1e5b9c2f4a8d6e0b3c7f";

describe("createUserSession IP metadata", () => {
  let originalJwtSecret: string | undefined;

  beforeEach(() => {
    originalJwtSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    transactionMock.mockReset();
    clientQueryMock.mockReset();
    clientQueryMock
      .mockResolvedValueOnce({ rows: [{ id: "user-id" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    transactionMock.mockImplementation(async (callback) =>
      callback({ query: clientQueryMock } as never),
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

    const parameters = clientQueryMock.mock.calls[2]?.[1];
    expect(parameters?.[3]).toBe(expectedIp);
  });

  it("does not create a session while the account is suspended", async () => {
    clientQueryMock.mockReset();
    clientQueryMock
      .mockResolvedValueOnce({ rows: [{ id: "user-id" }] })
      .mockResolvedValueOnce({ rows: [{ suspended_at: new Date() }] });

    await expect(
      createUserSession("user-id", "student@example.test"),
    ).rejects.toThrow("Account access is suspended");
    expect(clientQueryMock).toHaveBeenCalledTimes(2);
  });
});
