# FE-039 — shared preview standard

User approved the shared-preview proposal on 2026-12-01. Implement in DatasetFactory, retaining geometry, requests, source/manual provenance, controls and screen-specific actions. Unrelated backend OCR changes and designs/apple-studio are outside scope.

Design plan, before code:
- [x] GRID-01..14, SPACING-01..13: one common preview wrapper for Profile/Setup, Run and Review; shell-padding-compact, toolbar-gap, preview-aspect-ratio, workspace-preview-max-height. Keep contain and source-coordinate transforms. Remove consumer sizing/chrome overrides and mobile floating toolbar.
- [x] TYPO-02..11, FONTSIZE-02..10, LHEIGHT-01..14, LSPACE-02: existing Inter/12px minimum, caption/zoom tokens, wrapping detail text.
- [x] COLOR-01..10, OPACITY-01..02: existing graphite, amber OCR and dashed green manual; no new palette; preserve hover/disabled/focus.
- [x] BORDER-01..09, BWIDTH-01..14, RADIUS-01..05: panel border/radius tokens; unchanged accurate square boxes and non-scaling strokes.
- [x] OVERLAY-01..07, SHADOW-01..05: no new shadow; pointer-transparent labels; details on select/hover/keyboard focus, retain all hit targets and accessible names.
- [x] Reuse RegionOverlay, Button and Icon; no parallel canvas implementation. New active label mode only for Review, all labels retained in Setup/Run.

Elements: shared image frame, stage, overlay rectangles, source markers, labels, draw/image buttons, zoom out/percentage/in, pan/reset, Setup Run action, Review annotation detail, loading/error fallbacks.

Validation: meaningful RegionOverlay interaction regression, existing related frontend tests, typecheck/build, architecture/contrast, browser QA of populated previews at mobile and desktop. Independent code review via traycer-review.

## Implementation and review

One df-workspace-preview style owns the frame and toolbar; removed the previous per-screen chrome/heights and mobile overlay toolbar. Review's active label mode retains every shape and accessible name. The popup follows pointer/focus/selection; the footer always describes the selected annotation. Pointer targeting uses the same smallest-source-rectangle resolver as selection. A resolved mouse selection also receives focus, including nested boxes. Frozen frames permit inspection without mutation callbacks and show explicit read-only Box guidance.

Independent traycer-review findings were addressed: frozen touch/keyboard inspection; nested pointer resolution; stable selected footer; keyboard-focus restoration; uniform tool sizing; real mouse focus on a nested box; frozen Box copy.

Validation:
- Full frontend suite: 45 files, 1054 tests passed.
- After final review fixes: affected RegionOverlay/annotation flow suites, 146 tests passed.
- FE-039 Playwright: 10 tests passed on Chrome; real app screens with deterministic API fixtures at 375/768/1440, common geometry, visible zoom/tools below the image, no horizontal overflow; frozen nested mouse selection/focus/label and no write on Delete.
- TypeScript and production build passed. Existing bundle-size advisory remains.
- Screenshot/geometry evidence: Traycer artifact datasetfactory-shared-preview/verification/. API fixtures only; no real user data mutated.
- Implementation validation did not modify backend data or publish the app. Existing unrelated OCR edits retained. Git delivery requested separately by the user.
