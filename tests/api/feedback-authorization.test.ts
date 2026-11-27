/** @jest-environment node */

import type { QueryResult, QueryResultRow } from "pg";
import { NextRequest } from "next/server";
import CreateFeedbackPage from "@/app/(dashboard)/feedback/create/page";
import { POST } from "@/app/api/feedback/route";
import { getUser } from "@/lib/auth/server";
import { query } from "@/lib/database/client";
import { redirect } from "next/navigation";

jest.mock("@/lib/api-utils", () => ({
  internalServerErrorResponse: jest.fn(),
  withAuth: jest.fn(
    async (
      handler: (
        userId: string,
        request: NextRequest,
      ) => Promise<Response>,
      request: NextRequest,
    ) => handler("123e4567-e89b-42d3-a456-426614174000", request),
  ),
  withRateLimit: jest.fn(async () => ({ success: true })),
  withAuthenticatedRateLimit: jest.fn(async () => ({
    success: true,
    userId: "123e4567-e89b-42d3-a456-426614174000",
  })),
}));

jest.mock("@/lib/database/client", () => ({
  query: jest.fn(),
}));

jest.mock("@/lib/auth/server", () => ({
  getUser: jest.fn(),
}));

jest.mock("@/components/feedback/feedback-form", () => ({
  FeedbackForm: () => null,
}));

jest.mock("next/navigation", () => ({
  redirect: jest.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
}));

jest.mock("next/cache", () => ({
  revalidateTag: jest.fn(),
}));
jest.mock("@/lib/csrf.server", () => ({
  withCSRFProtection: (handler: unknown) => handler,
}));

const queryMock = jest.mocked(query);
const getUserMock = jest.mocked(getUser);
const redirectMock = jest.mocked(redirect);
const authenticatedTestUser = {
  id: "123e4567-e89b-42d3-a456-426614174000",
  email: "feedback-test@example.test",
  email_confirmed_at: null,
  created_at: new Date(0),
  updated_at: new Date(0),
  last_sign_in_at: null,
  raw_user_meta_data: {},
};

function queryResult(rows: QueryResultRow[]): QueryResult<QueryResultRow> {
  return {
    command: "SELECT",
    rowCount: rows.length,
    oid: 0,
    fields: [],
    rows,
  };
}

describe("POST /api/feedback authorization", () => {
  beforeEach(() => queryMock.mockReset());

  it("denies moderators before writing or returning feedback", async () => {
    queryMock.mockResolvedValueOnce(queryResult([{ role: "moderator" }]));
    const request = new NextRequest("http://localhost/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "bug",
        subject: "Synthetic report",
        description: "Synthetic description",
      }),
    });

    const response = await POST(request);

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Forbidden" });
    expect(queryMock).toHaveBeenCalledTimes(1);
    expect(queryMock).toHaveBeenCalledWith(
      "SELECT role FROM profiles WHERE id = $1",
      ["123e4567-e89b-42d3-a456-426614174000"],
    );
  });

  describe("/feedback/create page authorization", () => {
    beforeEach(() => {
      queryMock.mockReset();
      getUserMock.mockReset();
      redirectMock.mockClear();
    });

    it("redirects moderators away before rendering the feedback form", async () => {
      getUserMock.mockResolvedValue({
        user: authenticatedTestUser,
        error: null,
      });
      queryMock.mockResolvedValueOnce(queryResult([{ role: "moderator" }]));

      await expect(CreateFeedbackPage()).rejects.toThrow("REDIRECT:/admin");
      expect(redirectMock).toHaveBeenCalledWith("/admin");
    });

    it("redirects anonymous visitors to login without querying a profile", async () => {
      getUserMock.mockResolvedValue({
        user: null,
        error: new Error("No session token"),
      });

      await expect(CreateFeedbackPage()).rejects.toThrow("REDIRECT:/auth/login");
      expect(queryMock).not.toHaveBeenCalled();
    });
  });

  it.each(["student", "admin"])(
    "allows %s feedback submission without returning admin notes",
    async (role) => {
      queryMock
        .mockResolvedValueOnce(queryResult([{ role }]))
        .mockResolvedValueOnce(
          queryResult([
            {
              id: "123e4567-e89b-42d3-a456-426614174010",
              user_id: "123e4567-e89b-42d3-a456-426614174000",
              type: "bug",
              subject: "Synthetic report",
              description: "Synthetic description",
              priority: "medium",
              status: "open",
            },
          ]),
        );
      const request = new NextRequest("http://localhost/api/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "bug",
          subject: "Synthetic report",
          description: "Synthetic description",
        }),
      });

      const response = await POST(request);
      const body = await response.json();

      expect(response.status).toBe(201);
      expect(body.data.subject).toBe("Synthetic report");
      expect(body.data).not.toHaveProperty("admin_notes");
      expect(body.data.user_id).toBe("123e4567-e89b-42d3-a456-426614174000");
      const insert = queryMock.mock.calls[1][0] as string;
      expect(insert).toContain("(type, subject, description, priority");
      expect(insert).not.toContain("admin_notes");
      expect(insert).not.toContain("RETURNING *");
      expect(queryMock.mock.calls[1][1]).toEqual([
        "bug",
        "Synthetic report",
        "Synthetic description",
        "medium",
        null,
        null,
        "123e4567-e89b-42d3-a456-426614174000",
      ]);
    },
  );
});
