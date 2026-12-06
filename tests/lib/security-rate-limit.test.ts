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
  const originalTrustedClientIpSource = process.env.TRUSTED_CLIENT_IP_SOURCE;

  afterEach(() => {
    if (originalNodeEnv === undefined) {
      Reflect.deleteProperty(process.env, "NODE_ENV");
    } else {
      Reflect.set(process.env, "NODE_ENV", originalNodeEnv);
    }
    if (originalTrustedClientIpSource === undefined) {
      Reflect.deleteProperty(process.env, "TRUSTED_CLIENT_IP_SOURCE");
    } else {
      Reflect.set(
        process.env,
        "TRUSTED_CLIENT_IP_SOURCE",
        originalTrustedClientIpSource,
      );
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
    Reflect.deleteProperty(process.env, "TRUSTED_CLIENT_IP_SOURCE");
    const route = `/api/auth-trusted-ingress-${randomUUID()}`;
    const first = request(route, "198.51.100.31", {
      "cf-connecting-ip": "203.0.113.10",
      "x-forwarded-for": "203.0.113.10",
      "x-real-ip": "203.0.113.11",
    });
    const sameClient = request(route, "198.51.100.31", {
      "cf-connecting-ip": "203.0.113.99",
      "x-forwarded-for": "203.0.113.99",
      "x-real-ip": "203.0.113.98",
    });
    const otherClient = request(route, "198.51.100.32", {
      "cf-connecting-ip": "203.0.113.10",
      "x-forwarded-for": "203.0.113.10",
      "x-real-ip": "203.0.113.11",
    });

    expect(getTrustedClientIp(first)).toBe("198.51.100.31");
    expect(checkRateLimit(first, config).allowed).toBe(true);
    expect(checkRateLimit(sameClient, config).allowed).toBe(false);
    expect(checkRateLimit(otherClient, config).allowed).toBe(true);
  });

  it.each(["198.51.100.41", "2001:db8::41"])(
    "uses a valid Render client IP (%s) to reach the handler",
    async (clientIp) => {
      Reflect.set(process.env, "NODE_ENV", "production");
      Reflect.set(process.env, "TRUSTED_CLIENT_IP_SOURCE", "render");
      const clientRequest = new NextRequest(
        `http://localhost/api/auth-render-ip-${randomUUID()}`,
        { headers: { "cf-connecting-ip": clientIp } },
      );
      const handler = jest.fn(async () => new Response("handler reached"));

      expect(getTrustedClientIp(clientRequest)).toBe(clientIp);
      const response = await withRateLimit(config, handler)(clientRequest);

      expect(response.status).toBe(200);
      expect(await response.text()).toBe("handler reached");
      expect(handler).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ["missing", undefined],
    ["malformed", "not-an-ip"],
    ["multiple", "198.51.100.42, 203.0.113.42"],
  ])(
    "fails closed for %s Render client IP input",
    async (_description, clientIp) => {
      Reflect.set(process.env, "NODE_ENV", "production");
      Reflect.set(process.env, "TRUSTED_CLIENT_IP_SOURCE", "render");
      const headers = new Headers({
        "x-campusconnect-client-ip": "198.51.100.43",
        "x-forwarded-for": "198.51.100.44",
      });
      if (clientIp !== undefined) {
        headers.set("cf-connecting-ip", clientIp);
      }
      const clientRequest = new NextRequest(
        `http://localhost/api/auth-render-invalid-${randomUUID()}`,
        { headers },
      );
      const handler = jest.fn(async () => new Response("handler reached"));
      const response = await withRateLimit(config, handler)(clientRequest);

      expect(getTrustedClientIp(clientRequest)).toBeUndefined();
      expect(response.status).toBe(503);
      expect(response.headers.get("Retry-After")).toBeNull();
      expect(handler).not.toHaveBeenCalled();
    },
  );

  it("ignores the custom client-IP header in Render mode and keeps the Render quota", async () => {
    Reflect.set(process.env, "NODE_ENV", "production");
    Reflect.set(process.env, "TRUSTED_CLIENT_IP_SOURCE", "render");
    const route = `/api/auth-render-quota-${randomUUID()}`;
    const sourceIp = "198.51.100.45";
    const first = new NextRequest(`http://localhost${route}`, {
      headers: {
        "cf-connecting-ip": sourceIp,
        "x-campusconnect-client-ip": "198.51.100.46",
        "x-forwarded-for": "198.51.100.47",
      },
    });
    const sameSourceWithDifferentCustomHeader = new NextRequest(
      `http://localhost${route}`,
      {
        headers: {
          "cf-connecting-ip": sourceIp,
          "x-campusconnect-client-ip": "198.51.100.48",
          "x-forwarded-for": "198.51.100.49",
        },
      },
    );
    const handler = jest.fn(async () => new Response("handler reached"));
    const limitedRoute = withRateLimit(config, handler);

    expect(getTrustedClientIp(first)).toBe(sourceIp);
    expect((await limitedRoute(first)).status).toBe(200);
    const limitedResponse = await limitedRoute(
      sameSourceWithDifferentCustomHeader,
    );

    expect(limitedResponse.status).toBe(429);
    expect(limitedResponse.headers.get("Retry-After")).toBeTruthy();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("keeps local development on one fallback bucket without trusting forwarded headers", () => {
    Reflect.set(process.env, "NODE_ENV", "development");
    Reflect.deleteProperty(process.env, "TRUSTED_CLIENT_IP_SOURCE");
    const route = `/api/auth-local-fallback-${randomUUID()}`;
    const first = new NextRequest(`http://localhost${route}`, {
      headers: { "x-forwarded-for": "198.51.100.51" },
    });
    const second = new NextRequest(`http://localhost${route}`, {
      headers: { "x-forwarded-for": "203.0.113.51" },
    });

    expect(getTrustedClientIp(first)).toBeUndefined();
    expect(checkRateLimit(first, config).allowed).toBe(true);
    expect(checkRateLimit(second, config).allowed).toBe(false);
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

  it("bounds the anonymous limiter store and fails closed at capacity", async () => {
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

    const handler = jest.fn(async () => new Response("handler reached"));
    const response = await isolatedLimiter.withRateLimit(config, handler)(
      overflowRequest,
    );
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBeTruthy();
    expect(handler).not.toHaveBeenCalled();
  });
});
