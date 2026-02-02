import {
  validateUUID,
  AuthorizationError,
  ResourceNotFoundError,
} from "@/lib/authorization";

describe("Authorization Utils", () => {
  describe("validateUUID", () => {
    it("should validate a correct UUID", () => {
      const validUUID = "123e4567-e89b-12d3-a456-426614174000";
      expect(() => validateUUID(validUUID)).not.toThrow();
    });

    it("should reject an invalid UUID format", () => {
      const invalidUUID = "not-a-uuid";
      expect(() => validateUUID(invalidUUID)).toThrow(AuthorizationError);
    });

    it("should reject empty strings", () => {
      expect(() => validateUUID("")).toThrow(AuthorizationError);
    });

    it("should be case-insensitive", () => {
      const upperCaseUUID = "123E4567-E89B-12D3-A456-426614174000";
      expect(() => validateUUID(upperCaseUUID)).not.toThrow();
    });

    it("should validate standard UUID format", () => {
      const uuids = [
        "550e8400-e29b-41d4-a716-446655440000",
        "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
      ];
      uuids.forEach((uuid) => {
        expect(() => validateUUID(uuid)).not.toThrow();
      });
    });
  });

  describe("Error Classes", () => {
    it("should create AuthorizationError with default message", () => {
      const error = new AuthorizationError();
      expect(error.message).toBe("Access denied");
      expect(error.name).toBe("AuthorizationError");
      expect(error instanceof Error).toBe(true);
    });

    it("should create AuthorizationError with custom message", () => {
      const error = new AuthorizationError("Custom message");
      expect(error.message).toBe("Custom message");
    });

    it("should create ResourceNotFoundError", () => {
      const error = new ResourceNotFoundError();
      expect(error.message).toBe("Resource not found");
      expect(error.name).toBe("ResourceNotFoundError");
    });

    it("should create ResourceNotFoundError with custom message", () => {
      const error = new ResourceNotFoundError("Custom not found message");
      expect(error.message).toBe("Custom not found message");
    });
  });
});
