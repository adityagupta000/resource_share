/** @jest-environment node */

const mockPoolQuery = jest.fn();
const mockPoolEnd = jest.fn();
const mockPoolOn = jest.fn();

jest.mock("pg", () => ({
  Pool: jest.fn().mockImplementation(() => ({
    on: mockPoolOn,
    query: mockPoolQuery,
    end: mockPoolEnd,
    connect: jest.fn(),
  })),
}));

import { closePool, executeAdminUserAction } from "@/lib/database/client";
import { Pool } from "pg";

describe("administrator action database pool", () => {
  const originalEnvironment: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const name of [
      "DB_HOST",
      "DB_PORT",
      "DB_NAME",
      "DB_USER",
      "DB_PASSWORD",
      "DB_APP_USER",
      "DB_APP_PASSWORD",
      "DB_SSL",
      "DB_SSL_CA",
      "DB_ADMIN_ACTIONS_PASSWORD",
      "DATABASE_URL",
    ]) {
      originalEnvironment[name] = process.env[name];
    }
    process.env.DB_HOST = "localhost";
    process.env.DB_PORT = "5432";
    process.env.DB_NAME = "campusconnect_test";
    process.env.DB_USER = "campusconnect";
    process.env.DB_PASSWORD = "disposable-owner-password";
    process.env.DB_APP_USER = "campusconnect_app_login";
    process.env.DB_APP_PASSWORD = "disposable-app-password";
    process.env.DB_SSL = "false";
    delete process.env.DB_SSL_CA;
    process.env.DB_ADMIN_ACTIONS_PASSWORD =
      "disposable-admin-actions-password-at-least-32-characters";
    delete process.env.DATABASE_URL;
    mockPoolQuery.mockReset().mockResolvedValue({
      rows: [
        {
          result_code: "updated",
          account_role: "moderator",
          is_suspended: false,
        },
      ],
    });
    mockPoolOn.mockReset();
    mockPoolEnd.mockReset().mockResolvedValue(undefined);
    jest.mocked(Pool).mockClear();
  });

  afterEach(async () => {
    await closePool();
    for (const [name, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it("uses a separate fixed action login and calls only the guarded function", async () => {
    await expect(
      executeAdminUserAction(
        "00000000-0000-4000-8000-000000000011",
        "00000000-0000-4000-8000-000000000012",
        {
          action: "change_role",
          role: "moderator",
          reason: "Synthetic test action",
        },
      ),
    ).resolves.toMatchObject({ result_code: "updated" });

    expect(jest.mocked(Pool)).toHaveBeenCalledWith(
      expect.objectContaining({
        user: "campusconnect_admin_actions_login",
        password: process.env.DB_ADMIN_ACTIONS_PASSWORD,
        max: 2,
      }),
    );
    expect(mockPoolQuery).toHaveBeenCalledWith(
      expect.stringContaining("FROM auth.admin_manage_user"),
      [
        "00000000-0000-4000-8000-000000000011",
        "00000000-0000-4000-8000-000000000012",
        "change_role",
        "moderator",
        "Synthetic test action",
      ],
    );
  });
});
