# FE-043 — Repeat Previous picker: folded groups, Search prompt, quiet marks

User feedback (2026-12-01, after FE-042, screenshots of both open lists):
"To nadal wygląda trochę inaczej … niech to będzie tak wystylizowane jak w
Box; poza tym tutaj niech będzie wszystko zwinięte, a ten napis 4 of 12 …
niech będzie zastąpiony search".

A probe of the live dev app (real run, frame 2) showed geometry and type
already identical in both lists (group names and options at 49 px, 35 px
rows, 12/600 group labels). What still differed: Repeat's group headers carry
a select-all checkbox, Box's do not, and the empty marks were drawn in the
accent. Asked the user whether to drop the group checkbox; answer: keep it,
mute the colour.

## Changes

| Element | Before | After |
|---|---|---|
| Repeat groups | open on mount | folded on mount, as in Box (`initiallyCollapsedGroupIds`); a search still opens the matches; the Repeat picker remounts per frame (FrameEditor is keyed by frame id) |
| Repeat field | placeholder = selection summary ("4 of 12 classes · Custom") | placeholder "Search"; the group checkboxes (checked / mixed / empty) carry the selection |
| Empty checkbox / radio marks in both pickers | accent (`icon/primary`) | `icon/placeholder`, the grey of the chosen marks; chosen vs empty by shape (COLOR-09) |
| Group disclosure in a frozen frame | disabled with the list | enabled for the search-field list — folding is a view, not a write; without it a frozen frame could no longer read the folded counts (FE-019-FIX1) |

`GroupedOptionList`: `selectionSummary?: string` → `searchField?: boolean`
(the field is only a search box; `placeholder` fills it). The summary
placeholder styling is gone.

## Design Plan (new-component.md §2.2)

- [x] Layout/Grid, Typography, Borders, Shadows: unchanged from FE-042.
- [x] Colours (COLOR-08/09): mark colour `--color-icon-muted-default` (#8A91A2, ≥ 5:1 on surface/page and panel-selected); placeholder back to the field's placeholder token.
- [x] Interactions: folding stays available while the list is disabled (search-field lists only).
- [x] Components: no new component.

## Validation

- Unit suite 1059 passed (new: a frozen frame can unfold the Repeat groups; the Repeat field test rewritten for the Search prompt and folded groups; `openRepeatClasses` test helper opens the list and its groups). `tsc --noEmit` clean, build passed.
- Browser: FE-040, FE-041, FE-042, FE-017 and FE-013 save-button cases pass (9); the known FE-038 failure `fe013` "names no winner" remains.
- Live dev app screenshots: Repeat opens with Custom / Numbers / Symbols folded under a "Search" field, grey marks; Box unchanged apart from grey radios.
