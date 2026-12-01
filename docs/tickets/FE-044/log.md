# FE-044 — Repeat Previous field: the same frame as Box when focused

User screenshot (2026-12-01): "Kształt tych ramek ma być taki jak w BOX",
arrows on the top-left corners of the two picker fields.

Cause: the focused Repeat field drew `GroupedOptionList`'s focus ring 2 px
outside its border (`outline-offset: var(--focus-ring-offset)`), so it read
as a second, larger-cornered frame around the field. Box has carried, since
FE-038, the review rule that draws the ring inside the border
(`outline-offset: calc(-1 * var(--focus-ring-width))`). That rule now covers
`.df-review-copy` too.

Design Plan: BORDER/RADIUS (one frame, `--radius-md` corners, unchanged
tokens), COLOR (focus ring `border/focus`, unchanged), no component change.

Validation: new case in `e2e/fe042-class-groups.spec.ts` compares the focused
fields' computed border, outline, outline offset and corner radii (equal,
offset negative); FE-040/041/042 browser specs 6 passed; architecture and
annotation unit tests pass.
