# FE-046 — Export screen (Option A) and run tiles (Option C)

User choice (2026-12-03) from the Traycer canvas "Export i Runs — alternatywny
wygląd": Export **Option A — podsumowanie na górze**, Runs **Option C — kafel**.

## Export (with an export open: `/exports?export_id=…`)

| Before | After |
|---|---|
| "Export source" panel + "Current export" panel side by side | one header panel "Current export": title "Revision N", export status badge; a line with the run status, run id, export id and CAS version (a `section` named "Export source"); the actions on the right |
| numbers spread over three panels | four tiles: Frames finished, Input revision, Annotations (OCR + manual), Exported at |
| "Immutable snapshot" Notice with an accent border under the result | one line with an info glyph in the header |
| "COCO export result": 8 columns, then sources and snapshot inside it | "COCO export result" as a label/value list (folder, annotations file, images folder, schema, run, profile) + "Annotation sources" as its own panel with an OCR / manual proportion bar |

The Roboflow result gets the same split (files list with its Dataset split,
sources panel). Without an export open (the New export form) the screen is
unchanged. Landmarks kept for tests and assistive tech: "Current export",
"Export source", "COCO export result" / "Roboflow COCO export result",
"Annotation sources".

## Runs to review

Each run is a tile in a grid (`auto-fill`, min `--workspace-switch-width`):
name, date · sample rate and the Exported badge on top; a progress ring
(conic gradient, decorative) beside Frames / Accepted / Rejected / Pending
annotations; Export to COCO and Open review side by side; the run status, the
run id (ellipsis, full id in the title) and a quiet trash button at the foot.
A visually hidden native `<progress>` keeps "Reviewed X of Y frames" for
assistive tech. Behaviour (export, delete dialog, disabled states, polling)
unchanged.

## Design Plan (new-component.md §2.2)

- [x] Layout/Grid: tokens only (`--size-*`, `--panel-padding`, `--radius-panel`, `--radius-md`, `--size-3xl` ring); canonical breakpoints 991.98 / 575.98.
- [x] Typography: values `--font-size-lg` / `--font-size-md`, labels `--font-size-xs`, ids `--font-family-mono` caption.
- [x] Colours: accent `--color-fill-brand-impeccable` for the ring and the OCR share, `--color-text-weak-default` for manual; tiles on `--color-background-primary-default`.
- [x] Borders/Radius: `--color-stroke-panel-default`, hover `--color-stroke-control-default`.
- [x] Components: `Panel`, `DataList`, `StatusBadge`, `Button`, `Icon`; no new component.

## Validation

- Unit: full suite 1065/1067 under heavy machine load; the two failures (`exportsFlow` 2 s route budget, `annotationTerminalRefresh`) pass in isolation (25/25). Updated tests: run tile counts are label/value pairs; the sources sentence lives in "Annotation sources". `tsc` clean, build passed.
- Live dev app (Playwright from the repo, 1440 and 390 px): run tile and export screen match the mockup, no horizontal overflow; phone layout stacks files (label above value) and shows two tiles per row.
