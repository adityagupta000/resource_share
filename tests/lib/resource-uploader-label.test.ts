import { getUploaderDisplayName } from "@/lib/resources/uploader-label";

describe("getUploaderDisplayName", () => {
  it("labels resources whose uploader account was deleted as Past user", () => {
    expect(getUploaderDisplayName(null, "Old profile name")).toBe("Past user");
  });

  it("uses the current profile name for an existing uploader", () => {
    expect(getUploaderDisplayName("user-id", "Campus member")).toBe(
      "Campus member",
    );
  });
});
