/** @jest-environment node */

import { NextRequest, NextResponse } from "next/server";

describe("baseline Node route primitives", () => {
  it("sets a cookie and returns a parsed non-200 JSON response", async () => {
    const request = new NextRequest("http://localhost/api/baseline", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: "campusconnect_session=test-session",
      },
    });

    expect(request.cookies.get("campusconnect_session")?.value).toBe(
      "test-session",
    );

    const response = NextResponse.json(
      { error: "baseline rejection" },
      {
        status: 422,
        headers: { "x-baseline": "node-route" },
      },
    );

    expect(response.status).toBe(422);
    expect(response.headers.get("x-baseline")).toBe("node-route");
    await expect(response.json()).resolves.toEqual({
      error: "baseline rejection",
    });
  });
});
