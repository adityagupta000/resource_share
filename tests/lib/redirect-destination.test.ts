import { getPostLoginDestination } from "@/lib/auth/redirect-destination";

const applicationOrigin = "https://campusconnect.example.test";
const fallback = "/dashboard";

describe("post-login destination validation", () => {
  it.each([
    ["missing", null, fallback],
    ["empty", "", fallback],
    ["whitespace padded", " /dashboard", fallback],
    [
      "same-origin deep link",
      "/resources?category=notes&search=lecture#results",
      `${applicationOrigin}/resources?category=notes&search=lecture#results`,
    ],
    [
      "same-origin absolute URL",
      `${applicationOrigin}/resources/42?tab=details#comments`,
      `${applicationOrigin}/resources/42?tab=details#comments`,
    ],
    [
      "inherited fragment",
      "/resources?tab=details",
      `${applicationOrigin}/resources?tab=details#comments`,
      "#comments",
    ],
    [
      "destination fragment takes precedence",
      "/resources?tab=details#saved",
      `${applicationOrigin}/resources?tab=details#saved`,
      "#comments",
    ],
    ["cross-origin URL", "https://attacker.example/landing", fallback],
    ["external protocol-relative URL", "//attacker.example/landing", fallback],
    ["malformed URL", "http://[", fallback],
    ["unsupported scheme", "javascript:alert(1)", fallback],
    [
      "same-origin URL with credentials",
      "https://user@campusconnect.example.test/dashboard",
      fallback,
    ],
    ["encoded path separators", "/%2f%2fattacker.example", fallback],
    ["double-encoded path separators", "/%252f%252fattacker.example", fallback],
    [
      "encoded separators in query remain data",
      "/resources?next=%2F%2Fattacker.example#results",
      `${applicationOrigin}/resources?next=%2F%2Fattacker.example#results`,
    ],
  ])(
    "uses the safe destination for %s",
    (_description, input, expected, inheritedFragment = "") => {
      expect(
        getPostLoginDestination(input, applicationOrigin, inheritedFragment),
      ).toBe(expected);
    },
  );
});
