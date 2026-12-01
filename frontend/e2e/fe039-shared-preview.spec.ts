import { expect, test } from "@playwright/test";
import { annotationFixture, frameDetailFixture } from "../src/test/fixtures";
import { ApiHarness } from "./apiHarness";

for (const width of [375, 768, 1440]) {
  for (const route of ["/profiles?profile=profile-1", "/run", "/annotations/run-1"]) {
    test(`shared preview ${route} at ${width}px`, async ({ page }) => {
      await new ApiHarness({ phase: "review" }).install(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(route);
      const preview = page.locator(".df-workspace-preview");
      const image = preview.locator(".df-region-overlay");
      await expect(image).toBeVisible();
      await expect(preview.getByLabel("Canvas zoom")).toBeVisible();
      const geometry = await preview.evaluate((element) => {
        const style = getComputedStyle(element);
        const frame = element.querySelector(".df-region-overlay")!.getBoundingClientRect();
        const toolbar = element.querySelector(".df-region-overlay__toolbar")!.getBoundingClientRect();
        return {
          padding: style.padding,
          radius: style.borderRadius,
          toolbarBelow: toolbar.top >= frame.bottom - 1,
          noOverflow: document.documentElement.scrollWidth <= window.innerWidth,
        };
      });
      expect(geometry).toEqual({ padding: "12px", radius: "10px", toolbarBelow: true, noOverflow: true });
    });
  }
}

test("frozen nested box stays inspectable and popup agrees with the actual mouse selection", async ({ page }) => {
  await new ApiHarness({ phase: "review" }).install(page);
  await page.route("**/api/v1/frames/frame-1", (route) => route.fulfill({ json: frameDetailFixture({
    review_status: "accepted",
    annotations: [
      annotationFixture({ id: "small", x: 200, y: 200, width: 40, height: 30 }),
      annotationFixture({ id: "large", x: 100, y: 100, width: 500, height: 400, source: "manual", confidence: null }),
    ],
  }) }));
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/") && request.method() !== "GET") writes.push(request.method());
  });
  await page.goto("/annotations/run-1");
  const small = page.locator('[data-overlay-shape-id="small"]');
  await expect(small).toBeVisible();
  await expect(page.locator(".df-region-overlay__zoom-stage")).toHaveAttribute("data-placed", "true");
  const rect = await small.locator(".df-region-overlay__shape-fill").boundingBox();
  if (rect === null) throw new Error("Missing box geometry");
  await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await expect(small).toHaveAttribute("aria-selected", "true");
  await expect(small).toBeFocused();
  await expect(page.locator('[data-overlay-label-for="small"]')).toBeVisible();
  await page.keyboard.press("Delete");
  expect(writes).toEqual([]);
  await expect(page.getByText("Read-only frame. Annotation details are shown below the image.")).toBeVisible();
});
