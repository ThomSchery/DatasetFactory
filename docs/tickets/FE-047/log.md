# FE-047 — "Open folder" for a finished export

User request (2026-12-03, screenshot of the COCO export result, Folder row):
"dodaj mi opcję otwórz folder zawierający".

The browser cannot open a local folder, so the local backend shows it.

## Backend

- `access/desktop/folder_opener.py`: `SystemFolderOpener(workspace)` resolves a
  workspace-relative path through `Workspace.resolve_relpath` (absolute paths
  and escapes refused), requires an existing directory, then reveals it —
  `os.startfile` on Windows, `open` on macOS, `xdg-open` elsewhere; no shell.
  `DisabledFolderOpener` for headless runs and tests.
- `ExportUseCases.open_export_folder(export_id)`: only a `completed` export
  with an `output_relpath`; the path comes from the export record, never from
  the client.
- `POST /api/v1/exports/{export_id}/open-folder` → `204`; `404
  export_not_found` / `export_folder_missing`, `409 export_not_completed`,
  `503 folder_opener_unavailable`.
- Composition wires `SystemFolderOpener`; the test composition uses
  `DisabledFolderOpener`, so tests never open a window.

## Frontend

"Open folder" (folder glyph, secondary button) at the end of the Folder row
of the COCO and Roboflow results; the path stays visible for copying. A
refusal shows an inline error with the message and action
(`messages.ts` gained the three codes).

## Validation

- Backend: `test_coco_export.py` (new: only a completed export, recorder sees
  the export's own relpath, headless 503, removed folder 404; opener refuses
  `../outside` and an absolute path), `test_architecture_boundaries.py`,
  `test_export_reconciliation.py` — 131 passed; ruff and mypy clean.
- Frontend: new `exportsFlow` case (POST sent, refusal shown), export/api/
  architecture suites pass; `tsc` clean.
- Live dev app: the button renders in the Folder row. The running dev
  backend has no reload, so the endpoint answers only after `dev.ps1` is
  restarted.
