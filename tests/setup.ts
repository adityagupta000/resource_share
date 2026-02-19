import "@testing-library/jest-dom";

// ============================================
// Polyfill Web APIs not available in jsdom
// ============================================

// Headers polyfill (needed by fetchWithCSRF and next/server)
if (typeof globalThis.Headers === "undefined") {
  globalThis.Headers = class Headers {
    private _map: Map<string, string>;
    constructor(init?: Record<string, string> | [string, string][] | any) {
      this._map = new Map();
      if (init) {
        if (init instanceof Headers || (init as any)?._map) {
          const src = (init as any)._map || new Map();
          src.forEach((v: string, k: string) => this._map.set(k, v));
        } else if (Array.isArray(init)) {
          init.forEach(([k, v]) => this._map.set(k.toLowerCase(), v));
        } else if (typeof init === "object") {
          Object.entries(init).forEach(([k, v]) =>
            this._map.set(k.toLowerCase(), String(v)),
          );
        }
      }
    }
    get(name: string) {
      return this._map.get(name.toLowerCase()) ?? null;
    }
    set(name: string, value: string) {
      this._map.set(name.toLowerCase(), value);
    }
    has(name: string) {
      return this._map.has(name.toLowerCase());
    }
    delete(name: string) {
      this._map.delete(name.toLowerCase());
    }
    append(name: string, value: string) {
      const key = name.toLowerCase();
      const existing = this._map.get(key);
      this._map.set(key, existing ? `${existing}, ${value}` : value);
    }
    forEach(cb: (value: string, key: string) => void) {
      this._map.forEach(cb);
    }
    entries() {
      return this._map.entries();
    }
    keys() {
      return this._map.keys();
    }
    values() {
      return this._map.values();
    }
  } as any;
}

// Request polyfill
if (typeof globalThis.Request === "undefined") {
  globalThis.Request = class Request {
    url: string;
    method: string;
    headers: InstanceType<typeof Headers>;
    body: any;
    constructor(input: string | URL | Request, init?: any) {
      this.url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : (input as any).url;
      this.method = init?.method || "GET";
      this.headers = new (globalThis.Headers as any)(init?.headers || {});
      this.body = init?.body || null;
    }
    async json() {
      return JSON.parse(this.body);
    }
    async text() {
      return String(this.body || "");
    }
  } as any;
}

// Response polyfill
if (typeof globalThis.Response === "undefined") {
  globalThis.Response = class Response {
    body: any;
    status: number;
    ok: boolean;
    headers: InstanceType<typeof Headers>;
    statusText: string;
    constructor(body?: any, init?: any) {
      this.body = body;
      this.status = init?.status || 200;
      this.ok = this.status >= 200 && this.status < 300;
      this.statusText = init?.statusText || "";
      this.headers = new (globalThis.Headers as any)(init?.headers || {});
    }
    async json() {
      return typeof this.body === "string" ? JSON.parse(this.body) : this.body;
    }
    async text() {
      return String(this.body ?? "");
    }
    clone() {
      return new (globalThis.Response as any)(this.body, {
        status: this.status,
        statusText: this.statusText,
      });
    }
  } as any;
}

// ============================================
// Mock next/server (not available in jsdom)
// ============================================
jest.mock("next/server", () => {
  class MockNextRequest {
    url: string;
    method: string;
    headers: InstanceType<typeof globalThis.Headers>;
    nextUrl: URL;
    ip?: string;
    cookies: Map<string, { value: string }>;
    geo?: Record<string, string>;
    private _body: any;

    constructor(input: string | URL, init?: any) {
      const urlStr = typeof input === "string" ? input : input.toString();
      this.url = urlStr;
      this.method = init?.method || "GET";
      this.headers = new (globalThis.Headers as any)(init?.headers || {});
      this.nextUrl = new URL(urlStr);
      this.ip = init?.ip || "127.0.0.1";
      this.cookies = new Map();
      this.geo = init?.geo;
      this._body = init?.body ?? null;
    }

    async json() {
      if (typeof this._body === "string") {
        return JSON.parse(this._body); // throws on invalid JSON
      }
      return this._body;
    }

    async text() {
      return typeof this._body === "string"
        ? this._body
        : JSON.stringify(this._body);
    }
  }

  class MockNextResponse {
    static json(body: any, init?: any) {
      const headers: Record<string, string> = {
        "content-type": "application/json",
        ...(init?.headers || {}),
      };
      return new globalThis.Response(JSON.stringify(body), {
        status: init?.status || 200,
        headers,
      });
    }
    static redirect(url: string | URL, status = 307) {
      return new globalThis.Response(null, {
        status,
        headers: { location: url.toString() },
      });
    }
    static next() {
      return new globalThis.Response(null, { status: 200 });
    }
  }

  return {
    NextRequest: MockNextRequest,
    NextResponse: MockNextResponse,
  };
});

// Mock environment variables
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-key";
process.env.NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL = "http://localhost:3000";

// Global test setup
beforeAll(() => {
  // Mock console methods if needed
});

afterEach(() => {
  jest.clearAllMocks();
});

// Mock next/navigation
jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    forward: jest.fn(),
    refresh: jest.fn(),
  }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

// Mock next/cache
jest.mock("next/cache", () => ({
  revalidateTag: jest.fn(),
  revalidatePath: jest.fn(),
  unstable_cache: (fn: any) => fn,
}));

// Mock Supabase
jest.mock("@/lib/supabase/client", () => ({
  createClient: jest.fn(() => ({
    auth: {
      getSession: jest.fn(),
      getUser: jest.fn(),
    },
    from: jest.fn(() => ({
      select: jest.fn().mockReturnThis(),
      insert: jest.fn().mockReturnThis(),
      update: jest.fn().mockReturnThis(),
      delete: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      data: [],
      error: null,
    })),
  })),
}));

jest.mock("@/lib/supabase/server", () => ({
  createClient: jest.fn(() => ({
    auth: {
      getSession: jest.fn(),
      getUser: jest.fn(),
    },
    from: jest.fn(() => ({
      select: jest.fn().mockReturnThis(),
      insert: jest.fn().mockReturnThis(),
      update: jest.fn().mockReturnThis(),
      delete: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      data: [],
      error: null,
    })),
  })),
}));
