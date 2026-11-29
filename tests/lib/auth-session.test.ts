/** @jest-environment node */

jest.mock("@/lib/database/client", () => ({
  query: jest.fn(),
  transaction: jest.fn(),
}));

import { createUserSession } from "@/lib/auth/self-hosted";
import { query } from "@/lib/database/client";

const queryMock = jest.mocked(query);
const TEST_JWT_SECRET =
  "9f3c1a7d5e8b2c4f6a0d3e7b1c9f5a2d8e4b6c0f3a7d1e5b9c2f4a8d6e0b3c7f";

describe("createUserSession IP metadata", () => {
  let originalJwtSecret: string | undefined;

  beforeEach(() => {
    originalJwtSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    queryMock.mockReset();
    queryMock.mockResolvedValue({ rows: [{}] } as never);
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

    const parameters = queryMock.mock.calls[0]?.[1];
    expect(parameters?.[3]).toBe(expectedIp);
  });
});
