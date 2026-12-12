import { NextResponse } from "next/server";

export const AUTH_REQUEST_BODY_LIMIT_BYTES = 64 * 1024;

export class AuthRequestBodyError extends Error {
  constructor(
    readonly status: 400 | 413,
    message: string,
  ) {
    super(message);
    this.name = "AuthRequestBodyError";
  }
}

function malformedBodyError() {
  return new AuthRequestBodyError(400, "Invalid or empty request body");
}

function oversizedBodyError() {
  return new AuthRequestBodyError(
    413,
    "Request body exceeds the 64 KiB limit",
  );
}

async function readBoundedAuthBody(request: Request): Promise<Uint8Array> {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const declaredLength = Number(contentLength);
    if (
      Number.isFinite(declaredLength) &&
      declaredLength > AUTH_REQUEST_BODY_LIMIT_BYTES
    ) {
      throw oversizedBodyError();
    }
  }

  const reader = request.body?.getReader();
  if (!reader) {
    throw malformedBodyError();
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      totalBytes += value.byteLength;
      if (totalBytes > AUTH_REQUEST_BODY_LIMIT_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw oversizedBodyError();
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof AuthRequestBodyError) {
      throw error;
    }
    throw malformedBodyError();
  } finally {
    reader.releaseLock();
  }

  if (totalBytes === 0) {
    throw malformedBodyError();
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function readAuthJson(request: Request): Promise<unknown> {
  const body = await readBoundedAuthBody(request);
  try {
    return JSON.parse(new TextDecoder().decode(body));
  } catch {
    throw malformedBodyError();
  }
}

export async function readAuthFormData(request: Request): Promise<FormData> {
  const body = await readBoundedAuthBody(request);
  const contentType = request.headers.get("content-type");
  if (!contentType) {
    throw malformedBodyError();
  }

  try {
    const boundedRequest = new Request(request.url, {
      method: "POST",
      headers: { "content-type": contentType },
      body: new TextDecoder().decode(body),
    });
    return await boundedRequest.formData();
  } catch {
    throw malformedBodyError();
  }
}

export function authRequestBodyErrorResponse(
  error: AuthRequestBodyError,
): NextResponse {
  return NextResponse.json({ error: error.message }, { status: error.status });
}
