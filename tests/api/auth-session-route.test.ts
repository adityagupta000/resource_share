/** @jest-environment node */

import { NextRequest } from "next/server";
import { GET } from "@/app/api/auth/session/route";
import { getUserFromToken, getUserProfile } from "@/lib/auth/self-hosted";

jest.mock("@/lib/auth/self-hosted", () => ({
  getUserFromToken: jest.fn(),
  getUserProfile: jest.fn(),
}));

const getUserFromTokenMock = jest.mocked(getUserFromToken);
const getUserProfileMock = jest.mocked(getUserProfile);

function request(withSession = true) {
  return new NextRequest("http://localhost/api/auth/session", {
    headers: withSession
      ? { cookie: "campusconnect_session=synthetic-session" }
      : undefined,
  });
}

describe("GET /api/auth/session", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns only the documented profile fields for a valid session", async () => {
    getUserFromTokenMock.mockResolvedValueOnce({
      id: "student-id",
      email: "student@example.test",
    } as never);
    getUserProfileMock.mockResolvedValueOnce({
      id: "student-id",
      email: "student@example.test",
      name: "Test Student",
      roll_number: "CSE/TEST/01",
      semester: 3,
      branch: "AI/ML",
      role: "student",
      profile_picture: null,
      reputation_score: 0,
      email_confirmed_at: new Date("2026-01-01T00:00:00.000Z"),
      created_at: new Date("2026-01-01T00:00:00.000Z"),
      encrypted_password: "synthetic-password-hash",
      confirmation_token: "synthetic-confirmation-digest",
      recovery_token: "synthetic-recovery-digest",
      recovery_sent_at: new Date("2026-01-01T00:00:00.000Z"),
    } as never);

    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      user: {
        id: "student-id",
        email: "student@example.test",
        name: "Test Student",
        roll_number: "CSE/TEST/01",
        semester: 3,
        branch: "AI/ML",
        role: "student",
        profile_picture: null,
        reputation_score: 0,
        email_confirmed: true,
        created_at: "2026-01-01T00:00:00.000Z",
      },
    });
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("synthetic-password-hash");
    expect(serialized).not.toContain("synthetic-confirmation-digest");
    expect(serialized).not.toContain("synthetic-recovery-digest");
  });

  it("preserves the unconfirmed flag for an already active session", async () => {
    getUserFromTokenMock.mockResolvedValueOnce({
      id: "student-id",
      email: "student@example.test",
    } as never);
    getUserProfileMock.mockResolvedValueOnce({
      id: "student-id",
      email: "student@example.test",
      email_confirmed_at: null,
      created_at: new Date("2026-01-01T00:00:00.000Z"),
    } as never);

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      user: { id: "student-id", email_confirmed: false },
    });
  });

  it("returns the existing missing-session response", async () => {
    const response = await GET(request(false));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "No active session" });
    expect(getUserFromTokenMock).not.toHaveBeenCalled();
  });

  it("returns the existing unauthorized response for a deleted or revoked user", async () => {
    getUserFromTokenMock.mockResolvedValueOnce(null);

    const response = await GET(request());

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: "Invalid or expired session",
    });
    expect(getUserProfileMock).not.toHaveBeenCalled();
  });

  it("returns the existing 404 when the profile is unavailable", async () => {
    getUserFromTokenMock.mockResolvedValueOnce({
      id: "student-id",
      email: "student@example.test",
    } as never);
    getUserProfileMock.mockResolvedValueOnce(null);

    const response = await GET(request());

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "User profile not found" });
  });
});
