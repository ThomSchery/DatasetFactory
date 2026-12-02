import { expect, test, type Page } from "@playwright/test";
import { profileFixture } from "../src/test/fixtures";
import { ApiHarness } from "./apiHarness";

/*
 * FE-041 — Option B with the filter in the field: Repeat Previous and Box use
 * one picker field (search glyph, the list opening under it, marks in a column
 * at the end of the row), one note line and one full-width action.
 */
const categories = [
  { id: "category-1", kind: "character" as const, name: "7" },
  { id: "health", kind: "game" as const, name: "health & armour" },
  { id: "timer", kind: "game" as const, name: "timer" },
  { id: "slash", kind: "character" as const, name: "/" },
];

const shots = process.env.FE041_SHOTS;

async function shoot(page: Page, name: string): Promise<void> {
  if (shots === undefined) return;
  await page
    .locator(".df-review-workspace__side-column")
    .screenshot({ path: `${shots}/${name}.png`, animations: "disabled" });
}

test.beforeEach(async ({ page }) => {
  const api = new ApiHarness({ phase: "review" });
  api.previousClasses = {
    classes: categories.map((category) => ({ category_id: category.id, count: 1 })),
    previous_frame_id: "frame-0",
    previous_frame_index: 16,
  };
  await api.install(page);
  await page.route("**/api/v1/profiles/profile-1", (route) => route.fulfill({ json: profileFixture({ categories }) }));
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto("/annotations/run-1");
});

test("Repeat Previous: a summary field that filters, marks at the end, a scoped action", async ({ page }) => {
  const repeat = page.getByRole("region", { name: "Repeat Previous", exact: true });
  const field = repeat.getByLabel("Filter classes", { exact: true });
  await expect(field).toHaveAttribute("placeholder", "Search");
  await expect(repeat.getByRole("button", { name: /^Repeat on this frame/ })).toBeDisabled();
  const undo = page.getByRole("button", { name: "Undo canvas edit" });
  await expect(undo).toBeDisabled();
  await expect(undo.locator("svg")).toHaveAttribute("data-icon", "reset");
  await expect(page.getByRole("button", { name: "Reset view" }).locator("svg")).toHaveAttribute("data-icon", "fit-view");
  await expect(repeat.getByText("from frame", { exact: false })).toBeVisible();
  await expect(repeat.getByRole("button", { name: /^Repeat on this frame/ })).toBeVisible();
  await shoot(page, "repeat-closed");

  await field.fill("tim");
  const list = repeat.getByRole("group", { name: "Classes of the previous frame and their counts" });
  await expect(list.getByRole("checkbox", { name: "timer 1" })).toBeVisible();
  await expect(list.getByRole("checkbox", { name: "7 1" })).toHaveCount(0);
  await expect(list.locator("mark")).toHaveText("tim");
  // The mark sits after the count, at the end of the row.
  const row = list.getByRole("checkbox", { name: "timer 1" });
  const detail = await row.locator(".df-grouped-options__detail").boundingBox();
  const mark = await row.locator(".df-grouped-options__mark").boundingBox();
  expect(mark!.x).toBeGreaterThan(detail!.x + detail!.width - 1);
  // …in the same column as the group's own checkbox.
  const groupMark = await list
    .getByRole("checkbox", { name: "Custom" })
    .locator(".df-grouped-options__mark")
    .boundingBox();
  expect(Math.abs(groupMark!.x - mark!.x)).toBeLessThanOrEqual(1);
  await shoot(page, "repeat-filtered");

  await repeat.getByRole("button", { name: "Clear the filter" }).click();
  await expect(field).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();

  await repeat.getByRole("button", { name: "All pending", exact: true }).click();
  await expect(repeat.getByRole("button", { name: /^Repeat on pending frames/ })).toBeVisible();
});

test("Box: Delete in the header, radios with the current class, Change class names the target", async ({ page }) => {
  await page.getByRole("button", { name: "Class 7, 1 annotations", exact: true }).click();
  const box = page.getByRole("region", { name: "Box", exact: true });
  await expect(box.locator(".df-panel__header").getByRole("button", { name: "Delete" })).toBeVisible();
  await shoot(page, "box-closed");

  const field = box.getByRole("combobox", { name: "Class" });
  await field.click();
  // The closed field already reads "7"; typing over it is what starts a search.
  await field.fill("");
  await field.pressSequentially("7");
  const list = box.getByRole("listbox", { name: "Profile classes" });
  const current = list.getByRole("option", { name: "7 current" });
  await expect(current).toBeVisible();
  await expect(current.locator('[data-icon="radio-selected"]')).toHaveCount(1);
  await shoot(page, "box-filtered");

  await field.fill("tim");
  await list.getByRole("option", { name: "timer" }).click();
  const action = box.getByRole("button", { name: /^Change class to timer: assign another class to this box$/ });
  await expect(action).toBeVisible();
  const panel = await box.boundingBox();
  const bounds = await action.boundingBox();
  // One full-width action, like Repeat.
  expect(bounds!.width).toBeGreaterThan(panel!.width - 40);
  await shoot(page, "box-picked");
});
