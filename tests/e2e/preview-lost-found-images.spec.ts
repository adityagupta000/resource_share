import { expect, test } from "@playwright/test";

const sampleItems = [
  {
    id: "a5000000-0000-4000-8000-000000000001",
    title: "Blue water bottle",
    imagePath: "/demo/lost-and-found/bottle.png",
  },
  {
    id: "a5000000-0000-4000-8000-000000000002",
    title: "Found calculator",
    imagePath: "/demo/lost-and-found/calculator.png",
  },
] as const;

test("renders bundled Lost & Found images on cards and details across layouts and themes", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Student preview" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  for (const viewport of [
    { width: 375, height: 812 },
    { width: 1280, height: 900 },
  ]) {
    await page.setViewportSize(viewport);

    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator("html")).toHaveClass(
        new RegExp(colorScheme),
      );
      await page.goto("/lost-and-found");

      for (const item of sampleItems) {
        const card = page.locator(`a[href="/lost-and-found/${item.id}"]`);
        const cardImage = card.locator("img");
        await expect(card).toBeVisible();
        await expect(cardImage).toBeVisible();
        await expect(cardImage).toHaveAttribute("alt", item.title);
        const cardImageDetails = await cardImage.evaluate(
          (image: HTMLImageElement) => ({
            path: new URL(image.currentSrc).pathname,
            width: image.naturalWidth,
            height: image.naturalHeight,
            objectFit: getComputedStyle(image).objectFit,
          }),
        );
        expect(cardImageDetails).toMatchObject({
          path: item.imagePath,
          objectFit: "contain",
        });
        expect(cardImageDetails.width).toBeGreaterThan(0);
        expect(cardImageDetails.height).toBeGreaterThan(0);

        await page.goto(`/lost-and-found/${item.id}`);
        const detailImage = page.locator(`img[alt="${item.title}"]`);
        await expect(detailImage).toBeVisible();
        const detailImageDetails = await detailImage.evaluate(
          (image: HTMLImageElement) => ({
            path: new URL(image.currentSrc).pathname,
            width: image.naturalWidth,
            height: image.naturalHeight,
            hasContainClass: image.classList.contains("object-contain"),
          }),
        );
        expect(detailImageDetails).toMatchObject({
          path: item.imagePath,
          hasContainClass: true,
        });
        expect(detailImageDetails.width).toBeGreaterThan(0);
        expect(detailImageDetails.height).toBeGreaterThan(0);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        ).toBe(true);

        await page.goto("/lost-and-found");
      }

      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    }
  }
});
