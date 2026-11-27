import { NextResponse } from "next/server";
import { setSecurityHeaders } from "@/lib/security/headers";

describe("setSecurityHeaders", () => {
  it("allows local script and connection sources outside production", () => {
    const developmentCsp = setSecurityHeaders(new NextResponse()).headers.get(
      "Content-Security-Policy",
    );
    expect(developmentCsp).toContain("'unsafe-eval'");
    expect(developmentCsp).toContain("http://localhost:*");
  });
});
