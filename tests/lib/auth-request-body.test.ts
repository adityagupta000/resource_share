/** @jest-environment node */

import {
  AUTH_REQUEST_BODY_LIMIT_BYTES,
  readAuthJson,
} from "@/lib/auth/request-body";

function streamedRequest(
  chunks: Uint8Array[],
  headers: HeadersInit = { "content-type": "application/json" },
) {
  let nextChunk = 0;
  let deliveredChunks = 0;
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const chunk = chunks[nextChunk++];
        if (chunk) {
          deliveredChunks += 1;
          controller.enqueue(chunk);
        } else {
          controller.close();
        }
      },
      cancel() {
        cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  const init: RequestInit & { duplex: "half" } = {
    method: "POST",
    headers,
    body,
    duplex: "half",
  };
  const request = new Request("http://localhost/api/auth/test", init);

  return {
    request,
    get deliveredChunks() {
      return deliveredChunks;
    },
    get cancelled() {
      return cancelled;
    },
  };
}

describe("bounded authentication request bodies", () => {
  it("rejects empty and malformed JSON bodies with HTTP 400", async () => {
    const emptyBody = new Request("http://localhost/api/auth/test", {
      method: "POST",
    });
    const malformedBody = new Request("http://localhost/api/auth/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    });

    await expect(readAuthJson(emptyBody)).rejects.toMatchObject({ status: 400 });
    await expect(readAuthJson(malformedBody)).rejects.toMatchObject({
      status: 400,
    });
  });

  it("accepts a valid JSON body exactly at the 64 KiB boundary", async () => {
    const json = '{"ok":true}';
    const body = json + " ".repeat(AUTH_REQUEST_BODY_LIMIT_BYTES - json.length);
    const request = new Request("http://localhost/api/auth/test", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": String(new TextEncoder().encode(body).byteLength),
      },
      body,
    });

    await expect(readAuthJson(request)).resolves.toEqual({ ok: true });
  });

  it("rejects a declared oversized body before reading it", async () => {
    const body = streamedRequest([new Uint8Array([123])], {
      "content-type": "application/json",
      "content-length": String(AUTH_REQUEST_BODY_LIMIT_BYTES + 1),
    });

    await expect(readAuthJson(body.request)).rejects.toMatchObject({
      name: "AuthRequestBodyError",
      status: 413,
    });
    expect(body.deliveredChunks).toBe(0);
    expect(body.cancelled).toBe(false);
  });

  it("cancels a streamed body when actual bytes exceed the limit", async () => {
    const body = streamedRequest([
      new Uint8Array(AUTH_REQUEST_BODY_LIMIT_BYTES),
      new Uint8Array([123]),
      new Uint8Array([34]),
    ]);

    await expect(readAuthJson(body.request)).rejects.toMatchObject({
      status: 413,
    });
    expect(body.cancelled).toBe(true);
    expect(body.deliveredChunks).toBe(2);
  });
});
