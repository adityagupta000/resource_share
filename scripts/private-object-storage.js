"use strict";

const { createHash } = require("node:crypto");
const path = require("node:path");
const { createWriteStream } = require("node:fs");
const { pipeline } = require("node:stream/promises");

const STORAGE_KEY_PATTERN =
  /^(resources|lost-items|profiles)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:-[0-9a-f]{16}-[a-z0-9._-]+)?\.[a-z0-9]{1,10}$/i;

let cachedClient;
let cachedClientFingerprint;

function getS3Sdk() {
  return require("@aws-sdk/client-s3");
}

function getPrivateStorageConfig(env = process.env) {
  const backend =
    env.UPLOAD_STORAGE_BACKEND ||
    (env.NODE_ENV === "production" || env.S3_ENDPOINT ? "s3" : "local");
  if (backend === "local") {
    return {
      backend,
      root: path.resolve(
        /*turbopackIgnore: true*/
        env.UPLOAD_STORAGE_DIR || path.join(process.cwd(), "data", "uploads"),
      ),
    };
  }
  if (backend !== "s3") {
    throw new Error("UPLOAD_STORAGE_BACKEND must be local or s3.");
  }

  const required = [
    "S3_ENDPOINT",
    "S3_REGION",
    "S3_BUCKET",
    "S3_ACCESS_KEY_ID",
    "S3_SECRET_ACCESS_KEY",
  ];
  const missing = required.filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(`S3 storage configuration is incomplete: ${missing.join(", ")}.`);
  }

  let endpoint;
  try {
    endpoint = new URL(env.S3_ENDPOINT);
  } catch {
    throw new Error("S3_ENDPOINT must be a valid HTTP(S) URL.");
  }
  if (
    !["https:", "http:"].includes(endpoint.protocol) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    (endpoint.protocol !== "https:" &&
      !["localhost", "127.0.0.1", "::1"].includes(endpoint.hostname))
  ) {
    throw new Error("S3_ENDPOINT must be a credential-free HTTPS endpoint.");
  }

  return {
    backend,
    endpoint: endpoint.origin,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    forcePathStyle: env.S3_FORCE_PATH_STYLE !== "false",
  };
}

function validateStorageKey(storageKey) {
  if (typeof storageKey !== "string" || !STORAGE_KEY_PATTERN.test(storageKey)) {
    throw new Error("Invalid private storage key");
  }
  return storageKey;
}

function createS3Client(config) {
  const { S3Client } = getS3Sdk();
  const fingerprint = createHash("sha256")
    .update(
      [
        config.endpoint,
        config.region,
        config.bucket,
        config.accessKeyId,
        config.secretAccessKey,
        String(config.forcePathStyle),
      ].join("\0"),
    )
    .digest("hex");
  if (cachedClient && cachedClientFingerprint === fingerprint) {
    return cachedClient;
  }
  if (cachedClient) {
    cachedClient.destroy();
  }
  cachedClient = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
  cachedClientFingerprint = fingerprint;
  return cachedClient;
}

function requireS3Config(config = getPrivateStorageConfig()) {
  if (!config || config.backend !== "s3") {
    throw new Error("S3 storage is not configured.");
  }
  return config;
}

async function putPrivateObject(storageKey, body, contentType, config) {
  validateStorageKey(storageKey);
  const storage = requireS3Config(config);
  const { PutObjectCommand } = getS3Sdk();
  await createS3Client(storage).send(
    new PutObjectCommand({
      Bucket: storage.bucket,
      Key: storageKey,
      Body: body,
      ContentType: contentType,
    }),
  );
}

async function getPrivateObject(storageKey, range, config) {
  validateStorageKey(storageKey);
  const storage = requireS3Config(config);
  const { GetObjectCommand } = getS3Sdk();
  return createS3Client(storage).send(
    new GetObjectCommand({
      Bucket: storage.bucket,
      Key: storageKey,
      ...(range ? { Range: range } : {}),
    }),
  );
}

async function deletePrivateObject(storageKey, config) {
  validateStorageKey(storageKey);
  const storage = requireS3Config(config);
  const { DeleteObjectCommand } = getS3Sdk();
  await createS3Client(storage).send(
    new DeleteObjectCommand({
      Bucket: storage.bucket,
      Key: storageKey,
    }),
  );
}

async function listPrivateObjects(config) {
  const storage = requireS3Config(config);
  const client = createS3Client(storage);
  const { ListObjectsV2Command } = getS3Sdk();
  const objects = [];
  let continuationToken;
  do {
    const page = await client.send(
      new ListObjectsV2Command({
        Bucket: storage.bucket,
        ContinuationToken: continuationToken,
      }),
    );
    for (const object of page.Contents || []) {
      if (object.Key && STORAGE_KEY_PATTERN.test(object.Key)) {
        objects.push(object.Key);
      }
    }
    continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (continuationToken);
  return objects;
}

async function downloadPrivateObjectToFile(storageKey, destination, config) {
  const result = await getPrivateObject(storageKey, undefined, config);
  if (!result.Body) {
    throw new Error("Private object response did not contain a body.");
  }
  await pipeline(result.Body, createWriteStream(destination, { flags: "wx" }));
}

module.exports = {
  deletePrivateObject,
  downloadPrivateObjectToFile,
  getPrivateObject,
  getPrivateStorageConfig,
  listPrivateObjects,
  putPrivateObject,
  validateStorageKey,
};
