import {
  getFileIdFromReference,
  getPrivateFileReference,
} from "@/lib/private-file-reference";

const fileId = "00000000-0000-4000-8000-000000000001";
const privateReference = `/api/files/${fileId}`;

describe("private file references", () => {
  it("recognizes current private file routes", () => {
    expect(getPrivateFileReference(privateReference)).toBe(privateReference);
    expect(getFileIdFromReference(privateReference)).toBe(fileId);
  });

  it.each([
    "https://unrelated.example/avatar.png",
    "https://project.supabase.co/storage/v1/object/public/avatar.png",
    `/uploads/profiles/${fileId}/avatar.png`,
  ])("rejects non-current image references: %s", (reference) => {
    expect(getPrivateFileReference(reference)).toBeNull();
    expect(getFileIdFromReference(reference)).toBeNull();
  });
});
