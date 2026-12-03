# FE-048 — See the exports already made, from the run tile

User request (2026-12-03, screenshot of the run tile): "Dodaj mi jeszcze
możliwość zobaczenia już wykonanych eksportów tutaj — przycisk jakiś".

## Change

- Run tile: **View exports** (folder glyph, quiet full-width row under Export
  to COCO / Open review), only when the run is exported. It asks
  `GET /exports/latest?run_id=` and opens that export on the Exports screen.
- Exports screen (export open): new panel **Exports of this run** under the
  result — every export of the run, newest first: revision, variant (COCO /
  Roboflow COCO), export time, status, id; the one on screen is marked "Shown
  above", any other opens in place with **Show**. The panel appears once the
  history has loaded and stays hidden while loading or on failure, so it never
  competes with the export's own states.
- Backend: `GET /api/v1/exports?run_id=` → list of exports, newest first
  (`ExportRepository.list_for_run`, limit 50; `ExportUseCases.list_exports`).
- Frontend: `listRunExports`, `queryKeys.runExports` (under `exports()`, so
  every export event refreshes it), `useRunExports` polls while one export
  still runs.

## Validation

- Backend: new `test_export_list_returns_every_export_of_a_run_newest_first`;
  `test_coco_export.py` + architecture boundaries 129 passed; ruff, mypy clean.
- Frontend: new run-list case (button only on an exported run, opens the
  newest export, history lists both, Show opens the earlier one); full suite
  1071 passed; build passed.
- Live dev app: the button renders on the tile and opens the latest export
  now; the history list needs the restarted backend (`dev.ps1`), the running
  one predates the endpoint.

## History subpage design plan

- [x] GRID-01/02: one full-width Panel for history, Show on each row, Back above detail and configuration.
- [x] TYPO/FONTSIZE/LHEIGHT: retain Panel, StatusBadge and Field typography.
- [x] COLOR/BORDER/RADIUS/SHADOW: reuse existing panel and button surfaces, borders and elevation.
- [x] COLOR-07/OPACITY: shared Button states, native SelectField keyboard behavior, inset chevron matching the shared picker.
- [x] Loading, Empty and FatalError cover list states. Configure a new export belongs to the selected run history.
