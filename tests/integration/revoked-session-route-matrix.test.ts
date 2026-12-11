/** @jest-environment node */

jest.mock("@/lib/database/client", () => ({
  query: jest.fn(),
  transaction: jest.fn(),
}));

import type { QueryResult } from "pg";
import { NextRequest } from "next/server";
import { digestAuthToken, generateJWT } from "@/lib/auth/self-hosted";
import { query } from "@/lib/database/client";
import { GET as getAuthSession } from "@/app/api/auth/session/route";
import { POST as createAssignment } from "@/app/api/assignments/route";
import {
  DELETE as deleteAssignment,
  GET as getAssignment,
  PATCH as updateAssignment,
} from "@/app/api/assignments/[id]/route";
import { POST as createClaim } from "@/app/api/claims/route";
import { PATCH as updateClaim } from "@/app/api/claims/[id]/route";
import { POST as createFeedback } from "@/app/api/feedback/route";
import { POST as createLostItem } from "@/app/api/lost-items/route";
import {
  DELETE as deleteLostItem,
  GET as getLostItem,
  PATCH as updateLostItem,
} from "@/app/api/lost-items/[id]/route";
import {
  GET as getLostItemMessages,
  POST as createLostItemMessage,
} from "@/app/api/lost-items/messages/route";
import { POST as revalidateProfile } from "@/app/api/profile/revalidate/route";
import { PATCH as updateProfile } from "@/app/api/profile/route";
import { POST as createResource } from "@/app/api/resources/route";
import {
  DELETE as deleteResource,
  GET as getResource,
  PATCH as updateResource,
} from "@/app/api/resources/[id]/route";
import { GET as previewResource } from "@/app/api/resources/[id]/preview/route";
import { POST as downloadResource } from "@/app/api/resources/[id]/download/route";
import {
  PATCH as updateRating,
  POST as createRating,
} from "@/app/api/resources/[id]/ratings/route";
import { DELETE as deleteUpload, POST as uploadFile } from "@/app/api/upload/route";
import { GET as getPrivateFile } from "@/app/api/files/[id]/route";

const CSRF_COOKIE = "test-csrf-token";
const FAKE_USER_ID = "00000000-0000-4000-8000-000000000001";
const EMPTY_QUERY_RESULT = {
  command: "SELECT",
  rowCount: 0,
  oid: 0,
  fields: [],
  rows: [],
} as QueryResult;

const mockQuery = jest.mocked(query);

function request(
  method: string,
  url: string,
  token: string,
  csrfProtected = false,
  body?: unknown,
): NextRequest {
  const headers: Record<string, string> = {};
  const cookieValues: Record<string, { value: string }> = {
    campusconnect_session: { value: token },
  };

  if (csrfProtected) {
    headers["x-csrf-token"] = CSRF_COOKIE;
    cookieValues.csrf_token = { value: CSRF_COOKIE };
  }

  if (body !== undefined) {
    headers["content-type"] = "application/json";
  }
  const req = new NextRequest(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  Object.defineProperty(req, "cookies", {
    value: { get: (name: string) => cookieValues[name] },
  });
  return req;
}

describe("revoked-session API route matrix", () => {
  let token: string;

  beforeAll(async () => {
    process.env.JWT_SECRET =
      "9f3c1a7d5e8b2c4f6a0d3e7b1c9f5a2d8e4b6c0f3a7d1e5b9c2f4a8d6e0b3c7f";
    token = await generateJWT(FAKE_USER_ID, "revoked@example.test");
  });

  beforeEach(() => {
    mockQuery.mockResolvedValue(EMPTY_QUERY_RESULT);
  });

  const routeChecks: Array<{
    method: string;
    path: string;
    invoke: (token: string) => Promise<Response>;
  }> = [
    {
      method: "GET",
      path: "/api/auth/session",
      invoke: (jwt) =>
        getAuthSession(request("GET", "http://localhost/api/auth/session", jwt)),
    },
    {
      method: "POST",
      path: "/api/assignments",
      invoke: (jwt) =>
        createAssignment(request("POST", "http://localhost/api/assignments", jwt, true)),
    },
    {
      method: "GET",
      path: "/api/assignments/[id]",
      invoke: (jwt) =>
        getAssignment(
          request("GET", "http://localhost/api/assignments/00000000-0000-4000-8000-000000000002", jwt),
          { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000002" }) },
        ),
    },
    {
      method: "PATCH",
      path: "/api/assignments/[id]",
      invoke: (jwt) =>
        updateAssignment(
          request("PATCH", "http://localhost/api/assignments/00000000-0000-4000-8000-000000000002", jwt, true),
          { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000002" }) },
        ),
    },
    {
      method: "DELETE",
      path: "/api/assignments/[id]",
      invoke: (jwt) =>
        deleteAssignment(
          request("DELETE", "http://localhost/api/assignments/00000000-0000-4000-8000-000000000002", jwt, true),
          { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000002" }) },
        ),
    },
    {
      method: "POST",
      path: "/api/claims",
      invoke: (jwt) =>
        createClaim(
          request("POST", "http://localhost/api/claims", jwt, true, {
            item_id: "00000000-0000-4000-8000-000000000007",
            claim_description: "Synthetic claim details for auth boundary",
          }),
        ),
    },
    {
      method: "PATCH",
      path: "/api/claims/[id]",
      invoke: (jwt) =>
        updateClaim(
          request(
            "PATCH",
            "http://localhost/api/claims/00000000-0000-4000-8000-000000000003",
            jwt,
            true,
            { action: "approve" },
          ),
          { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000003" }) },
        ),
    },
    {
      method: "POST",
      path: "/api/feedback",
      invoke: (jwt) =>
        createFeedback(request("POST", "http://localhost/api/feedback", jwt, true)),
    },
    {
      method: "POST",
      path: "/api/lost-items",
      invoke: (jwt) =>
        createLostItem(request("POST", "http://localhost/api/lost-items", jwt, true)),
    },
    {
      method: "PATCH",
      path: "/api/lost-items/[id]",
      invoke: (jwt) =>
        updateLostItem(
          request("PATCH", "http://localhost/api/lost-items/00000000-0000-4000-8000-000000000004", jwt, true),
          { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000004" }) },
        ),
    },
    {
      method: "DELETE",
      path: "/api/lost-items/[id]",
      invoke: (jwt) =>
        deleteLostItem(
          request("DELETE", "http://localhost/api/lost-items/00000000-0000-4000-8000-000000000004", jwt, true),
          { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000004" }) },
        ),
    },
    {
      method: "GET",
      path: "/api/lost-items/[id]",
      invoke: (jwt) =>
        getLostItem(
          request("GET", "http://localhost/api/lost-items/00000000-0000-4000-8000-000000000004", jwt),
          { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000004" }) },
        ),
    },
    {
      method: "GET",
      path: "/api/lost-items/messages",
      invoke: (jwt) =>
        getLostItemMessages(
          request(
            "GET",
            "http://localhost/api/lost-items/messages?itemId=00000000-0000-4000-8000-000000000007",
            jwt,
          ),
        ),
    },
    {
      method: "POST",
      path: "/api/lost-items/messages",
      invoke: (jwt) =>
        createLostItemMessage(
          request("POST", "http://localhost/api/lost-items/messages", jwt, true, {
            itemId: "00000000-0000-4000-8000-000000000007",
            receiverId: "00000000-0000-4000-8000-000000000008",
            messageText: "Synthetic message for auth boundary",
          }),
        ),
    },
    {
      method: "POST",
      path: "/api/profile/revalidate",
      invoke: (jwt) =>
        revalidateProfile(request("POST", "http://localhost/api/profile/revalidate", jwt, true)),
    },
    {
      method: "PATCH",
      path: "/api/profile",
      invoke: (jwt) =>
        updateProfile(request("PATCH", "http://localhost/api/profile", jwt, true)),
    },
    {
      method: "POST",
      path: "/api/resources",
      invoke: (jwt) =>
        createResource(request("POST", "http://localhost/api/resources", jwt, true)),
    },
    {
      method: "PATCH",
      path: "/api/resources/[id]",
      invoke: (jwt) =>
        updateResource(
          request("PATCH", "http://localhost/api/resources/00000000-0000-4000-8000-000000000005", jwt, true),
          { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000005" }) },
        ),
    },
    {
      method: "DELETE",
      path: "/api/resources/[id]",
      invoke: (jwt) =>
        deleteResource(
          request("DELETE", "http://localhost/api/resources/00000000-0000-4000-8000-000000000005", jwt, true),
          { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000005" }) },
        ),
    },
    {
      method: "GET",
      path: "/api/resources/[id]",
      invoke: (jwt) =>
        getResource(
          request("GET", "http://localhost/api/resources/00000000-0000-4000-8000-000000000005", jwt),
          { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000005" }) },
        ),
    },
    {
      method: "GET",
      path: "/api/resources/[id]/preview",
      invoke: (jwt) =>
        previewResource(
          request("GET", "http://localhost/api/resources/00000000-0000-4000-8000-000000000005/preview", jwt),
          { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000005" }) },
        ),
    },
    {
      method: "POST",
      path: "/api/resources/[id]/download",
      invoke: (jwt) =>
        downloadResource(
          request("POST", "http://localhost/api/resources/00000000-0000-4000-8000-000000000005/download", jwt, true),
          { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000005" }) },
        ),
    },
    {
      method: "POST",
      path: "/api/resources/[id]/ratings",
      invoke: (jwt) =>
        createRating(
          request("POST", "http://localhost/api/resources/00000000-0000-4000-8000-000000000005/ratings", jwt, true),
          { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000005" }) },
        ),
    },
    {
      method: "PATCH",
      path: "/api/resources/[id]/ratings",
      invoke: (jwt) =>
        updateRating(
          request("PATCH", "http://localhost/api/resources/00000000-0000-4000-8000-000000000005/ratings", jwt, true),
          { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000005" }) },
        ),
    },
    {
      method: "POST",
      path: "/api/upload",
      invoke: (jwt) =>
        uploadFile(request("POST", "http://localhost/api/upload", jwt, true)),
    },
    {
      method: "DELETE",
      path: "/api/upload",
      invoke: (jwt) =>
        deleteUpload(request("DELETE", "http://localhost/api/upload", jwt, true)),
    },
    {
      method: "GET",
      path: "/api/files/[id]",
      invoke: (jwt) =>
        getPrivateFile(
          request("GET", "http://localhost/api/files/00000000-0000-4000-8000-000000000006", jwt),
          { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000006" }) },
        ),
    },
  ];

  it.each(routeChecks)("$method $path rejects a revoked session", async ({ invoke }) => {
    const response = await invoke(token);

    expect(response.status).toBe(401);
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining("FROM auth.sessions"),
      [digestAuthToken(token), FAKE_USER_ID],
    );
  });
});
