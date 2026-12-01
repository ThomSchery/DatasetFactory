# FE-040 — readable Review sidebar

User screenshot shows blank Repeat Previous group headings and a clipped Box picker with nested scroll. Fix these defects without changing preview geometry or mutation behavior.

Design plan before UI changes:
- [x] GRID-01..14 / SPACING-01..13: preserve sidebar/list sizes and disclosure hit areas; restrict full-width sizing to Repeat action only. Docked Box grows with its contents and page scroll; picker owns its capped list scroll.
- [x] TYPO-02..11 / FONTSIZE-02..10 / LHEIGHT-01..14: existing fonts, labels and token values unchanged; ensure group names have positive rendered width.
- [x] COLOR-01..10 / OPACITY-01..02: no palette, state or selection changes.
- [x] BORDER-01..09 / BWIDTH-01..14 / RADIUS-01..05: existing panel/control outlines and radii retained.
- [x] OVERLAY-01..07 / SHADOW-01..05: remove obsolete floating-popover viewport clamp from the now-docked Box, preserve outside-click and keyboard scopes; list remains scrollable.
- [x] Reuse Panel, Button, GroupedOptionList, CollapsibleGroup, AnnotationPopover. No new components.

Regression coverage: populated multigroup Repeat; collapsed/expanded group label widths; docked Box opened near viewport bottom, one list scrollbar and actions reachable by page scroll. No unrelated backend or apple-studio edits.

Implemented: scoped full-width Repeat action styling to its direct panel child; disclosure buttons retain shared compact width. Removed obsolete floating-popover height measurements, viewport clamp and outer scrolling from the docked Box editor; the class list retains its bounded scroll.

Validation: both new browser regressions failed before the fix (invisible group label and Box max-height 37px), then passed. Combined FE-039/FE-040 browser suite: 12 passed. Targeted AnnotationPopover, annotationReviewFlow, GroupedOptionList, architecture and contrast suites: 460 passed in 5 files. Production build including TypeScript passed; existing bundle-size advisory remains. Visually inspected populated Repeat groups and expanded Box with actions reached by page scroll. Unrelated backend and designs/apple-studio work untouched.
