/** @jest-environment node */

import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import {
  checkRateLimit,
  getTrustedClientIp,
  MAX_RATE_LIMIT_ENTRIES,
  withRateLimit,
} from "@/lib/security/rate-limit";

describe("API route rate limits", () => {
  const config = { windowMs: 60_000, maxRequests: 1 };
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    if (originalNodeEnv === undefined) {
      Reflect.deleteProperty(process.env, "NODE_ENV");
    } else {
      Reflect.set(process.env, "NODE_ENV", originalNodeEnv);
    }
  });

  function request(
    path: string,
    clientId: string,
    headers: Record<string, string> = {},
  ) {
    return new NextRequest(`http://localhost${path}`, {
      headers: {
        "x-forwarded-for": "198.51.100.10",
        "user-agent": clientId,
        "x-campusconnect-client-ip": clientId,
        ...headers,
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

  it("uses only the validated trusted ingress header", () => {
    const route = `/api/auth-trusted-ingress-${randomUUID()}`;
    const first = request(route, "198.51.100.31", {
      "x-forwarded-for": "203.0.113.10",
      "x-real-ip": "203.0.113.11",
    });
    const sameClient = request(route, "198.51.100.31", {
      "x-forwarded-for": "203.0.113.99",
      "x-real-ip": "203.0.113.98",
    });
    const otherClient = request(route, "198.51.100.32", {
      "x-forwarded-for": "203.0.113.10",
      "x-real-ip": "203.0.113.11",
    });

    expect(getTrustedClientIp(first)).toBe("198.51.100.31");
    expect(checkRateLimit(first, config).allowed).toBe(true);
    expect(checkRateLimit(sameClient, config).allowed).toBe(false);
    expect(checkRateLimit(otherClient, config).allowed).toBe(true);
  });

  it("expires anonymous quota entries at the fixed-window boundary", () => {
    jest.useFakeTimers();
    try {
      const clientIp = "198.51.100.35";
      const clientRequest = request(
        `/api/auth-expiry-${randomUUID()}`,
        clientIp,
      );

      expect(checkRateLimit(clientRequest, config).allowed).toBe(true);
      expect(checkRateLimit(clientRequest, config).allowed).toBe(false);

      jest.advanceTimersByTime(config.windowMs);
      expect(checkRateLimit(clientRequest, config).allowed).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it("does not invoke a limited handler after the public quota is exhausted", async () => {
    const clientRequest = request(
      `/api/auth-handler-limit-${randomUUID()}`,
      "198.51.100.37",
    );
    const handler = jest.fn(async () => new Response("sent"));
    const limitedRoute = withRateLimit(config, handler);

    expect((await limitedRoute(clientRequest)).status).toBe(200);
    const response = await limitedRoute(clientRequest);

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBeTruthy();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("keeps oversized route keys fixed length without changing quota identity", () => {
    const longPath = `/api/auth/${"segment".repeat(60)}`;
    const clientRequest = request(longPath, "198.51.100.36");

    expect(checkRateLimit(clientRequest, config).allowed).toBe(true);
    expect(checkRateLimit(clientRequest, config).allowed).toBe(false);
  });

  it("fails closed in production when trusted identity is missing or malformed", async () => {
    Reflect.set(process.env, "NODE_ENV", "production");
    const missingIdentity = new NextRequest(
      `http://localhost/api/auth-missing-identity-${randomUUID()}`,
      { headers: { "x-forwarded-for": "198.51.100.50" } },
    );
    const malformedIdentity = new NextRequest(
      `http://localhost/api/auth-malformed-identity-${randomUUID()}`,
      {
        headers: {
          "x-campusconnect-client-ip": "198.51.100.50, 203.0.113.12",
          "x-real-ip": "198.51.100.50",
        },
      },
    );
    const handler = jest.fn(async () => new Response("handler reached"));

    expect(checkRateLimit(missingIdentity, config).identityAvailable).toBe(false);
    expect(checkRateLimit(malformedIdentity, config).identityAvailable).toBe(false);

    const response = await withRateLimit(config, handler)(missingIdentity);
    expect(response.status).toBe(503);
    expect(handler).not.toHaveBeenCalled();
  });

  it("starts with an empty in-memory window after module reinitialization", () => {
    const route = `/api/auth-process-restart-${randomUUID()}`;
    const clientRequest = request(route, "198.51.100.70");

    expect(checkRateLimit(clientRequest, config).allowed).toBe(true);
    expect(checkRateLimit(clientRequest, config).allowed).toBe(false);

    jest.resetModules();
    const restartedLimiter = require("@/lib/security/rate-limit") as typeof import("@/lib/security/rate-limit");
    expect(restartedLimiter.checkRateLimit(clientRequest, config).allowed).toBe(true);
  });

  it("bounds the anonymous limiter store and fails closed at capacity", () => {
    jest.resetModules();
    const isolatedLimiter = require("@/lib/security/rate-limit") as typeof import("@/lib/security/rate-limit");
    const clientIp = "198.51.100.80";
    for (let index = 0; index < MAX_RATE_LIMIT_ENTRIES; index += 1) {
      const request = new NextRequest(
        `http://localhost/api/auth-capacity-${index}`,
        { headers: { "x-campusconnect-client-ip": clientIp } },
      );
      expect(isolatedLimiter.checkRateLimit(request, config).allowed).toBe(true);
    }

    const overflowRequest = new NextRequest(
      "http://localhost/api/auth-capacity-overflow",
      { headers: { "x-campusconnect-client-ip": clientIp } },
    );
    const overflow = isolatedLimiter.checkRateLimit(overflowRequest, config);
    expect(overflow.allowed).toBe(false);
    expect(overflow.capacityExceeded).toBe(true);
  });
});
