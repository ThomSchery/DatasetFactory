import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { Annotation, Category, CategoryInput } from "../../api";
import { AnnotationPopover, type CategoryConflictRecovery } from "./AnnotationPopover";
import { classOption, openClassGroups } from "../../test/classPicker";

const annotation: Annotation = {
  category_id: "digit-7",
  confidence: 0.99,
  height: 20,
  id: "ann-1",
  observation_id: "obs-1",
  source: "ocr",
  status: "proposed",
  version: 1,
  width: 12,
  x: 10,
  y: 20,
};

const categories: Category[] = [
  { id: "digit-7", kind: "character", name: "7" },
  { id: "health", kind: "game", name: "Health" },
];

interface PopoverOverrides {
  annotation?: Annotation;
  categories?: Category[];
  categoryConflict?: CategoryConflictRecovery | null;
  categoryError?: string | null;
  draft?: boolean;
  hasUnsavedGeometry?: boolean;
  onCategoryChange?: (categoryId: string) => void;
  onClose?: () => void;
  onCreateCategory?: (category: CategoryInput) => void;
}

function renderPopover(overrides: PopoverOverrides = {}) {
  const onCategoryChange = overrides.onCategoryChange ?? vi.fn();
  const onClose = overrides.onClose ?? vi.fn();
  const onCreateCategory = overrides.onCreateCategory ?? vi.fn();
  const tree = (current: PopoverOverrides) => (
    <div>
      {/* The surface the popover floats over, in the shape the overlay gives
          it: a group per shape, carrying the id the popover matches on. */}
      <div data-testid="outside">
        <div data-overlay-shape-id={annotation.id}>
          <span data-testid="own-shape-fill" />
        </div>
        <div data-overlay-shape-id="ann-2" data-testid="other-shape" />
      </div>
      <AnnotationPopover
        annotation={current.annotation ?? annotation}
        busyKey={null}
        categories={current.categories ?? categories}
        categoryConflict={current.categoryConflict ?? null}
        categoryError={current.categoryError ?? null}
        disabled={false}
        draft={current.draft}
        hasUnsavedGeometry={current.hasUnsavedGeometry ?? false}
        onCategoryChange={onCategoryChange}
        onCategoryFilterChange={vi.fn()}
        onClose={onClose}
        onCreateCategory={onCreateCategory}
      />
    </div>
  );
  const view = render(tree(overrides));
  return {
    onCategoryChange,
    onClose,
    onCreateCategory,
    /** Re-renders with new props, the way an unsaved preview reaches the panel. */
    update: (next: PopoverOverrides) => {
      view.rerender(tree({ ...overrides, ...next }));
    },
  };
}

describe("AnnotationPopover", () => {
  it("leaves the class field closed and unfocused when an existing box is selected", () => {
    renderPopover();

    const field = screen.getByRole("combobox", { name: "Class" });
    expect(field).not.toHaveFocus();
    expect(field).toHaveAttribute("aria-expanded", "false");
  });

  it("opens the class field with the cursor in it for a freshly drawn box, groups folded", () => {
    renderPopover({ annotation: { ...annotation, category_id: "" }, draft: true });

    const field = screen.getByRole("combobox", { name: "Class" });
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute("aria-expanded", "true");
    for (const group of screen.getAllByRole("button", { name: /^Expand group / })) {
      expect(group).toHaveAttribute("aria-expanded", "false");
    }
  });

  it("opens with every class group folded, and a search still shows the matches", async () => {
    const user = userEvent.setup();
    renderPopover();
    const field = screen.getByRole("combobox", { name: "Class" });

    await user.click(field);
    expect(screen.getAllByRole("button", { name: /^Expand group / }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("option", { name: "Health" })).toBeNull();

    await user.type(field, "E");
    expect(screen.getByRole("option", { name: "Health" })).toBeVisible();
    // The Numbers group also contains "e", but its class "7" does not.
    expect(screen.getAllByRole("option")).toHaveLength(1);
  });

  it.each(["e", "E"])("can assign the exact %s class from case-insensitive results", async (letter) => {
    const user = userEvent.setup();
    const { onCategoryChange } = renderPopover({
      categories: [...categories, ...["e", "E"].map((name) => ({
        id: `letter-${name}`, kind: "character" as const, name,
      }))],
    });
    await user.type(screen.getByRole("combobox", { name: "Class" }), "e");
    await user.click(screen.getByRole("option", { name: letter }));
    await user.click(screen.getByRole("button", { name: /^Change class to/ }));
    expect(onCategoryChange).toHaveBeenCalledWith(`letter-${letter}`);
  });

  it("filters profile classes and saves the active result with Enter", async () => {
    const user = userEvent.setup();
    const { onCategoryChange } = renderPopover();
    const field = screen.getByRole("combobox", { name: "Class" });

    await user.clear(field);
    await user.type(field, "hea{Enter}");

    expect(onCategoryChange).toHaveBeenCalledWith("health");
  });

  it("closes on a pointerdown outside itself and saves nothing", async () => {
    const { onCategoryChange, onClose } = renderPopover();

    fireEvent.pointerDown(screen.getByTestId("outside"));

    expect(onClose).toHaveBeenCalledOnce();
    expect(onCategoryChange).not.toHaveBeenCalled();
  });

  it("abandons an unsaved geometry preview on the same outside pointerdown", () => {
    const { onClose } = renderPopover({ hasUnsavedGeometry: true });

    expect(screen.getByText("Unsaved")).toBeVisible();
    fireEvent.pointerDown(screen.getByTestId("outside"));

    expect(onClose).toHaveBeenCalledOnce();
  });

  it("stays open while the pointer works inside it", async () => {
    const user = userEvent.setup();
    const { onClose } = renderPopover();

    fireEvent.pointerDown(screen.getByRole("combobox", { name: "Class" }));
    fireEvent.pointerDown(await classOption(user, document.body, "Health"));

    expect(onClose).not.toHaveBeenCalled();
  });

  it("treats the bbox it edits as part of itself, so a drag on it is not a dismissal", () => {
    const { onClose } = renderPopover();

    fireEvent.pointerDown(screen.getByTestId("own-shape-fill"));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.pointerDown(screen.getByTestId("other-shape"));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("has no Escape hint and no Escape handler left", async () => {
    const user = userEvent.setup();
    const { onClose } = renderPopover();

    await user.type(screen.getByRole("combobox", { name: "Class" }), "{Escape}");
    await user.keyboard("{Escape}");

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText(/Esc/)).not.toBeInTheDocument();
  });

  it("offers an explicit create action while keeping filter Enter inert", async () => {
    const user = userEvent.setup();
    const { onCategoryChange, onCreateCategory } = renderPopover({
      annotation: { ...annotation, category_id: "" },
      draft: true,
    });
    const field = screen.getByRole("combobox", { name: "Class" });

    await user.type(field, "health and armour{Enter}");

    expect(screen.getByRole("status")).toHaveTextContent(
      "The profile has no such class. Create and assign it, or discard the box.",
    );
    expect(screen.getByRole("button", { name: "Save class" })).toBeDisabled();
    expect(onCategoryChange).not.toHaveBeenCalled();
    expect(onCreateCategory).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole("button", { name: "Create and assign class “health and armour”" }),
    );
    expect(onCreateCategory).toHaveBeenCalledWith({
      kind: "game",
      name: "health and armour",
    });
  });

  it("preserves a lowercase character and hides the action for an existing name", async () => {
    const user = userEvent.setup();
    renderPopover();
    const field = screen.getByRole("combobox", { name: "Class" });

    await user.type(field, "a");
    expect(
      screen.getByRole("button", { name: "Create and assign class “a”" }),
    ).toBeVisible();

    await user.clear(field);
    await user.type(field, "  hEaLtH  ");
    expect(
      screen.queryByRole("button", { name: /Create and assign class/ }),
    ).not.toBeInTheDocument();
  });

  it("preserves the filter value while showing a category error", async () => {
    const user = userEvent.setup();
    const { update } = renderPopover({
      annotation: { ...annotation, category_id: "" },
      draft: true,
    });
    const field = screen.getByRole("combobox", { name: "Class" });
    await user.type(field, "8");

    update({ categoryError: "The new class could not be saved." });

    expect(field).toHaveValue("8");
    expect(screen.getByRole("alert")).toHaveTextContent("The new class could not be saved.");
  });

  it("reveals and selects the backend-authoritative class after a name conflict", async () => {
    const user = userEvent.setup();
    const { onCategoryChange, update } = renderPopover();
    const field = screen.getByRole("combobox", { name: "Class" });
    await user.type(field, "s");

    update({
      categoryConflict: { category: { id: "health", name: "Health" }, kind: "identified" },
      categoryError: "Klasa już istnieje. Zapisz przypisanie.",
    });

    expect(field).toHaveValue("Health");
    expect((await classOption(user, document.body, "Health"))).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await user.click(screen.getByRole("button", { name: /^Change class( to .+)?: assign another class to this box$/ }));
    expect(onCategoryChange).toHaveBeenCalledWith("health");
  });

  it("claims no selection when the conflict winner stays unknown", async () => {
    const user = userEvent.setup();
    const { onCategoryChange, update } = renderPopover();
    const field = screen.getByRole("combobox", { name: "Class" });
    await user.type(field, "s");

    update({
      categoryConflict: { kind: "unidentified", rejectedName: "s" },
      categoryError: "A class with this name already exists in the profile.",
    });

    // Filter relaxed, so the class blocking the name is reachable at all.
    expect(field).toHaveValue("");
    await openClassGroups(user);
    for (const option of screen.getAllByRole("option")) {
      expect(option).toHaveAttribute("aria-selected", "false");
    }
    expect((await classOption(user, document.body, "Health"))).toBeVisible();
    expect((await classOption(user, document.body, "7"))).toBeVisible();
    expect(screen.getByRole("button", { name: /^Change class( to .+)?: assign another class to this box$/ })).toBeDisabled();
    expect(onCategoryChange).not.toHaveBeenCalled();

    await user.click((await classOption(user, document.body, "Health")));
    await user.click(screen.getByRole("button", { name: /^Change class( to .+)?: assign another class to this box$/ }));
    expect(onCategoryChange).toHaveBeenCalledWith("health");
  });

  it("keeps the create action away while the conflict winner is unknown", async () => {
    const user = userEvent.setup();
    const { update } = renderPopover();
    const field = screen.getByRole("combobox", { name: "Class" });
    await user.type(field, "s");
    expect(screen.getByRole("button", { name: "Create and assign class “s”" })).toBeVisible();

    update({ categoryConflict: { kind: "unidentified", rejectedName: "s" } });
    await user.type(field, "s");

    // This local test proves the name comparison in the popover. The integration
    // suite owns the parent wiring that keeps the rejection memory alive.
    expect(field).toHaveValue("s");
    expect(
      screen.queryByRole("button", { name: /Create and assign class/ }),
    ).not.toBeInTheDocument();

    await user.clear(field);
    await user.type(field, "Mana");
    expect(
      screen.getByRole("button", { name: "Create and assign class “Mana”" }),
    ).toBeVisible();

    await user.clear(field);
    await user.type(field, "s");
    expect(
      screen.queryByRole("button", { name: /Create and assign class/ }),
    ).not.toBeInTheDocument();
  });

  describe("without a geometry form", () => {
    function expectGeometryFormAbsent(): void {
      for (const name of ["x", "y", "width", "height"]) {
        expect(screen.queryByRole("spinbutton", { name })).not.toBeInTheDocument();
      }
      expect(screen.queryByText(/^x 10 · y 20/)).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Zapisz geometrię" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Przerysuj bbox" }),
      ).not.toBeInTheDocument();
    }

    it("does not render geometry controls for a saved annotation", () => {
      renderPopover();

      expectGeometryFormAbsent();
    });

    it("does not render geometry controls for a fresh draft", () => {
      renderPopover({ annotation: { ...annotation, category_id: "" }, draft: true });

      expectGeometryFormAbsent();
    });

    it("marks the geometry as unsaved and names the key that saves it", () => {
      const { update } = renderPopover({ hasUnsavedGeometry: true });

      const marker = screen.getByText(/The box move is not saved yet/);
      expect(marker).toBeVisible();
      expect(marker).toHaveTextContent("Enter");
      expect(screen.getByText("Unsaved")).toBeVisible();
      expectGeometryFormAbsent();

      update({ hasUnsavedGeometry: false });

      expect(
        screen.queryByText(/The box move is not saved yet/),
      ).not.toBeInTheDocument();
    });

    it("never exposes coordinate values when the preview state changes", () => {
      const { update } = renderPopover();

      update({ hasUnsavedGeometry: true });

      expectGeometryFormAbsent();
      expect(screen.getByText("Unsaved")).toBeVisible();
    });
  });

  it("leaves a fresh draft with no class chosen and no way to save one by accident", async () => {
    const user = userEvent.setup();
    const { onCategoryChange } = renderPopover({
      annotation: { ...annotation, category_id: "" },
      draft: true,
    });

    expect(screen.getByRole("button", { name: "Save class" })).toBeDisabled();
    await openClassGroups(user);
    for (const option of screen.getAllByRole("option")) {
      expect(option).toHaveAttribute("aria-selected", "false");
    }

    // Walking the list is not choosing from it.
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(screen.getByRole("button", { name: "Save class" })).toBeDisabled();
    expect(onCategoryChange).not.toHaveBeenCalled();

    await user.click((await classOption(user, document.body, "Health")));
    expect(screen.getByRole("button", { name: "Save class" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Save class" }));
    expect(onCategoryChange).toHaveBeenCalledWith("health");
  });
});
