import { webcrypto } from "node:crypto";

function encode(value: string): string {
  return Buffer.from(value).toString("base64url");
}

function decode(value: string): string {
  return Buffer.from(value, "base64url").toString("utf8");
}

export class SignJWT {
  private claims: Record<string, unknown>;
  private header: Record<string, unknown> = {};

  constructor(claims: Record<string, unknown>) {
    this.claims = { ...claims };
  }

  setProtectedHeader(header: Record<string, unknown>): this {
    this.header = header;
    return this;
  }

  setSubject(subject: string): this {
    this.claims.sub = subject;
    return this;
  }

  setJti(jti: string): this {
    this.claims.jti = jti;
    return this;
  }

  setIssuedAt(): this {
    this.claims.iat = Math.floor(Date.now() / 1000);
    return this;
  }

  setExpirationTime(expiration: string | number): this {
    if (typeof expiration === "number") {
      this.claims.exp = expiration;
    } else if (/^\d+s$/.test(expiration)) {
      this.claims.exp =
        Math.floor(Date.now() / 1000) + Number(expiration.slice(0, -1));
    } else if (/^\d+m$/.test(expiration)) {
      this.claims.exp =
        Math.floor(Date.now() / 1000) + Number(expiration.slice(0, -1)) * 60;
    } else if (/^\d+h$/.test(expiration)) {
      this.claims.exp =
        Math.floor(Date.now() / 1000) + Number(expiration.slice(0, -1)) * 3600;
    } else if (/^\d+d$/.test(expiration)) {
      this.claims.exp =
        Math.floor(Date.now() / 1000) +
        Number(expiration.slice(0, -1)) * 86400;
    }
    return this;
  }

  async sign(secret: Uint8Array): Promise<string> {
    const header = encode(JSON.stringify({ ...this.header, typ: "JWT" }));
    const payload = encode(JSON.stringify(this.claims));
    const signingInput = `${header}.${payload}`;
    const key = await webcrypto.subtle.importKey(
      "raw",
      secret,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const signature = await webcrypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(signingInput),
    );
    return `${signingInput}.${Buffer.from(signature).toString("base64url")}`;
  }
}

export async function jwtVerify(
  token: string,
  secret: Uint8Array,
  options?: { algorithms?: string[] },
): Promise<{ payload: Record<string, unknown> }> {
  const segments = token.split(".");
  if (segments.length !== 3) {
    throw new Error("Invalid JWT");
  }
  const header = JSON.parse(decode(segments[0])) as { alg?: string };
  if (options?.algorithms && !options.algorithms.includes(header.alg || "")) {
    throw new Error("Unsupported algorithm");
  }
  const payload = JSON.parse(decode(segments[1])) as Record<string, unknown>;
  if (typeof payload.exp === "number" && payload.exp <= Date.now() / 1000) {
    throw new Error("JWT expired");
  }
  const signingInput = `${segments[0]}.${segments[1]}`;
  const key = await webcrypto.subtle.importKey(
    "raw",
    secret,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const valid = await webcrypto.subtle.verify(
    "HMAC",
    key,
    Buffer.from(segments[2], "base64url"),
    new TextEncoder().encode(signingInput),
  );
  if (!valid) {
    throw new Error("Invalid signature");
  }
  return { payload };
}
