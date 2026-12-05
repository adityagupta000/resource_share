/** @jest-environment node */

import { NextRequest } from "next/server";

const mockQuery = jest.fn();
const mockWithAuth = jest.fn(
  async (
    handler: (userId: string, request: NextRequest) => Promise<Response>,
    request: NextRequest,
  ) => handler("00000000-0000-4000-8000-000000000001", request),
);

jest.mock("@/lib/database/client", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));
jest.mock("@/lib/api-utils", () => ({
  withAuth: (...args: unknown[]) => mockWithAuth(...(args as [
    (userId: string, request: NextRequest) => Promise<Response>,
    NextRequest,
  ])),
  withAccountRateLimit: jest.fn(async () => ({ success: true })),
}));
jest.mock("@/lib/csrf.server", () => ({
  withCSRFProtection: (handler: unknown) => handler,
}));
jest.mock("next/cache", () => ({
  revalidateTag: jest.fn(),
  revalidatePath: jest.fn(),
}));
jest.mock("@/lib/cache", () => ({
  CACHE_TAGS: { ASSIGNMENTS: "assignments", PROFILES: "profiles" },
}));

import {
  DELETE as deleteAssignment,
  PATCH as patchAssignment,
} from "@/app/api/assignments/[id]/route";
import { PATCH as patchProfile } from "@/app/api/profile/route";

const userId = "00000000-0000-4000-8000-000000000001";
const assignmentId = "00000000-0000-4000-8000-000000000002";

function request(url: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("assignment and profile validation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns 400 for malformed assignment IDs without querying", async () => {
    const response = await patchAssignment(
      request("http://localhost/api/assignments/not-a-uuid", "PATCH", {
        status: "completed",
      }),
      { params: Promise.resolve({ id: "not-a-uuid" }) },
    );

    expect(response.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it.each([
    ["empty patch", {}],
    ["invalid due date", { due_date: "not-a-date" }],
  ])("returns 400 for an %s", async (_label, body) => {
    const response = await patchAssignment(
      request(`http://localhost/api/assignments/${assignmentId}`, "PATCH", body),
      { params: Promise.resolve({ id: assignmentId }) },
    );

    expect(response.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("sets completion time on the server and scopes the update to its owner", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: assignmentId, status: "completed", completed_at: new Date() }],
    });

    const response = await patchAssignment(
      request(`http://localhost/api/assignments/${assignmentId}`, "PATCH", {
        status: "completed",
        completed_at: "2000-01-01T00:00:00.000Z",
      }),
      { params: Promise.resolve({ id: assignmentId }) },
    );

    expect(response.status).toBe(200);
    const [sql, values] = mockQuery.mock.calls[0];
    expect(sql).toContain("completed_at = CASE WHEN");
    expect(sql).toContain("AND user_id =");
    expect(sql).not.toContain("completed_at = $");
    expect(values).toEqual(["completed", assignmentId, userId]);
  });

  it("returns 400 for malformed assignment IDs on deletion", async () => {
    const response = await deleteAssignment(
      request("http://localhost/api/assignments/not-a-uuid", "DELETE"),
      { params: Promise.resolve({ id: "not-a-uuid" }) },
    );

    expect(response.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("accepts nullable profile fields and reports duplicate roll numbers as conflicts", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: userId, name: "Student", roll_number: null }],
    });

    const updated = await patchProfile(
      request("http://localhost/api/profile", "PATCH", {
        name: "Student",
        roll_number: null,
        semester: null,
        branch: null,
      }),
    );

    expect(updated.status).toBe(200);
    expect(mockQuery.mock.calls[0][1]).toEqual(["Student", null, null, null, userId]);

    mockQuery.mockRejectedValueOnce({ code: "23505" });
    const duplicate = await patchProfile(
      request("http://localhost/api/profile", "PATCH", {
        roll_number: "CS2026001",
      }),
    );
    expect(duplicate.status).toBe(409);
  });

  it.each([
    ["empty update", {}],
    ["invalid semester", { semester: 0 }],
    ["invalid branch", { branch: "AI" }],
    ["unknown field", { role: "admin" }],
  ])("rejects a profile %s before querying", async (_label, body) => {
    const response = await patchProfile(
      request("http://localhost/api/profile", "PATCH", body),
    );

    expect(response.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});
