# FE-041 — Repeat Previous and Box: one picker field (Option B, filter in the field)

User-approved mockup: Traycer canvas "Repeat Previous + Box — spójny wygląd", row
"Option B — z filtrem w polu" (boards `b-filter-repeat`, `b-filter-box`,
`b-filter-nomatch`). The user asked for exactly that variant
(2026-12-01: "Wdróż Option B z filtrem w polu dla Repeat Previous i Box").

Scope: Review sidebar, panels Repeat Previous and Box. Annotations, the frame
navigation, the preview and every mutation (copy-previous, category change,
create-and-assign, delete) keep their behaviour. Builds on FE-040 (a19b745),
which touched the same files.

## UI elements in scope

| Element | Before | After |
|---|---|---|
| Repeat Previous header | title only | title + `from frame N` (the backend's `previous_frame_index`, the same number the button tooltip already used) |
| Repeat class picker | inline list always open, checkbox before the label, chevron at the end | `GroupedOptionList` field: search glyph, the selection summed up as `N of M classes · Group…`, typing opens the list already narrowed with the typed text marked; ✕ clears the typed text (not the selection); `Escape` / focus leaving closes it; chevrons at the start, checkbox in a column after the count |
| Repeat action | `Repeat` | `Repeat on this frame` / `Repeat on pending frames` (accessible name keeps the visible text first, WCAG 2.5.3) |
| Box header | title only | title + `Delete` / `Discard box` (quiet text button, error colour on hover) |
| Box class field | combobox, no glyph, no marks | same combobox + search glyph, radio marks in the end column, `current` on the box's own class, typed text marked |
| Box header row in the panel | class name + badges | only for `New box` or OCR badges (the field already names the class) |
| Box foot | `Delete` + `Change class` row, right-aligned | note `Changes only the selected box.` + one full-width `Change class` / `Change class to X` / `Save class` |
| Box empty state | plain hint ("below" — wrong since FE-038 put Box at the foot) | same hint, "above", in a dashed frame |

## Design Plan (new-component.md §2.2)

- [x] Layout/Grid (GRID-01/02/04/05, SPACING-01): panel gap `--element-gap-lg`; field `--field-height` (42 px) for both pickers; list rows keep `--list-row-height` / `--control-height-sm`; header rows of both panels `--toolbar-control-height` so the Delete button and the `from frame` fact give equal header heights; full-width actions as Repeat already had.
- [x] Typography (FONTSIZE-02..10, TYPO-07, LHEIGHT-09/10): every text `--font-size-xs` (12 px); hierarchy by weight (`--font-weight-semibold` for the summary, the matched text and the frame number) and colour, no second size; tabular figures for counts and the frame number.
- [x] Colours (COLOR-01..10): text strong/weak tokens only; matched text `--color-icon-strong-default` (icon/primary, ≥ 9:1 on surface/page and on panel-selected); Delete hover `--color-status-error-default` over `--color-surface-neutral-hover`; radio marks reuse the checkbox paints (`icon-placeholder` outline on `surface-page`, `icon-secondary` mark) so state is carried by shape, not hue (COLOR-09).
- [x] Borders/Radius (BORDER-03/05, RADIUS-02..04): field outline as GroupedOptionList already draws it; empty Box frame dashed `--color-stroke-panel-default`, `--radius-sm`.
- [x] Shadows (SHADOW-03): unchanged (the open list keeps `--shadow-elevation-high`).
- [x] Interactions (COLOR-07, OPACITY-02): hover/pressed/focus states of `Button` and `GroupedOptionList` unchanged; disabled via `--opacity-disabled`.
- [x] Components (§4–5): no new component. `GroupedOptionList` gains four opt-in props (`selectionSummary`, `markPlacement`, `radioMarks`, `highlightMatches`); `Panel` `aside` carries the header fact/action; `Button`, `Icon` (two new glyphs `radio-empty` / `radio-selected` in `iconPaths.ts`, same family as `checkbox-*`).

## Decisions

- **Delete outside the popover DOM.** It lives in the `Panel` aside, so it carries the popover's two contracts explicitly: `data-annotation-popover="actions"` (Enter on it is the button, never a geometry commit) and `data-annotation-selection-target=<id>` (its pointerdown is not an outside click that would close the edit first).
- **Summary instead of tags.** Non-inline `multiple` mode with tags had no production consumer; the new `selectionSummary` is opt-in, so the tag behaviour and its tests stay as they were.
- **`current` as the option's `detail`.** It joins the accessible name ("7 current"), which is the point: the box's own class stays identifiable while another one is picked.

## Validation

- Unit: whole frontend suite 1058 passed (45 files), including 4 new `GroupedOptionList` cases (summary field, clear-the-filter keeps the selection, Escape / focus-out closes and forgets the search, end-column and radio marks) and the rewritten Repeat test in `annotationReviewFlow`. Existing tests updated only where the UI moved on purpose: the Repeat list opens on demand (`openCopyPicker` and three direct sites), the renamed actions, Delete/Discard outside the edit dialog, and `classOption` accepting the `current` suffix.
- `tsc --noEmit` clean; `npm run build` passed (the existing bundle-size advisory remains).
- Browser (`npm run e2e`, ports 5183/8013/8014 because the dev stack holds 5173/8000/8001): FE-039 + FE-040 + new FE-041 specs, 14 passed. FE-041 checks the summary placeholder, filtering with the marked text, the group and option checkboxes in one end column, the clear button, Escape, the scope-named action, Delete in the Box header, `7 current` with the radio mark and `Change class to timer` as a full-width action. Screenshots compared against the mockup.
- Older specs whose names the rename touched: `fe017-visual-qa` passes after opening the Repeat list; `fe013-conflict-geometry` save-button cases pass after scrolling the action into view before the hit test (the docked Box grows with the page since FE-040, so at 1000 px the taller foot sits below the fold). Two failures are older than this change and left as they are: `fe013` "offers manual recovery when the backend names no winner" expects the `ſ` option visible while the groups start folded (FE-038), and `fe028` "moves the focus ring…" expects the class field focused after selecting a box, which FE-038 stopped doing on purpose.
- Not touched: backend, `designs/apple-studio`, the unrelated OCR changes in the working tree.

### Review class search correction

- [x] Design plan: reuse the Box and Repeat previous GroupedOptionList fields, group headers and option rows. Filter by class name. Existing layout, typography, colors, borders, shadows and interaction styling apply without token changes.

### Case-sensitive OCR classes

- [x] Design plan: reuse the existing Letters group, profile OCR settings and Review class field. Extend the alphabet and preserve case when creating or selecting a class. Current spacing, typography, colors, borders, shadows and control states apply.

### Repeat Previous selected classes

- [x] Design plan: reuse the search field and group checkboxes. Show the selected class names in the field and the Search prompt for an empty selection. Existing field layout, typography, colors, borders and focus treatment apply.

### Empty repeat selection and canvas undo

- [x] Design plan: Repeat Previous starts empty. Place Undo with the existing canvas controls using the circular arrow. Reset view uses a fit-to-frame icon. Reuse Button, Icon and existing toolbar sizing, colors, focus and disabled states.

### Accept all pending frames

- [x] Design plan: use the existing Button beneath the per-frame review decisions. Use the existing note typography for progress and the final accepted and skipped counts. Reuse current panel spacing, colors, button borders, focus and disabled states.
