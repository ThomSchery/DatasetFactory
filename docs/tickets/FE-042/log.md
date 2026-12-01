# FE-042 — one look for the class groups in Repeat Previous and Box

User screenshot (2026-12-01, after FE-041): the group areas (Custom, Numbers,
Letters, Symbols) differ between the two pickers. Repeat Previous (multiple
choice) draws the group as a 12/600 primary checkbox row beside the chevron,
options indented 24 px; Box (single choice) draws a 12/400 secondary title,
options flush left at 16 px; header 42 px vs option rows 32/35 px. Asked:
"Ujednolić … obszary gdzie są Custom Letters Numbers itd dla Repeat Previous
oraz Box".

## Design Plan (new-component.md §2.2)

- [x] Layout/Grid (GRID-04/05, SPACING-01): every row of both lists one `--list-row-height` (35 px) — group headers (the chevron `Button` drops from the 42 px field height to the row), checkbox rows and options; options indented by the chevron's width plus the header gap (`--control-height-sm` + `--size-xs`/2), so option names start under the group name in both; group names at the same x (row padding `--size-xs`).
- [x] Typography (FONTSIZE, TYPO-07, LHEIGHT-10): group names 12 px, `--font-weight-semibold`, `--line-height-standard`, in both modes.
- [x] Colours (COLOR-01/07): group names `--color-text-strong-default`; hover on the single-choice header `--color-surface-neutral-raised`, as on a checkbox row.
- [x] Borders/Radius (RADIUS-04): the header hover surface takes the row radius `--radius-md`.
- [x] Shadows: unchanged.
- [x] Interactions: the whole single-choice header opens its group (the chevron's hit area stretched over the title, the pattern `ScanRules.css` already uses), as the whole multiple-choice row acts on its checkbox. Keyboard model unchanged (the chevron stays the focusable element).
- [x] Components: no new component; CSS only, scoped to the picker-field variant (`data-mark-placement="end"`), which only Repeat Previous and Box use — Search profile, Run Setup, OCR settings and the frame chooser keep their look.

Kept as they were (behaviour, not look): Box groups start folded (FE-038,
many profile classes) and Repeat groups start open (only the previous frame's
classes); a chosen radio row keeps the panel-selected surface, checked
checkbox rows keep the page surface (GroupedOptionList's FE-025 rule).

## Validation

- New browser spec `e2e/fe042-class-groups.spec.ts`: both lists open with every group unfolded; group names at the same x and the same computed colour/size/weight; option names at the same x in both and under the group name; headers and options 35 px in both; clicking the Box header title opens the group. FE-040 + FE-041 + FE-042 specs: 5 passed.
- Unit suite 1058 passed; `npm run build` passed.
