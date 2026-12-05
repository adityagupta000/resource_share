jest.mock("@/lib/database/client", () => ({
  query: jest.fn(),
  transaction: jest.fn(),
}));

jest.mock("@/lib/api-utils", () => ({
  withAuth: (
    handler: (userId: string, request: unknown) => Promise<Response>,
    request: never,
  ) => handler("user-a", request),
  internalServerErrorResponse: jest.fn(),
}));

jest.mock("@/lib/csrf.server", () => ({
  withCSRFProtection: (handler: unknown) => handler,
}));

jest.mock("next/cache", () => ({
  revalidateTag: jest.fn(),
}));

jest.mock("@/lib/cache", () => ({
  CACHE_TAGS: { RESOURCES: "resources", LOST_ITEMS: "lost-items" },
}));

jest.mock("@/lib/authorization", () => ({
  AuthorizationError: class extends Error {},
  validateUUID: jest.fn(),
  verifyResourceOwnershipOrAdmin: jest.fn(),
}));

import { NextRequest } from "next/server";
import * as database from "@/lib/database/client";
import { GET as getResource } from "@/app/api/resources/[id]/route";
import { GET as getLostItem } from "@/app/api/lost-items/[id]/route";

const mockQuery = jest.mocked(database.query);
const recordId = "09e97ca2-6fbd-4faa-b5d7-151aed779876";

describe("private item read data minimization", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockImplementation(async (sql: string) => ({
      command: "SELECT",
      rowCount: 1,
      oid: 0,
      fields: [],
      rows: [
        sql.includes("resources r")
          ? {
              id: recordId,
              title: "Test resource",
              verified: true,
              profile_name: "Uploader",
              profile_picture: null,
            }
          : {
              id: recordId,
              title: "Test item",
              name: "Owner",
              profile_picture: null,
              reputation_score: 1,
            },
      ],
    }));
  });

  it("does not select or serialize uploader email", async () => {
    const response = await getResource(
      new NextRequest(`http://localhost/api/resources/${recordId}`),
      { params: Promise.resolve({ id: recordId }) },
    );

    const sql = mockQuery.mock.calls[0][0] as string;
    const body = await response.json();
    const selectedColumns = sql.slice(0, sql.indexOf("FROM resources"));

    expect(sql).not.toContain("p.email");
    expect(selectedColumns).not.toContain("uploaded_by");
    expect(selectedColumns).not.toContain("r.*");
    expect(body).not.toHaveProperty("uploaded_by");
    expect(body.verified).toBe(true);
    expect(body).not.toHaveProperty("profile_email");
  });

  it("does not select or serialize lost-item owner email", async () => {
    const response = await getLostItem(
      new NextRequest(`http://localhost/api/lost-items/${recordId}`),
      { params: Promise.resolve({ id: recordId }) },
    );

    const sql = mockQuery.mock.calls[0][0] as string;
    const body = await response.json();
    const selectedColumns = sql.slice(0, sql.indexOf("FROM lost_items"));

    expect(sql).not.toContain("p.email");
    expect(selectedColumns).not.toContain("user_id");
    expect(selectedColumns).not.toContain("li.*");
    expect(body).not.toHaveProperty("user_id");
    expect(body).not.toHaveProperty("email");
    expect(body.reputation_score).toBe(1);
  });
});
