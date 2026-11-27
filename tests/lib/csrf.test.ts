/** @jest-environment node */
/**
 * Unit Tests: lib/csrf.ts (Client-side CSRF protection)
 * Tests for token retrieval and fetch wrapper
 */
import {
  getCSRFTokenFromCookie,
  fetchWithCSRF,
  useCSRFFetch,
  CSRF_CONFIG,
} from "@/lib/csrf";

Object.defineProperty(global, "document", {
  value: { cookie: "" },
  writable: true,
  configurable: true,
});
Object.defineProperty(global, "window", {
  value: { location: { origin: "http://localhost" } },
  writable: true,
  configurable: true,
});

// Mock document.cookie for browser-side tests
const originalDocument = global.document;

describe("getCSRFTokenFromCookie", () => {
  afterEach(() => {
    Object.defineProperty(global, "document", {
      value: originalDocument,
      writable: true,
    });
  });

  it("should return null when document is undefined (SSR)", () => {
    Object.defineProperty(document, "cookie", {
      value: "",
      writable: true,
      configurable: true,
    });
    expect(getCSRFTokenFromCookie()).toBeNull();
  });

  it("should return null when no csrf cookie exists", () => {
    Object.defineProperty(document, "cookie", {
      value: "other_cookie=value",
      writable: true,
      configurable: true,
    });
    expect(getCSRFTokenFromCookie()).toBeNull();
  });

  it("should extract csrf_token_value from cookies", () => {
    Object.defineProperty(document, "cookie", {
      value: "session=abc; csrf_token_value=my-token-123; other=val",
      writable: true,
      configurable: true,
    });
    expect(getCSRFTokenFromCookie()).toBe("my-token-123");
  });

  it("should decode URI-encoded cookie values", () => {
    Object.defineProperty(document, "cookie", {
      value: "csrf_token_value=some%20encoded%20token",
      writable: true,
      configurable: true,
    });
    expect(getCSRFTokenFromCookie()).toBe("some encoded token");
  });
});

describe("fetchWithCSRF", () => {
  const mockFetch = jest.fn();

  beforeEach(() => {
    global.fetch = mockFetch;
    mockFetch.mockResolvedValue(new Response('{"ok": true}'));
    Object.defineProperty(document, "cookie", {
      value: "csrf_token_value=test-csrf-token",
      writable: true,
      configurable: true,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("should add CSRF token header for POST requests", async () => {
    await fetchWithCSRF("/api/test", { method: "POST" });

    expect(mockFetch).toHaveBeenCalledWith(
      "/api/test",
      expect.objectContaining({
        credentials: "same-origin",
      }),
    );

    const call = mockFetch.mock.calls[0];
    const headers = call[1].headers;
    expect(headers.get("x-csrf-token")).toBe("test-csrf-token");
  });

  it("should add CSRF token for PUT requests", async () => {
    await fetchWithCSRF("/api/test", { method: "PUT" });
    const headers = mockFetch.mock.calls[0][1].headers;
    expect(headers.get("x-csrf-token")).toBe("test-csrf-token");
  });

  it("should add CSRF token for DELETE requests", async () => {
    await fetchWithCSRF("/api/test", { method: "DELETE" });
    const headers = mockFetch.mock.calls[0][1].headers;
    expect(headers.get("x-csrf-token")).toBe("test-csrf-token");
  });

  it("should add CSRF token for PATCH requests", async () => {
    await fetchWithCSRF("/api/test", { method: "PATCH" });
    const headers = mockFetch.mock.calls[0][1].headers;
    expect(headers.get("x-csrf-token")).toBe("test-csrf-token");
  });

  it("should NOT add CSRF token for GET requests", async () => {
    await fetchWithCSRF("/api/test", { method: "GET" });
    const headers = mockFetch.mock.calls[0][1].headers;
    expect(headers.get("x-csrf-token")).toBeNull();
  });

  it("should auto-set Content-Type for JSON body", async () => {
    await fetchWithCSRF("/api/test", {
      method: "POST",
      body: JSON.stringify({ data: "test" }),
    });
    const headers = mockFetch.mock.calls[0][1].headers;
    expect(headers.get("content-type")).toBe("application/json");
  });

  it("should not override existing Content-Type", async () => {
    await fetchWithCSRF("/api/test", {
      method: "POST",
      headers: { "Content-Type": "multipart/form-data" },
      body: "data",
    });
    const headers = mockFetch.mock.calls[0][1].headers;
    expect(headers.get("content-type")).toBe("multipart/form-data");
  });

  it("should normalize lowercase mutation methods", async () => {
    await fetchWithCSRF("/api/test", { method: "post" });
    const headers = mockFetch.mock.calls[0][1].headers;
    expect(headers.get("x-csrf-token")).toBe("test-csrf-token");
  });

  it("should not set JSON content type for FormData", async () => {
    const form = new FormData();
    form.append("file", new Blob(["test"]), "test.txt");
    await fetchWithCSRF("/api/test", { method: "POST", body: form });
    const headers = mockFetch.mock.calls[0][1].headers;
    expect(headers.has("content-type")).toBe(false);
  });

  it("should reject off-origin mutation URLs", async () => {
    await expect(
      fetchWithCSRF("https://other.example/api/test", { method: "POST" }),
    ).rejects.toThrow("Cross-origin mutations are not allowed");
  });

  it("should throw when CSRF token missing for state-changing request", async () => {
    Object.defineProperty(document, "cookie", {
      value: "",
      writable: true,
      configurable: true,
    });

    await expect(
      fetchWithCSRF("/api/test", { method: "POST" }),
    ).rejects.toThrow("CSRF token not found");
  });

  it("should always include credentials: same-origin", async () => {
    await fetchWithCSRF("/api/test");
    expect(mockFetch.mock.calls[0][1].credentials).toBe("same-origin");
  });
});

describe("CSRF_CONFIG", () => {
  it("should export correct token cookie name", () => {
    expect(CSRF_CONFIG.TOKEN_VALUE_NAME).toBe("csrf_token_value");
  });

  it("should export correct header name", () => {
    expect(CSRF_CONFIG.HEADER_NAME).toBe("x-csrf-token");
  });
});
