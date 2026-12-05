/** @jest-environment node */

jest.mock("@/lib/auth/middleware", () => ({
  requireAuth: jest.fn().mockResolvedValue({ id: "student-a" }),
  requireRole: jest.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
  ForbiddenError: class ForbiddenError extends Error {},
  AuthenticationServiceError: class AuthenticationServiceError extends Error {},
}));

import { NextRequest } from "next/server";
import {
  requireAuth,
  UnauthorizedError,
} from "@/lib/auth/middleware";
import { apiLimiter } from "@/lib/rate-limit";
import { POST } from "@/app/api/analytics/vitals/route";

const originalAnalyticsUrl = process.env.NEXT_PUBLIC_ANALYTICS_URL;
const originalAnalyticsKey = process.env.ANALYTICS_API_KEY;
const ANALYTICS_LIMIT = 60;

const validMetric = {
  name: "LCP",
  type: "LCP",
  value: 1200,
  rating: "good",
  timestamp: Date.now(),
};

function requestWithBody(body: string): NextRequest {
  return new NextRequest("http://localhost/api/analytics/vitals", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
}

function request(payload: unknown = validMetric): NextRequest {
  return requestWithBody(JSON.stringify(payload));
}

describe("POST /api/analytics/vitals", () => {
  let fetchSpy: jest.SpyInstance;
  const mockRequireAuth = jest.mocked(requireAuth);

  beforeEach(() => {
    apiLimiter.reset("operation:analytics-vitals:user:student-a");
    process.env.NEXT_PUBLIC_ANALYTICS_URL = "https://metrics.example.test/v1";
    process.env.ANALYTICS_API_KEY = "synthetic-analytics-key";
    fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("accepted", { status: 202 }));
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    apiLimiter.reset("operation:analytics-vitals:user:student-a");
    if (originalAnalyticsUrl === undefined) {
      delete process.env.NEXT_PUBLIC_ANALYTICS_URL;
    } else {
      process.env.NEXT_PUBLIC_ANALYTICS_URL = originalAnalyticsUrl;
    }
    if (originalAnalyticsKey === undefined) {
      delete process.env.ANALYTICS_API_KEY;
    } else {
      process.env.ANALYTICS_API_KEY = originalAnalyticsKey;
    }
  });

  it("authenticates, limits by account, and forwards only the metric allowlist", async () => {
    const response = await POST(request());

    expect(response.status).toBe(204);
    expect(mockRequireAuth).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const [url, options] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://metrics.example.test/v1");
    expect(options).toEqual(
      expect.objectContaining({
        method: "POST",
        redirect: "error",
        signal: expect.any(AbortSignal),
      }),
    );
    expect(JSON.parse(options.body)).toEqual(validMetric);
    expect(options.body).not.toContain("userAgent");
    expect(options.body).not.toContain("url");
  });

  it.each([
    [
      "INP",
      {
        name: "INP",
        type: "INP",
        value: 250,
        rating: "needs-improvement",
        timestamp: Date.now(),
      },
    ],
    [
      "CLS",
      {
        name: "CLS",
        type: "CLS",
        value: 0.15,
        rating: "needs-improvement",
        timestamp: Date.now(),
      },
    ],
    [
      "TTFB",
      { type: "TTFB", value: 180, timestamp: Date.now() },
    ],
  ])("accepts the browser producer's %s metric", async (_name, metric) => {
    const response = await POST(request(metric));

    expect(response.status).toBe(204);
    expect(JSON.parse(fetchSpy.mock.calls[0][1].body)).toEqual(metric);
  });

  it("rejects unauthenticated direct requests before forwarding", async () => {
    mockRequireAuth.mockRejectedValueOnce(new UnauthorizedError());

    const response = await POST(request());

    expect(response.status).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns retry information at the account quota without forwarding", async () => {
    for (let attempt = 0; attempt < ANALYTICS_LIMIT; attempt += 1) {
      await apiLimiter.check("operation:analytics-vitals:user:student-a", ANALYTICS_LIMIT);
    }

    const response = await POST(request());

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON without forwarding", async () => {
    const response = await POST(requestWithBody("{invalid"));

    expect(response.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects payloads larger than the request limit before forwarding", async () => {
    const response = await POST(
      requestWithBody(
        JSON.stringify({ ...validMetric, padding: "x".repeat(1200) }),
      ),
    );

    expect(response.status).toBe(413);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([
    ["unexpected fields", { ...validMetric, userId: "private-marker" }],
    ["invalid rating", { ...validMetric, rating: "excellent" }],
    ["rating inconsistent with value", { ...validMetric, value: 5000 }],
    ["unsupported metric", { ...validMetric, name: "FID", type: "FID" }],
    ["stale timestamp", { ...validMetric, timestamp: Date.now() - 3_000_000_000 }],
    ["non-finite value", { ...validMetric, value: 1e999 }],
  ])("rejects %s without forwarding", async (_caseName, payload) => {
    const response = await POST(request(payload));

    expect(response.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns no content without calling a provider when forwarding is disabled", async () => {
    delete process.env.NEXT_PUBLIC_ANALYTICS_URL;
    delete process.env.ANALYTICS_API_KEY;

    const response = await POST(request());

    expect(response.status).toBe(204);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reports incomplete forwarding configuration without sending a request", async () => {
    delete process.env.ANALYTICS_API_KEY;

    const response = await POST(request());

    expect(response.status).toBe(503);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reports upstream non-success without exposing the provider response", async () => {
    fetchSpy.mockResolvedValueOnce(
      new Response("synthetic-provider-secret", { status: 500 }),
    );

    const response = await POST(request());

    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain("synthetic-provider-secret");
  });

  it("aborts forwarding after the outbound timeout", async () => {
    fetchSpy.mockImplementation(
      (_input, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener(
            "abort",
            () => reject(new Error("synthetic timeout")),
            { once: true },
          );
        }),
    );

    const response = await POST(request());

    expect(response.status).toBe(504);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
