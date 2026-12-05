import {
  emailAddressSchema,
  normalizeEmail,
} from "@/lib/auth/email-normalization";

describe("email normalization", () => {
  it("trims and lowercases without removing supported punctuation", () => {
    const emailWithPercent = "  Campus%id@Example.Test ";
    const emailWithoutPercent = "Campusid@Example.Test";
    const emailWithApostrophe = "Campus'id@Example.Test";

    expect(emailAddressSchema.safeParse(emailWithPercent).success).toBe(true);
    expect(emailAddressSchema.safeParse(emailWithoutPercent).success).toBe(
      true,
    );
    expect(emailAddressSchema.safeParse(emailWithApostrophe).success).toBe(
      true,
    );
    expect(normalizeEmail(emailWithPercent)).toBe("campus%id@example.test");
    expect(normalizeEmail(emailWithoutPercent)).toBe(
      "campusid@example.test",
    );
    expect(normalizeEmail(emailWithApostrophe)).toBe(
      "campus'id@example.test",
    );
  });

  it("rejects addresses the auth database schema cannot store", () => {
    expect(emailAddressSchema.safeParse("user!tag@example.test").success).toBe(false);
  });
});
