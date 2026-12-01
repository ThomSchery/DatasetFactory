import { expect, test } from "@playwright/test";
import { profileFixture } from "../src/test/fixtures";
import { ApiHarness } from "./apiHarness";

const categories = [
  { id: "category-1", kind: "character" as const, name: "7" },
  { id: "health", kind: "game" as const, name: "health & armour" },
  { id: "slash", kind: "character" as const, name: "/" },
];

test.beforeEach(async ({ page }) => {
  const api = new ApiHarness({ phase: "review" });
  api.previousClasses = {
    classes: categories.map((category) => ({ category_id: category.id, count: 1 })),
    previous_frame_id: "frame-0",
    previous_frame_index: 16,
  };
  await api.install(page);
  await page.route("**/api/v1/profiles/profile-1", (route) => route.fulfill({ json: profileFixture({ categories }) }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/annotations/run-1");
});

test("Repeat group names remain readable beside compact disclosure buttons", async ({ page }) => {
  const repeat = page.getByRole("region", { name: "Repeat Previous", exact: true });
  // FE-041: the list opens under the Repeat field on demand.
  await repeat.getByRole("button", { name: "Expand list Classes of the previous frame and their counts" }).click();
  await expect(repeat.locator(".df-collapsible-group__header")).toHaveCount(3);
  for (const header of await repeat.locator(".df-collapsible-group__header").all()) {
    const label = header.locator(".df-grouped-options__label");
    await expect(label).toBeVisible();
    const labelRect = await label.boundingBox();
    expect(labelRect!.width).toBeGreaterThan(30);
    const disclosure = header.getByRole("button");
    expect((await disclosure.boundingBox())!.width).toBe(32);
    await disclosure.click();
    await expect(label).toBeVisible();
  }
});

test("docked Box grows around its bounded picker instead of clipping it inside another scroll area", async ({ page }) => {
  await page.getByRole("button", { name: "Class 7, 1 annotations", exact: true }).click();
  const box = page.getByRole("region", { name: "Box", exact: true });
  await box.getByRole("button", { name: "Expand list Profile classes", exact: true }).click();
  const editor = box.locator(".df-annotation-popover");
  const style = await editor.evaluate((element) => ({
    overflow: getComputedStyle(element).overflowY,
    maxHeight: getComputedStyle(element).maxHeight,
  }));
  expect(style).toEqual({ overflow: "visible", maxHeight: "none" });
  const list = box.getByRole("listbox", { name: "Profile classes", exact: true });
  await expect(list).toBeVisible();
  expect(await list.evaluate((element) => getComputedStyle(element).overflowY)).toBe("auto");
  const action = box.getByRole("button", { name: /^Change class( to .+)?: assign another class to this box$/, exact: true });
  await action.scrollIntoViewIfNeeded();
  await expect(action).toBeVisible();
  const bounds = await action.boundingBox();
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(900);
});
