/** @jest-environment node */

import { validateStorageTarget } from "../../scripts/verify-storage-target";

describe("production storage target guard", () => {
  const validTarget = {
    endpoint: "https://branch.storage.example.test",
    bucket: "campusconnect-files",
    expectedHost: "branch.storage.example.test",
    expectedBucket: "campusconnect-files",
  };

  it("accepts the independently expected endpoint host and bucket", () => {
    expect(() => validateStorageTarget(validTarget)).not.toThrow();
  });

  it("rejects a host mismatch", () => {
    expect(() =>
      validateStorageTarget({
        ...validTarget,
        expectedHost: "another.storage.example.test",
      }),
    ).toThrow("STORAGE_TARGET_MISMATCH");
  });

  it("rejects a bucket mismatch", () => {
    expect(() =>
      validateStorageTarget({
        ...validTarget,
        expectedBucket: "another-bucket",
      }),
    ).toThrow("STORAGE_TARGET_MISMATCH");
  });

  it("fails closed when the expected target is missing or malformed", () => {
    expect(() =>
      validateStorageTarget({ ...validTarget, expectedHost: "" }),
    ).toThrow("STORAGE_TARGET_EXPECTATION_MISSING");
    expect(() =>
      validateStorageTarget({ ...validTarget, endpoint: "not-a-url" }),
    ).toThrow("STORAGE_ENDPOINT_INVALID");
  });
});
