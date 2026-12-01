import { within } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";

type User = ReturnType<typeof userEvent.setup>;

/**
 * FE-038: the class picker of the Box panel is closed until the operator opens
 * it, and its groups (Custom, Numbers, ...) start folded. Tests that pick a
 * class open the field and unfold the groups first, as a person does.
 */
export async function openClassGroups(user: User, scope: HTMLElement = document.body): Promise<void> {
  const field = within(scope).getByRole("combobox", { name: "Class" });
  if (field.getAttribute("aria-expanded") !== "true") {
    await user.click(field);
  }
  for (const group of within(scope).queryAllByRole("button", { name: /^Expand group / })) {
    await user.click(group);
  }
}

/** FE-041: the row of the box's own class ends in "current". */
export function classOptionName(name: string): RegExp {
  return new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( current)?$`);
}

export async function classOption(
  user: User,
  scope: HTMLElement,
  name: string | RegExp,
): Promise<HTMLElement> {
  await openClassGroups(user, scope);
  return within(scope).getByRole("option", {
    name: typeof name === "string" ? classOptionName(name) : name,
  });
}
