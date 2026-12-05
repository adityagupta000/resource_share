import { NextRequest, NextResponse } from "next/server";
import { withAuthenticatedRateLimit } from "@/lib/api-utils";
import { logger } from "@/lib/logger";

const MAX_REQUEST_BYTES = 1024;
const MAX_DURATION_MS = 10 * 60 * 1000;
const MAX_CLS_VALUE = 100;
const MAX_METRIC_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;
const OUTBOUND_TIMEOUT_MS = 1000;

type Rating = "good" | "needs-improvement" | "poor";

type Metric =
  | {
      name: "LCP";
      type: "LCP";
      value: number;
      rating: Rating;
      timestamp: number;
    }
  | {
      name: "INP";
      type: "INP";
      value: number;
      rating: Rating;
      timestamp: number;
    }
  | {
      name: "CLS";
      type: "CLS";
      value: number;
      rating: Rating;
      timestamp: number;
    }
  | {
      type: "TTFB";
      value: number;
      timestamp: number;
    };

class PayloadTooLargeError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return (
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function isFiniteInRange(
  value: unknown,
  minimum: number,
  maximum: number,
): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= minimum &&
    value <= maximum
  );
}

function isRating(value: unknown): value is Rating {
  return (
    value === "good" ||
    value === "needs-improvement" ||
    value === "poor"
  );
}

function expectedRating(type: "LCP" | "INP" | "CLS", value: number): Rating {
  const [goodLimit, improvementLimit] =
    type === "LCP" ? [2500, 4000] : type === "INP" ? [200, 500] : [0.1, 0.25];

  if (value <= goodLimit) return "good";
  if (value <= improvementLimit) return "needs-improvement";
  return "poor";
}

function parseMetric(input: unknown): Metric | null {
  if (!isRecord(input)) return null;

  const now = Date.now();
  if (
    !isFiniteInRange(
      input.timestamp,
      now - MAX_METRIC_AGE_MS,
      now + MAX_FUTURE_SKEW_MS,
    ) ||
    !Number.isSafeInteger(input.timestamp)
  ) {
    return null;
  }

  if (input.type === "TTFB") {
    if (
      !hasExactKeys(input, ["type", "value", "timestamp"]) ||
      !isFiniteInRange(input.value, 0, MAX_DURATION_MS)
    ) {
      return null;
    }

    return {
      type: "TTFB",
      value: input.value,
      timestamp: input.timestamp,
    };
  }

  if (input.type !== "LCP" && input.type !== "INP" && input.type !== "CLS") {
    return null;
  }

  if (
    !hasExactKeys(input, ["name", "type", "value", "rating", "timestamp"]) ||
    input.name !== input.type
  ) {
    return null;
  }

  const maxValue = input.type === "CLS" ? MAX_CLS_VALUE : MAX_DURATION_MS;
  if (
    !isFiniteInRange(input.value, 0, maxValue) ||
    !isRating(input.rating) ||
    input.rating !== expectedRating(input.type, input.value)
  ) {
    return null;
  }

  switch (input.type) {
    case "LCP":
      return {
        name: "LCP",
        type: "LCP",
        value: input.value,
        rating: input.rating,
        timestamp: input.timestamp,
      };
    case "INP":
      return {
        name: "INP",
        type: "INP",
        value: input.value,
        rating: input.rating,
        timestamp: input.timestamp,
      };
    case "CLS":
      return {
        name: "CLS",
        type: "CLS",
        value: input.value,
        rating: input.rating,
        timestamp: input.timestamp,
      };
  }
}

async function readBoundedBody(request: Request): Promise<string> {
  const contentLength = request.headers.get("content-length");
  if (contentLength && /^\d+$/.test(contentLength.trim())) {
    if (Number(contentLength) > MAX_REQUEST_BYTES) {
      throw new PayloadTooLargeError();
    }
  }

  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError("Missing request body");

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      totalBytes += value.byteLength;
      if (totalBytes > MAX_REQUEST_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new PayloadTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder("utf-8", { fatal: true }).decode(body);
}

function noContent(status: number): NextResponse {
  return new NextResponse(null, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(request: NextRequest) {
  const rateLimit = await withAuthenticatedRateLimit(
    request,
    "analytics-vitals",
    60,
  );
  if (rateLimit.response) return rateLimit.response;

  let input: unknown;
  try {
    input = JSON.parse(await readBoundedBody(request));
  } catch (error) {
    return NextResponse.json(
      { error: "Invalid analytics metric" },
      {
        status: error instanceof PayloadTooLargeError ? 413 : 400,
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  }

  const metric = parseMetric(input);
  if (!metric) {
    return NextResponse.json(
      { error: "Invalid analytics metric" },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const endpoint = process.env.NEXT_PUBLIC_ANALYTICS_URL;
  if (!endpoint) return noContent(204);

  const apiKey = process.env.ANALYTICS_API_KEY;
  if (!apiKey) {
    logger.warn("analytics.delivery.failed", {
      operation: "send_web_vitals",
      stage: "configuration",
      errorCategory: "missing_api_key",
    });
    return NextResponse.json(
      { error: "Analytics forwarding unavailable" },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), OUTBOUND_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(metric),
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    });
  } catch {
    const timedOut = controller.signal.aborted;
    logger.warn("analytics.delivery.failed", {
      operation: "send_web_vitals",
      stage: "provider_delivery",
      errorCategory: timedOut ? "timeout" : "network_error",
    });
    return NextResponse.json(
      { error: "Analytics delivery failed" },
      {
        status: timedOut ? 504 : 502,
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    logger.warn("analytics.delivery.failed", {
      operation: "send_web_vitals",
      stage: "provider_response",
      errorCategory: "upstream_http_error",
      upstreamStatus: response.status,
    });
    return NextResponse.json(
      { error: "Analytics delivery failed" },
      { status: 502, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  return noContent(204);
}
