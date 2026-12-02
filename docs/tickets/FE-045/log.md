# FE-045 — Setup and Run Setup search fields get the Review picker frame

User request (2026-12-02, screenshots of Run Setup "Source file" / "Profile"
and the Setup profile search "Quake Champions"): "Tutaj też trzeba wprowadzić
te zmiany … w sensie te ramki" — the field frames of FE-041…FE-044.

Probe of the live dev app (computed styles, closed and focused): height 42,
radius 8, padding and the open list frame were already equal. Two
differences:

| | Review (Repeat / Box) | Setup / Run Setup before |
|---|---|---|
| Rest | 1 px `--color-stroke-control-default` (#8A91A2) on the page surface | 1 px `--color-workspace-outline` (#3B4150) on `--color-workspace-row` (FE-036 override) |
| Focus ring | inside the border (offset −2 px) | 2 px outside the border (a second, rounder frame) |

Change (CSS only, `GroupedOptionList.css`): the FE-036 override for
`.df-profile-workspace__profile-panel` / `.df-run-setup__form` pickers is
removed, and those pickers draw the focus ring inside the border, as Review
does. After the change the probe reports identical rest and focus frames on
all three screens.

Kept: FE-038's single-row picker in Setup / Run Setup (no separator before
the chevron) and their list contents — the request was the frames.

Design Plan: BORDER-03/05 (control outline, unchanged tokens), RADIUS-05,
COLOR-08 (control outline ≥ 3:1 on the page), focus ring `border/focus`;
no component change.

Validation: new `e2e/fe045-field-frames.spec.ts` compares rest and focus
frames of Source file, Profile and Search profile with the Review field
(equal); FE-039 (10, re-run after a cold-start timeout of its first case)
and FE-042 specs pass; architecture, common, materials and profiles unit
tests pass.
