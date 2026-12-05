import { NextResponse } from "next/server";
import {
  createContentSecurityPolicy,
  setSecurityHeaders,
} from "@/lib/security/headers";

describe("setSecurityHeaders", () => {
  it("allows only nonce-bearing inline scripts in production", () => {
    const policy = createContentSecurityPolicy("synthetic-nonce", false);
    const scriptSource = policy
      .split("; ")
      .find((directive) => directive.startsWith("script-src"));

    expect(scriptSource).toContain("'self' 'nonce-synthetic-nonce'");
    expect(scriptSource).not.toContain("'unsafe-inline'");
    expect(scriptSource).not.toContain("'unsafe-eval'");
    expect(scriptSource).not.toContain("blob:");
    expect(policy).toContain("worker-src 'self' blob:");
    expect(policy).toContain("style-src 'self' 'unsafe-inline'");
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("upgrade-insecure-requests");
    expect(policy).not.toContain("https:");
    expect(policy).not.toContain("http:");
  });

  it("keeps development-only eval and localhost connections", () => {
    const policy = createContentSecurityPolicy("synthetic-nonce", true);
    const scriptSource = policy
      .split("; ")
      .find((directive) => directive.startsWith("script-src"));

    expect(scriptSource).toContain("'unsafe-eval'");
    expect(scriptSource).not.toContain("'unsafe-inline'");
    expect(policy).toContain("http://localhost:*");
    expect(policy).toContain("ws://localhost:*");
    expect(policy).not.toContain("upgrade-insecure-requests");
  });

  it("sets the supplied policy on the response", () => {
    const policy = createContentSecurityPolicy("synthetic-nonce", false);
    const response = setSecurityHeaders(new NextResponse(), policy);

    expect(response.headers.get("Content-Security-Policy")).toBe(policy);
  });
});
