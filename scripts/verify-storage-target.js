#!/usr/bin/env node

"use strict";

function validateStorageTarget({
  endpoint,
  bucket,
  expectedHost,
  expectedBucket,
}) {
  if (!expectedHost || !expectedBucket) {
    throw new Error("STORAGE_TARGET_EXPECTATION_MISSING");
  }

  let endpointHost;
  try {
    endpointHost = new URL(endpoint).hostname;
  } catch {
    throw new Error("STORAGE_ENDPOINT_INVALID");
  }

  if (endpointHost !== expectedHost || bucket !== expectedBucket) {
    throw new Error("STORAGE_TARGET_MISMATCH");
  }
}

function main() {
  validateStorageTarget({
    endpoint: process.env.S3_ENDPOINT,
    bucket: process.env.S3_BUCKET,
    expectedHost: process.env.EXPECTED_S3_ENDPOINT_HOST,
    expectedBucket: process.env.EXPECTED_S3_BUCKET,
  });
  console.log("Verified the configured production storage target.");
}

module.exports = { validateStorageTarget };

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "STORAGE_TARGET_CHECK_FAILED",
    );
    process.exitCode = 1;
  }
}
