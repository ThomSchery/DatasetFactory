import { expect, test, type Locator, type Page } from "@playwright/test";
import { profileFixture } from "../src/test/fixtures";
import { ApiHarness } from "./apiHarness";

/*
 * FE-042 — the class groups (Custom, Numbers, Letters, Symbols) look the same
 * in Repeat Previous (multiple choice) and Box (single choice): the same
 * group label, the same x for group names and for options, one row height.
 */
const categories = [
  { id: "category-1", kind: "character" as const, name: "7" },
  { id: "health", kind: "game" as const, name: "health & armour" },
  { id: "timer", kind: "game" as const, name: "timer" },
  { id: "slash", kind: "character" as const, name: "/" },
];

const shots = process.env.FE041_SHOTS;

test.beforeEach(async ({ page }) => {
  const api = new ApiHarness({ phase: "review" });
  api.previousClasses = {
    classes: categories.map((category) => ({ category_id: category.id, count: 1 })),
    previous_frame_id: "frame-0",
    previous_frame_index: 16,
  };
  await api.install(page);
  await page.route("**/api/v1/profiles/profile-1", (route) => route.fulfill({ json: profileFixture({ categories }) }));
  await page.setViewportSize({ width: 1440, height: 1400 });
  await page.goto("/annotations/run-1");
});

/** Left edge of the first text in an element, relative to `origin`. */
async function textLeft(element: Locator, origin: Locator): Promise<number> {
  const base = (await origin.boundingBox())!.x;
  const x = await element.evaluate((node) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let text = walker.nextNode();
    while (text !== null && (text.textContent ?? "").trim() === "") text = walker.nextNode();
    if (text === null) throw new Error("no text");
    const range = document.createRange();
    range.selectNodeContents(text);
    return range.getBoundingClientRect().left;
  });
  return x - base;
}

async function styleOf(element: Locator): Promise<{ color: string; weight: string; size: string }> {
  return element.evaluate((node) => {
    const style = getComputedStyle(node);
    return { color: style.color, size: style.fontSize, weight: style.fontWeight };
  });
}

async function openBoth(page: Page): Promise<{ boxList: Locator; repeatList: Locator }> {
  // Box first: the Repeat list closes when focus leaves it, Box keeps its own.
  await page.getByRole("button", { name: "Class 7, 1 annotations", exact: true }).click();
  const box = page.getByRole("region", { name: "Box", exact: true });
  await box.getByRole("button", { name: "Expand list Profile classes" }).click();
  const boxList = box.getByRole("listbox", { name: "Profile classes" });
  // The whole header opens a Box group, not only the chevron.
  await boxList
    .locator(".df-collapsible-group__header", { hasText: "Custom" })
    .click({ position: { x: 120, y: 17 } });
  await expect(boxList.getByRole("button", { name: "Collapse group Custom" })).toBeVisible();
  const folded = boxList.getByRole("button", { name: /^Expand group / });
  while ((await folded.count()) > 0) {
    await folded.first().click();
  }

  const repeat = page.getByRole("region", { name: "Repeat Previous", exact: true });
  await repeat.getByRole("button", { name: "Expand list Classes of the previous frame and their counts" }).click();
  // FE-043: Repeat groups start folded, as in Box.
  const foldedRepeat = repeat.getByRole("button", { name: /^Expand group / });
  while ((await foldedRepeat.count()) > 0) {
    await foldedRepeat.first().click();
  }
  const repeatList = repeat.getByRole("group", { name: "Classes of the previous frame and their counts" });
  await expect(boxList).toBeVisible();
  return { boxList, repeatList };
}

test("Repeat Previous and Box draw their class groups alike", async ({ page }) => {
  const { boxList, repeatList } = await openBoth(page);
  if (shots !== undefined) {
    await page
      .locator(".df-review-workspace__side-column")
      .screenshot({ path: `${shots}/groups-both-open.png`, animations: "disabled" });
  }

  const repeatGroup = repeatList.locator(".df-collapsible-group").filter({ hasText: "Custom" }).first();
  const boxGroup = boxList.locator(".df-collapsible-group").filter({ hasText: "Custom" }).first();
  const repeatName = repeatGroup.locator(".df-grouped-options__row--group .df-grouped-options__label");
  const boxName = boxGroup.locator(".df-collapsible-group__title");

  // Group names: same x, same face.
  expect(Math.abs((await textLeft(repeatName, repeatList)) - (await textLeft(boxName, boxList)))).toBeLessThanOrEqual(1);
  expect(await styleOf(repeatName)).toEqual(await styleOf(boxName));

  // Options: same x, under the group name.
  const repeatOption = repeatGroup.getByRole("checkbox", { name: "timer 1" }).locator(".df-grouped-options__label");
  const boxOption = boxGroup.getByRole("option", { name: "timer" }).locator(".df-grouped-options__label");
  const repeatOptionX = await textLeft(repeatOption, repeatList);
  expect(Math.abs(repeatOptionX - (await textLeft(boxOption, boxList)))).toBeLessThanOrEqual(1);
  expect(Math.abs(repeatOptionX - (await textLeft(repeatName, repeatList)))).toBeLessThanOrEqual(1);

  // One row height for headers and options in both lists.
  const heights = await Promise.all([
    repeatGroup.locator(".df-collapsible-group__header").boundingBox(),
    boxGroup.locator(".df-collapsible-group__header").boundingBox(),
    repeatGroup.getByRole("checkbox", { name: "timer 1" }).boundingBox(),
    boxGroup.getByRole("option", { name: "timer" }).boundingBox(),
  ]);
  expect(heights.map((box) => Math.round(box!.height))).toEqual([35, 35, 35, 35]);
});

/*
 * FE-044 — the focused field keeps one frame with the same corners in both
 * panels: the focus ring is drawn inside the border, never 2 px outside it.
 */
test("Repeat Previous and Box fields have the same frame when focused", async ({ page }) => {
  const frameOf = (control: Locator) =>
    control.evaluate((node) => {
      const style = getComputedStyle(node);
      return {
        border: `${style.borderTopWidth} ${style.borderTopStyle} ${style.borderTopColor}`,
        outline: `${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}`,
        outlineOffset: style.outlineOffset,
        radius: `${style.borderTopLeftRadius} ${style.borderTopRightRadius} ${style.borderBottomLeftRadius} ${style.borderBottomRightRadius}`,
      };
    });

  await page.getByRole("button", { name: "Class 7, 1 annotations", exact: true }).click();
  const box = page.getByRole("region", { name: "Box", exact: true });
  await box.getByRole("combobox", { name: "Class" }).click();
  const boxFrame = await frameOf(box.locator(".df-grouped-options__control"));

  const repeat = page.getByRole("region", { name: "Repeat Previous", exact: true });
  await repeat.getByLabel("Filter classes", { exact: true }).click();
  const repeatFrame = await frameOf(repeat.locator(".df-grouped-options__control"));
  if (shots !== undefined) {
    await page
      .locator(".df-review-workspace__side-column")
      .screenshot({ path: `${shots}/fields-focused.png`, animations: "disabled" });
  }

  expect(repeatFrame).toEqual(boxFrame);
  expect(repeatFrame.outlineOffset.startsWith("-")).toBe(true);
});
