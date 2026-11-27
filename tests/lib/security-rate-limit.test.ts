/** @jest-environment node */

import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { checkRateLimit } from "@/lib/security/rate-limit";

describe("API route rate limits", () => {
  const config = { windowMs: 60_000, maxRequests: 1 };

  function request(path: string, clientId: string) {
    return new NextRequest(`http://localhost${path}`, {
      headers: {
        "x-forwarded-for": "198.51.100.10",
        "user-agent": clientId,
        "x-campusconnect-client-ip": "198.51.100.10",
      },
    });
  }

  it("keeps request counts isolated by route for the same client", () => {
    const clientId = randomUUID();
    const route = `/api/route-a-${randomUUID()}`;
    const otherRoute = `/api/route-b-${randomUUID()}`;

    expect(checkRateLimit(request(route, clientId), config).allowed).toBe(true);
    expect(checkRateLimit(request(otherRoute, clientId), config).allowed).toBe(true);
    expect(checkRateLimit(request(route, clientId), config).allowed).toBe(false);
  });

  it("does not change quota identity when browser user-agent changes", () => {
    const route = `/api/auth-browser-${randomUUID()}`;
    const first = new NextRequest(`http://localhost${route}`, {
      headers: {
        "x-campusconnect-client-ip": "198.51.100.20",
        "user-agent": "Browser-A",
      },
    });
    const second = new NextRequest(`http://localhost${route}`, {
      headers: {
        "x-campusconnect-client-ip": "198.51.100.20",
        "user-agent": "Browser-B",
      },
    });
    expect(checkRateLimit(first, config).allowed).toBe(true);
    expect(checkRateLimit(second, config).allowed).toBe(false);
  });
});
