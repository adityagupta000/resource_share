import "@testing-library/jest-dom";
import { TextDecoder, TextEncoder } from "node:util";

if (typeof globalThis.TextEncoder === "undefined") {
  globalThis.TextEncoder = TextEncoder as typeof globalThis.TextEncoder;
}
if (typeof globalThis.TextDecoder === "undefined") {
  globalThis.TextDecoder = TextDecoder as typeof globalThis.TextDecoder;
}

// ============================================
// Polyfill Web APIs not available in jsdom
// ============================================
if (typeof window !== "undefined") {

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
  }

// Request polyfill
if (typeof globalThis.Request === "undefined") {
  globalThis.Request = class Request {
    private _url: string;
    get url(): string {
      return this._url;
    }
    method: string;
    headers: InstanceType<typeof Headers>;
    body: any;
    constructor(input: string | URL | Request, init?: any) {
      this._url =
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
    static json(body: any, init?: any) {
      const headers = new (globalThis.Headers as any)(init?.headers || {});
      headers.set("content-type", "application/json");
      return new (globalThis.Response as any)(JSON.stringify(body), {
        status: init?.status || 200,
        headers,
      });
    }
    static redirect(url: string | URL, status = 307) {
      return new (globalThis.Response as any)(null, {
        status,
        headers: { location: url.toString() },
      });
    }
    static next() {
      return new (globalThis.Response as any)(null, { status: 200 });
    }
  } as any;
}

// Mock environment variables
process.env.NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL = "http://localhost:3000";

// Global test setup
beforeAll(() => {
  // Mock console methods if needed
});

afterEach(() => {
  jest.clearAllMocks();
});
