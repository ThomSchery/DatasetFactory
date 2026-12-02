import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { GroupedOptionList, type GroupedOptionGroup } from "./GroupedOptionList";

const GROUPS: readonly GroupedOptionGroup[] = [
  {
    id: "game",
    label: "Custom",
    options: [
      { id: "score", label: "Score" },
      { id: "timer", label: "Timer" },
    ],
  },
  {
    id: "character",
    label: "Znaki",
    options: [
      { id: "zero", label: "0" },
      { id: "one", label: "1" },
      { id: "two", label: "2" },
    ],
  },
];

function Harness({
  mode,
  initial = [],
  initialOpen = true,
  onChange,
  onConfirm,
}: {
  initial?: readonly string[];
  initialOpen?: boolean;
  mode: "single" | "multiple";
  onChange?: (selection: readonly string[]) => void;
  onConfirm?: (selection: readonly string[]) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<readonly string[]>(initial);
  return (
    <GroupedOptionList
      defaultOpen={initialOpen}
      emptyMessage="Nic nie pasuje."
      filterLabel="Filtruj klasy"
      groups={GROUPS}
      label="Profile classes"
      mode={mode}
      onChange={(selection) => {
        setSelectedIds(selection);
        onChange?.(selection);
      }}
      onConfirm={onConfirm}
      selectedIds={selectedIds}
    />
  );
}

function checkbox(name: string): HTMLElement {
  return screen.getByRole("checkbox", { name });
}

describe("GroupedOptionList in multiple mode", () => {
  it("renders a collapsed field frame and expands the connected list with its chevron", async () => {
    const user = userEvent.setup();
    render(<Harness initialOpen={false} mode="multiple" />);

    const filter = screen.getByLabelText("Filtruj klasy");
    const control = filter.closest(".df-grouped-options__control");
    const toggle = screen.getByRole("button", { name: "Expand list Profile classes" });

    expect(control).not.toBeNull();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("group", { name: "Profile classes" })).not.toBeInTheDocument();

    await user.click(toggle);

    expect(screen.getByRole("button", { name: "Collapse list Profile classes" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByRole("group", { name: "Profile classes" })).toBeVisible();
  });

  it("renders selected classes as tags, removes only one, and clears all without touching the filter", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onConfirm = vi.fn();
    render(
      <Harness
        initial={["score", "timer"]}
        mode="multiple"
        onChange={onChange}
        onConfirm={onConfirm}
      />,
    );
    const filter = screen.getByLabelText("Filtruj klasy");

    await user.type(filter, "sco");
    await user.click(screen.getByRole("button", { name: "Remove Timer from the selection" }));

    expect(onChange).toHaveBeenLastCalledWith(["score"]);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(filter).toHaveValue("sco");
    expect(screen.getByRole("button", { name: "Collapse list Profile classes" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Remove Timer from the selection" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear the selection" }));

    expect(onChange).toHaveBeenLastCalledWith([]);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(filter).toHaveValue("sco");
    expect(
      screen.queryByRole("button", { name: "Remove Score from the selection" }),
    ).not.toBeInTheDocument();
  });

  it("FE-019-FIX1: moves focus to the next tag after removing one, and to the filter after the last", async () => {
    const user = userEvent.setup();
    render(<Harness initial={["score", "timer", "zero"]} mode="multiple" />);

    const removeScore = screen.getByRole("button", { name: "Remove Score from the selection" });
    removeScore.focus();
    await user.click(removeScore);

    expect(screen.getByRole("button", { name: "Remove Timer from the selection" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Remove Timer from the selection" }));

    expect(screen.getByRole("button", { name: "Remove 0 from the selection" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Remove 0 from the selection" }));

    expect(screen.getByLabelText("Filtruj klasy")).toHaveFocus();
  });

  it("FE-019-FIX1: moves focus to the filter after the clear-all button removes every tag", async () => {
    const user = userEvent.setup();
    render(<Harness initial={["score", "timer"]} mode="multiple" />);

    const clearAll = screen.getByRole("button", { name: "Clear the selection" });
    clearAll.focus();
    await user.click(clearAll);

    expect(screen.getByLabelText("Filtruj klasy")).toHaveFocus();
  });

  it("selects and clears every option of a group with one click on its row", async () => {
    const user = userEvent.setup();
    render(<Harness mode="multiple" />);

    await user.click(checkbox("Znaki"));
    for (const name of ["0", "1", "2"]) {
      expect(checkbox(name)).toHaveAttribute("aria-checked", "true");
    }
    expect(checkbox("Custom")).toHaveAttribute("aria-checked", "false");

    await user.click(checkbox("Znaki"));
    for (const name of ["0", "1", "2"]) {
      expect(checkbox(name)).toHaveAttribute("aria-checked", "false");
    }
  });

  it("reports a partial group as mixed, distinct from empty and from full", async () => {
    const user = userEvent.setup();
    render(<Harness mode="multiple" />);
    const group = checkbox("Custom");

    expect(group).toHaveAttribute("aria-checked", "false");
    await user.click(checkbox("Timer"));
    expect(group).toHaveAttribute("aria-checked", "mixed");
    await user.click(checkbox("Score"));
    expect(group).toHaveAttribute("aria-checked", "true");
  });

  it("filters by option name and by group name", async () => {
    const user = userEvent.setup();
    render(<Harness mode="multiple" />);
    const filter = screen.getByLabelText("Filtruj klasy");

    await user.type(filter, "sco");
    expect(checkbox("Score")).toBeVisible();
    expect(screen.queryByRole("checkbox", { name: "Timer" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Znaki" })).not.toBeInTheDocument();

    await user.clear(filter);
    await user.type(filter, "znak");
    expect(within(screen.getByRole("group", { name: "Znaki" })).getAllByRole("checkbox")).toHaveLength(
      4,
    );
  });

  it("acts on what the filter shows, so the mark never describes a hidden option", async () => {
    const user = userEvent.setup();
    render(<Harness mode="multiple" />);
    const filter = screen.getByLabelText("Filtruj klasy");

    await user.type(filter, "sco");
    await user.click(checkbox("Custom"));
    await user.clear(filter);

    expect(checkbox("Score")).toHaveAttribute("aria-checked", "true");
    expect(checkbox("Timer")).toHaveAttribute("aria-checked", "false");
    expect(checkbox("Custom")).toHaveAttribute("aria-checked", "mixed");
  });

  it("walks the visible rows with the arrows, Home and End", async () => {
    const user = userEvent.setup();
    render(<Harness mode="multiple" />);

    screen.getByLabelText("Filtruj klasy").focus();
    await user.keyboard("{ArrowDown}");
    expect(checkbox("Custom")).toHaveFocus();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(checkbox("Timer")).toHaveFocus();
    await user.keyboard("{End}");
    expect(checkbox("2")).toHaveFocus();
    await user.keyboard("{Home}");
    expect(checkbox("Custom")).toHaveFocus();

    // The filter is the way back out of the list, upwards.
    await user.keyboard("{ArrowUp}");
    expect(screen.getByLabelText("Filtruj klasy")).toHaveFocus();
  });

  it("toggles with Space and keeps exactly one tab stop in the list", async () => {
    const user = userEvent.setup();
    render(<Harness mode="multiple" />);

    screen.getByLabelText("Filtruj klasy").focus();
    await user.keyboard("{ArrowDown}{ArrowDown}[Space]");
    expect(checkbox("Score")).toHaveAttribute("aria-checked", "true");

    const tabbable = screen
      .getAllByRole("checkbox")
      .filter((row) => row.getAttribute("tabindex") === "0");
    expect(tabbable).toHaveLength(1);
    expect(tabbable[0]).toBe(checkbox("Score"));
  });

  it("shows the empty message rather than an empty box", async () => {
    const user = userEvent.setup();
    render(<Harness mode="multiple" />);

    await user.type(screen.getByLabelText("Filtruj klasy"), "brak takiej klasy");

    expect(screen.getByRole("status")).toHaveTextContent("Nic nie pasuje.");
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });

  it("lets filtering reveal a result from a collapsed group, then restores the collapse", async () => {
    const user = userEvent.setup();
    render(<Harness mode="single" />);

    await user.click(screen.getByRole("button", { name: "Collapse group Znaki" }));
    expect(screen.getByText("2")).not.toBeVisible();

    const filter = screen.getByLabelText("Filtruj klasy");
    await user.type(filter, "2");
    expect(screen.getByRole("option", { name: "2" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Collapse group Znaki" })).toBeDisabled();

    await user.clear(filter);
    expect(screen.getByText("2")).not.toBeVisible();
  });
});

describe("GroupedOptionList in single mode", () => {
  it("FE-030: a chosen option shows its short name in the closed field, and that name still filters", async () => {
    const user = userEvent.setup();
    render(
      <GroupedOptionList
        emptyMessage="No layout matches."
        filterLabel="Layout"
        groups={[
          {
            id: "psm",
            label: "Modes",
            options: [
              { id: "6", label: "6 — One uniform block of text", selectedLabel: "6 — Uniform block" },
              { id: "7", label: "7 — One text line" },
            ],
          },
        ]}
        label="Layouts"
        mode="single"
        onChange={() => {}}
        selectedIds={["6"]}
      />,
    );
    const field = screen.getByRole("combobox", { name: "Layout" });
    expect(field).toHaveValue("6 — Uniform block");
    await user.clear(field);
    await user.type(field, "6 — Uniform bl");
    expect(screen.getByRole("option", { name: "6 — One uniform block of text" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "7 — One text line" })).toBeNull();
  });

  it.each(["outline", "active descendant"] as const)("FE-028: hides the %s outside the list and restores the remembered row", async (indicator) => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onConfirm = vi.fn();
    const { container } = render(
      <>
        <Harness initial={["score"]} mode="single" onChange={onChange} onConfirm={onConfirm} />
        <button>Outside</button>
      </>,
    );
    const filter = screen.getByRole("combobox");
    await user.click(filter);
    await user.keyboard("{ArrowDown}{ArrowDown}");
    const row = screen.getByRole("option", { name: "Timer" });
    expect(row).toHaveAttribute("data-keyboard-active", "true");
    expect(filter).toHaveAttribute("aria-activedescendant", row.id);

    // Tab crosses the internal chevron and the disclosure controls first.
    for (let step = 0; step < 10 && document.activeElement !== screen.getByRole("button", { name: "Outside" }); step += 1) {
      await user.tab();
    }
    expect(screen.getByRole("button", { name: "Outside" })).toHaveFocus();
    if (indicator === "outline") {
      expect(container.querySelectorAll("[data-keyboard-active]")).toHaveLength(0);
    } else {
      expect(filter).not.toHaveAttribute("aria-activedescendant");
    }
    expect(screen.getByRole("option", { name: "Score" })).toHaveAttribute("aria-selected", "true");
    expect(onChange).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();

    await user.tab({ shift: true });
    expect(row).toHaveAttribute("data-keyboard-active", "true");
    expect(filter).toHaveAttribute("aria-activedescendant", row.id);
    await user.click(filter);
    expect(row).toHaveAttribute("data-keyboard-active", "true");
    await user.keyboard("{Enter}");
    expect(onChange).toHaveBeenLastCalledWith(["timer"]);
    expect(onConfirm).toHaveBeenLastCalledWith(["timer"]);
    await user.keyboard("{ArrowDown}");
    expect(filter).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: "0" }).id);

    fireEvent.blur(filter, { relatedTarget: null });
    expect(container.querySelectorAll("[data-keyboard-active]")).toHaveLength(0);
    expect(filter).not.toHaveAttribute("aria-activedescendant");
  });

  it("FE-022 FIX1: exposes the selected value and navigates with an active descendant without committing on Escape", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness initial={["score"]} initialOpen={false} mode="single" onChange={onChange} />);
    const combo = screen.getByRole("combobox", { name: "Filtruj klasy" });
    expect(combo).toHaveValue("Score");
    expect(combo).toHaveAttribute("aria-expanded", "false");
    await user.click(combo);
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}{ArrowDown}");
    expect(combo).toHaveFocus();
    const active = document.getElementById(combo.getAttribute("aria-activedescendant")!);
    expect(active).toHaveAttribute("role", "option");
    expect(active).toHaveTextContent("Score");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onChange).toHaveBeenLastCalledWith(["timer"]);
    expect(combo).toHaveValue("Timer");
    expect(combo).toHaveAttribute("aria-expanded", "false");
    await user.keyboard("{ArrowUp}{Escape}");
    expect(combo).toHaveValue("Timer");
    expect(combo).not.toHaveAttribute("aria-activedescendant");
    expect(combo).toHaveAttribute("aria-expanded", "false");
    expect(onChange).toHaveBeenCalledTimes(1);
  });
  it("does not render selection tags in single mode", () => {
    render(<Harness initial={["score"]} mode="single" />);

    expect(
      screen.queryByRole("button", { name: "Remove Score from the selection" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Clear the selection" }),
    ).not.toBeInTheDocument();
  });

  it("skips disabled disclosure controls while filtering with the keyboard", async () => {
    const user = userEvent.setup();
    render(<Harness mode="single" />);
    const filter = screen.getByLabelText("Filtruj klasy");

    await user.type(filter, "znak");
    await user.keyboard("{ArrowDown}");
    expect(filter).toHaveFocus();
    expect(filter).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: "0" }).id);

    await user.keyboard("{End}");
    expect(filter).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: "2" }).id);
    await user.keyboard("{Home}");
    expect(filter).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: "0" }).id);

    await user.keyboard("{ArrowUp}");
    expect(filter).toHaveFocus();
  });

  it("ignores Enter in an empty filter until a row is explicitly focused", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onConfirm = vi.fn();
    render(<Harness mode="single" onChange={onChange} onConfirm={onConfirm} />);
    const filter = screen.getByLabelText("Filtruj klasy");

    filter.focus();
    await user.keyboard("{Enter}");

    expect(onChange).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
    for (const option of screen.getAllByRole("option")) {
      expect(option).toHaveAttribute("aria-selected", "false");
    }

    await user.keyboard("{ArrowDown}{Enter}");
    expect(onChange).toHaveBeenCalledWith(["score"]);
    expect(onConfirm).toHaveBeenCalledWith(["score"]);
  });

  it("keeps groups as labels and replaces the selection", async () => {
    const user = userEvent.setup();
    render(<Harness initial={["zero"]} mode="single" />);

    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.getByRole("listbox", { name: "Profile classes" })).toBeVisible();
    expect(screen.getByRole("option", { name: "0" })).toHaveAttribute("aria-selected", "true");

    await user.click(screen.getByRole("option", { name: "Timer" }));
    expect(screen.getByRole("combobox")).toHaveValue("Timer");
    await user.click(screen.getByRole("combobox"));
    expect(screen.getByRole("option", { name: "Timer" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("option", { name: "0" })).toHaveAttribute("aria-selected", "false");
  });

  it("confirms with Enter and reports the selection that keystroke implies", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<Harness mode="single" onConfirm={onConfirm} />);

    await user.type(screen.getByLabelText("Filtruj klasy"), "tim{Enter}");

    expect(onConfirm).toHaveBeenCalledWith(["timer"]);
  });

  it("does not choose anything by moving through the list", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<Harness mode="single" onConfirm={onConfirm} />);

    screen.getByLabelText("Filtruj klasy").focus();
    await user.keyboard("{ArrowDown}{ArrowDown}{End}");

    for (const option of screen.getAllByRole("option")) {
      expect(option).toHaveAttribute("aria-selected", "false");
    }
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

/* FE-025: the glyphs are the Figma icons, and no text arrow or triangle is drawn. */
describe("GroupedOptionList draws the Figma icons", () => {
  function iconOf(element: Element | null): string | null {
    return element?.querySelector("svg[data-icon]")?.getAttribute("data-icon") ?? null;
  }

  it("draws each checkbox state with the Figma checkbox (mixed differs in shape)", async () => {
    const user = userEvent.setup();
    render(<Harness mode="multiple" />);
    expect(iconOf(checkbox("Custom"))).toBe("checkbox-empty");
    expect(iconOf(checkbox("Timer"))).toBe("checkbox-empty");
    await user.click(checkbox("Timer"));
    expect(iconOf(checkbox("Timer"))).toBe("checkbox-selected");
    expect(iconOf(checkbox("Custom"))).toBe("checkbox-mixed");
    await user.click(checkbox("Score"));
    expect(iconOf(checkbox("Custom"))).toBe("checkbox-selected");
  });

  it("chooses one row in single mode without any checkbox mark", () => {
    render(<Harness initial={["score"]} mode="single" />);
    for (const option of screen.getAllByRole("option")) {
      expect(option.querySelector("svg")).toBeNull();
      expect(option.querySelector(".df-grouped-options__mark")).toBeNull();
    }
  });

  it("draws search-2 on the left and Arrow - Down 2 on the right of a combobox", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <GroupedOptionList
        emptyMessage="None."
        filterLabel="Search profile"
        groups={GROUPS}
        icon="search"
        label="Profiles"
        mode="single"
        onChange={() => undefined}
        selectedIds={[]}
      />,
    );
    expect(iconOf(container.querySelector(".df-grouped-options__icon"))).toBe("search");
    const toggle = screen.getByRole("button", { name: "Expand list Profiles" });
    expect(iconOf(toggle)).toBe("chevron-down");
    await user.click(toggle);
    expect(iconOf(screen.getByRole("button", { name: "Collapse list Profiles" }))).toBe("chevron-down");
    expect(container.textContent).not.toMatch(/[▸▾▴◂←→×⋮☰]/);
  });

  it("puts the group chevron at the end of the row in the inline class groups", () => {
    render(
      <GroupedOptionList
        emptyMessage="None."
        filterLabel="Filter"
        groups={GROUPS}
        inline
        label="Characters"
        mode="multiple"
        onChange={() => undefined}
        selectedIds={[]}
      />,
    );
    const header = checkbox("Znaki").parentElement as HTMLElement;
    expect(header.firstElementChild).toBe(checkbox("Znaki"));
    expect(header.lastElementChild).toBe(screen.getByRole("button", { name: "Collapse group Znaki" }));
  });
});

describe("GroupedOptionList boundaries", () => {
  it("marks itself as the owner of its keystrokes", () => {
    render(<Harness mode="multiple" />);

    expect(
      screen.getByLabelText("Filtruj klasy").closest("[data-shortcut-scope]"),
    ).not.toBeNull();
  });

  it("refuses every interaction while disabled", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <GroupedOptionList
        defaultOpen
        disabled
        emptyMessage="Nic nie pasuje."
        filterLabel="Filtruj klasy"
        groups={GROUPS}
        label="Profile classes"
        mode="multiple"
        onChange={onChange}
        selectedIds={[]}
      />,
    );

    expect(screen.getByLabelText("Filtruj klasy")).toBeDisabled();
    await user.click(checkbox("Znaki"));
    expect(onChange).not.toHaveBeenCalled();
    expect(checkbox("Znaki")).toHaveAttribute("aria-disabled", "true");
    for (const row of screen.getAllByRole("checkbox")) {
      expect(row).toHaveAttribute("tabindex", "-1");
    }
  });

  it("limits filter text by Unicode code points rather than UTF-16 units", () => {
    const onFilterChange = vi.fn();
    render(
      <GroupedOptionList
        emptyMessage="Nic nie pasuje."
        filterLabel="Filtruj klasy"
        filterMaxCodePoints={200}
        groups={GROUPS}
        label="Profile classes"
        mode="single"
        onChange={vi.fn()}
        onFilterChange={onFilterChange}
        selectedIds={[]}
      />,
    );
    const filter = screen.getByLabelText("Filtruj klasy");

    fireEvent.change(filter, { target: { value: "🧩".repeat(101) } });
    expect(filter).toHaveValue("🧩".repeat(101));

    fireEvent.change(filter, { target: { value: "🧩".repeat(201) } });
    expect(filter).toHaveValue("🧩".repeat(200));
    expect(onFilterChange).toHaveBeenLastCalledWith("🧩".repeat(200));
  });
});

/*
 * FE-041 — Option B with the filter in the field: Repeat Previous sums up its
 * selection in one field, Box marks its single choice, both put the mark at
 * the end of the row and mark the typed text.
 */
describe("GroupedOptionList — FE-041 picker field", () => {
  function SummaryHarness({ onChange }: { onChange?: (selection: readonly string[]) => void }) {
    const [selectedIds, setSelectedIds] = useState<readonly string[]>(["score", "timer"]);
    return (
      <>
        <GroupedOptionList
          emptyMessage="Nic nie pasuje."
          filterLabel="Filtruj klasy"
          groups={GROUPS}
          highlightMatches
          label="Profile classes"
          markPlacement="end"
          mode="multiple"
          onChange={(selection) => {
            setSelectedIds(selection);
            onChange?.(selection);
          }}
          selectedIds={selectedIds}
          placeholder="Search"
          searchField
        />
        <button type="button">Outside</button>
      </>
    );
  }

  it("is a search field without tags and opens narrowed as soon as you type", async () => {
    const user = userEvent.setup();
    render(<SummaryHarness />);

    const filter = screen.getByLabelText("Filtruj klasy");
    expect(filter).toHaveAttribute("placeholder", "Score, Timer");
    expect(screen.queryByRole("button", { name: /Remove .* from the selection/ })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "Score" })).toBeNull();

    await user.type(filter, "tim");
    expect(checkbox("Timer")).toBeVisible();
    expect(screen.queryByRole("checkbox", { name: "Score" })).toBeNull();
    expect(checkbox("Timer").querySelector("mark")).toHaveTextContent("Tim");
    await user.click(checkbox("Timer"));
    expect(filter).toHaveValue("");
    expect(filter).toHaveAttribute("placeholder", "Score");
    await user.click(checkbox("Score"));
    expect(filter).toHaveAttribute("placeholder", "Search");
  });

  it("clears the typed text, not the selection, with its clear button", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SummaryHarness onChange={onChange} />);

    const filter = screen.getByLabelText("Filtruj klasy");
    await user.type(filter, "sc");
    await user.click(screen.getByRole("button", { name: "Clear the filter" }));

    expect(filter).toHaveValue("");
    expect(filter).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();
    expect(checkbox("Timer")).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("button", { name: "Clear the filter" })).toBeNull();
  });

  it("closes and forgets the search on Escape and when focus leaves", async () => {
    const user = userEvent.setup();
    render(<SummaryHarness />);

    const filter = screen.getByLabelText("Filtruj klasy");
    await user.type(filter, "sc");
    await user.keyboard("{Escape}");
    expect(filter).toHaveValue("");
    expect(screen.queryByRole("checkbox", { name: "Score" })).toBeNull();

    await user.click(filter);
    expect(checkbox("Score")).toBeVisible();
    await user.click(checkbox("Score"));
    expect(checkbox("Score")).toHaveAttribute("aria-checked", "false");
    await user.click(screen.getByRole("button", { name: "Outside" }));
    expect(screen.queryByRole("checkbox", { name: "Score" })).toBeNull();
    await user.click(filter);
    expect(checkbox("Score")).toHaveAttribute("aria-checked", "false");
    expect(checkbox("Timer")).toHaveAttribute("aria-checked", "true");
  });

  it("puts the mark after the count and draws radios for a single choice", () => {
    render(
      <GroupedOptionList
        defaultOpen
        emptyMessage="Nic nie pasuje."
        filterLabel="Klasa"
        groups={[{ id: "game", label: "Custom", options: [{ detail: "current", id: "score", label: "Score" }, { id: "timer", label: "Timer" }] }]}
        label="Profile classes"
        markPlacement="end"
        mode="single"
        onChange={vi.fn()}
        radioMarks
        selectedIds={["timer"]}
      />,
    );

    const current = screen.getByRole("option", { name: "Score current" });
    const row = current.querySelector(".df-grouped-options__detail");
    expect(row?.nextElementSibling).toHaveClass("df-grouped-options__mark");
    expect(current.querySelector('[data-icon="radio-empty"]')).not.toBeNull();
    expect(
      screen.getByRole("option", { name: "Timer" }).querySelector('[data-icon="radio-selected"]'),
    ).not.toBeNull();
  });
});
