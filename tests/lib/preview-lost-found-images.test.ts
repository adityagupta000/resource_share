import {
  getPreviewLostItemImageReference,
  previewLostItemImagePaths,
  previewLostItems,
} from "@/lib/preview/fixtures";

describe("preview Lost & Found images", () => {
  it("maps only the sample bottle and calculator to bundled image paths", () => {
    expect(
      previewLostItems.map(({ title, item_image_url }) => [
        title,
        item_image_url,
      ]),
    ).toEqual([
      ["Blue water bottle", previewLostItemImagePaths.bottle],
      ["Found calculator", previewLostItemImagePaths.calculator],
    ]);
  });

  it.each([
    previewLostItemImagePaths.bottle,
    previewLostItemImagePaths.calculator,
  ])("allows the bundled preview path %s", (path) => {
    expect(getPreviewLostItemImageReference(path)).toBe(path);
  });

  it.each([
    "/demo/other.svg",
    "/api/files/00000000-0000-4000-8000-000000000001",
    "https://unrelated.example/image.svg",
    null,
  ])("rejects non-preview paths: %s", (path) => {
    expect(getPreviewLostItemImageReference(path)).toBeNull();
  });
});
