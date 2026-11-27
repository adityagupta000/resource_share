/**
 * SSR regression test for client-side CSRF utilities.
 *
 * @jest-environment node
 */
import { getCSRFTokenFromCookie } from "@/lib/csrf";

it("returns null when document is unavailable during server rendering", () => {
  expect(getCSRFTokenFromCookie()).toBeNull();
});
