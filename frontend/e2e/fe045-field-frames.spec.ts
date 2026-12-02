import { expect, test, type Locator, type Page } from "@playwright/test";
import { ApiHarness } from "./apiHarness";

/*
 * FE-045 — the search fields of Setup (profile search) and Run Setup (Source
 * file, Profile) carry the Review picker frame: the same outline and surface
 * at rest, and the focus ring inside the border when focused.
 */
type Frame = Record<"border" | "background" | "radius" | "outline", string>;

async function frameOf(control: Locator): Promise<Frame> {
  return control.evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      background: style.backgroundColor,
      border: `${style.borderTopWidth} ${style.borderTopStyle} ${style.borderTopColor}`,
      outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineOffset}`,
      radius: style.borderTopLeftRadius,
    };
  });
}

/** Rest and focus frames of the picker field labelled `label`. */
async function framesOf(page: Page, label: string): Promise<{ focused: Frame; rest: Frame }> {
  const input = page.getByLabel(label, { exact: true });
  await expect(input).toBeVisible();
  const control = page.locator(".df-grouped-options__control").filter({ has: input });
  await page.mouse.move(0, 0);
  const rest = await frameOf(control);
  await input.focus();
  await page.mouse.move(0, 0);
  const focused = await frameOf(control);
  await page.keyboard.press("Escape");
  return { focused, rest };
}

test("Setup and Run Setup search fields have the Review picker frame", async ({ page }) => {
  await new ApiHarness({ phase: "review" }).install(page);
  await page.setViewportSize({ width: 1440, height: 1000 });

  await page.goto("/annotations/run-1");
  const review = await framesOf(page, "Filter classes");
  expect(review.focused.outline.endsWith(" -2px")).toBe(true);

  await page.goto("/run");
  for (const label of ["Source file", "Profile"]) {
    expect(await framesOf(page, label), label).toEqual(review);
  }

  await page.goto("/profiles?profile=profile-1");
  expect(await framesOf(page, "Search profile")).toEqual(review);
});
