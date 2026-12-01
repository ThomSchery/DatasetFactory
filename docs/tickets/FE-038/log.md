# FE-038 - mockup re-check: scan rules per engine, full width, quiet outlines

User request (2026-11-27): re-analyse the handoff boards against the app.
Marked items: Scan rules not needed for the engine without layouts, side
gaps on a wide window, frames (outlines), the "4 regions" badge.

Analysis (boards 575-1400 vs live app, plus 1859/2560 app):
- Upload and Annotations match at 1400/575.
- The mockup's engine copy is reversed against the code: Tesseract is the
  only engine that reads the text layout (`uses_text_layout = True`),
  RapidOCR detects text itself and ignores it. The app showed Scan rules
  for both engines.
- Content was capped at 1368 px, leaving ~240 px gaps at 1859 px.
- Unselected Run controls used the control stroke #8a91a2; the mockup
  uses the workspace outline #3b4150.

User decisions: the engine that has scan rules shows them, the one without
is Automatic; content full width with the 24 px margin.

Changes:
- Run: Scan rules render only when the selected engine uses the text
  layout; with another engine preview labels read "Automatic" and
  `region_text_layouts` is not sent. Badge "N regions" removed.
- Shell: `.df-shell__content` has no max-width; `--content-max-*` removed.
- Run outlines: unselected engine cards, scan-rule tiles and rows, the
  sample-rate field and presets use `--color-workspace-outline`.

Not changed (reported, not marked): rule glyph and chevron style in region
rows, uppercase SAMPLE RATE label and mono value, Run button glyph, run
summary line under Run, Setup filter outline. Setup at 1859x900 scrolls by
36 px because the preview grows with the width.

Verification: build PASS; full frontend suite 1049/1049 before the new
test, materials/app/styles/architecture 404/404 with it. Browser at
575, 1400, 1859x900, 2560x1440: content 24 px from rail and right edge, no
horizontal overflow, no page errors; RapidOCR hides Scan rules and labels
regions Automatic.

## Follow-up (same day): pickers and "Automatic"

- Regression from the outline rule: it reached the inner input of the
  Source file / Profile pickers, drawing a frame inside the row. The rule
  now skips `.df-grouped-options` inputs; the separator before the chevron
  is hidden on Run, so a picker is one row (glass, text, chevron).
- User: "Automatic" says nothing - show the assigned value. A region
  without its own layout is read with the profile's default "auto", which
  Tesseract maps to PSM 6, the same as "block". Scan rules and preview
  labels now show "Block of lines" with its glyph and that tile is
  pressed. RapidOCR (no layouts) keeps "Automatic" on the preview.
- Build PASS; full frontend suite 1051/1051.

## Setup unified with Run (same day)

- Filter regions field: workspace outline (#3b4150) when not focused.
- Profile picker: separator before the chevron hidden, like Run.
- One place for the shown layout: `readTextLayout` / `textLayoutName` /
  `OCR_TEXT_LAYOUT_CHOICES` in profiles/schemas.ts, used by Run Scan rules
  and Profile OCR settings. "auto" and an inherited region show "Block of
  lines"; the layout picker offers the four real layouts (no "Automatic");
  the summary no longer says "Layout inherited". Saved data unchanged: a
  region keeps "auto" until the operator picks another layout. Short name
  of "sparse" is "Scattered" everywhere.
- Stale e2e (not in the unit suite): fe018-visual-qa expects the layout
  placeholder to start with "Automatic".
- Build PASS; full frontend suite 1051/1051.

## Setup preview height (same day)

- With full-width content the Setup picture (16:9 of the 9/12 column) made
  the page 936 px tall in a 1859x900 window. New token
  `--workspace-preview-max-height` (100dvh minus bar, content margins,
  switch, its gap, picture panel padding/border, tool row and its gap; never
  below the 279 px phone height) caps the picture box from 769 px up; the
  frame is fitted and centred inside (zoom/pan unchanged).
- Measured page height = window height at 1859x900, 1859x881, 1400x900,
  2560x1440, 1200x700, 1024x768, 769x900; phones stack as before.

## OCR engine choice (same day)

User: RapidOCR first, no engine selected by default; with Tesseract the
first scan-rule region must not be open or highlighted.

- Engines listed with RapidOCR first (`FIRST_OCR_ENGINE`); no engine is
  pre-selected - the backend default is no longer pressed. Run asks for one
  ("Choose an OCR engine.") together with the other missing choices when
  any engine is available; the request carries the chosen `ocr_engine`.
- No engine chosen: no Scan rules, preview labels are the region names.
- Scan rules: every region starts folded.
- Tests updated for the explicit choice and folded regions; build PASS,
  full frontend suite 1051/1051.

## Run preview height (2026-11-30)

User: remove the side bar that suggests scrolling on /run. At 1859x881 the
Run page was 936 px tall (picture taller than the window); only Setup had the
`--workspace-preview-max-height` cap. Run's preview now has it from 769 px up.
No engine chosen (the default state): the page fits at 1859x881, 1859x900,
1400x900, 2560x1440, 769x900. It still scrolls when the content is really
longer than the window: Scan rules with an engine that reads the layout,
windows lower than ~810 px, phones.

## Layout jump when the page scrollbar appears (2026-11-30)

User: moving between pages the layout jumped sideways, and must not do so
even when the scrollbar shows. Hiding the bar (first attempt) was replaced:
`html { scrollbar-gutter: stable }` reserves the bar's 15 px on every page.
Measured with a real classic scrollbar at 1400x640: without the gutter,
Upload -> Profile moved the content right edge 1376 -> 1361 and the
Upload/Profile/Run switch 597 -> 589; with it every page has content
76-1361, top bar 0-1385, and Run + Tesseract (page starts to scroll) keeps
1361 before and after. Also OK at 1400x900, 1859x881, 1200x700, 800x600.
A page that does not scroll shows an empty dark strip where the bar would be.
The e2e fe023-shell spec about the bar reaching the window edge is stale.

## Review: class picker closed, groups folded (2026-11-30)

User: selecting a box in Review drew odd yellow half-frames around the Box
class field and opened its list; the list must stay closed after a selection
and its inner groups folded.
- Cause: `AnnotationPopover` gave the picker `autoFocus`; focus opens the list
  and `:focus-within` drew the 2 px focus ring 2 px outside the field, which
  the panel clips on both sides - only the lines above and below remained.
- Selecting an existing box: picker closed, not focused, no ring. A box that
  was just drawn still takes the cursor (the class must be named at once).
- Groups (Custom, Numbers, Letters, Symbols) always start folded; a search
  still opens the matching groups.
- The ring inside the Box panel is drawn inside the field border (offset -2px)
  so it is never clipped.
- Known effect: after a "class already exists, winner unknown" conflict the
  filter is cleared and the groups are folded, so the blocking class has to
  be unfolded by hand.
- Tests: `src/test/classPicker.ts` (`openClassGroups`, `classOption`) opens the
  field and unfolds the groups like a person; 3 popover tests rewritten for
  the new behaviour (closed on selection, focused and folded for a drawn box,
  a search shows matches in folded groups). Build PASS, full suite passes.

## Box panel at the foot of the Review column (2026-11-30)

User: move the Box panel down. Column order is now Annotations, Repeat
Previous, Box (JSX move in FrameEditor.tsx, no CSS change). The class list
opens downward inside the panel, so below ~900 px of window height the page
scrolls to reach Delete / Change class (the gutter is stable, no layout jump).

## Box panel at the foot of the Review column (2026-11-30)

User: move the Box panel down. Column order is now Annotations, Repeat
Previous, Box (JSX move in FrameEditor.tsx, no CSS change). The class list
opens downward inside the panel, so below ~900 px of window height the page
scrolls to reach Delete / Change class (the gutter is stable, no layout jump).
Two FE-027 tests that asserted "Box above Annotations" now assert the new order.

### Korekta menu na ekranie Profile

- [x] Komponenty i interakcje: usunąć akcję Profile OCR settings z AppMenu oraz przypisany Dialog. Sprawdzić menu dla edytowanego i nowego profilu oraz testy reguł skanowania kroku Run.
- [x] Układ (GRID-01/02), typografia (FONTSIZE, LHEIGHT, TYPO), kolory (COLOR), obrysy (BORDER, RADIUS), cienie (SHADOW) i stany przycisków (COLOR-07, OPACITY) pochodzą z istniejącego menu. Usunięcie pozycji nie wymaga nowych stylów ani tokenów.

## Layout fills the whole window (2026-11-30)

User pointed at the right edge of Setup: the layout did not use the whole
page. Cause: `scrollbar-gutter: stable` on `html` reserves 15 px outside the
layout; on a page that does not scroll it stays an empty strip, the top bar
stops 15 px short of the window edge and the right margin (39 px) is larger
than the left one (24 px). That strip cannot be painted.
Fix: the document no longer scrolls. `.df-shell` is exactly 100dvh; the content
area (`.df-shell__main`, position: relative) scrolls with `scrollbar-gutter:
stable`, so the gutter lies inside the app frame, under the top bar, and the
top bar and the icon rail reach the window edges. The right padding of the
content area is `24px - scrollbar width` (`--scrollbar-width`, measured once
in AppShell with a probe), so the layout is 24 px from the window edge on both
sides, with or without a scrollbar. No layout jump: the gutter is always
reserved. Replaces the html gutter of the previous entry.
Checked at 1400x640, 1400x900, 1859x881, 1200x700, 800x600, 575x800 on Upload,
Profile, Run, Annotations and Review: content right gap 24 px everywhere,
top bar to the window edge, rail to the bottom, no document scroll, wheel
scrolls the content area (Run + Tesseract keeps its right edge).
Stale e2e: specs that assert `window.scrollY` / the document scrollbar
(fe023-shell, visual-qa Space/pan tests) must target `.df-shell__main`.

## Review: Box panel bottom = zoom tools bottom (2026-12-01)

User underlined the bottom of the zoom tool row against the bottom of the Box
panel: they ended on different lines (Box 892 / tools 862 at 1897x928, and the
gap changed with the window), because the picture had a window-derived height
and the left column a content-derived one.
From 576 px the picture spans the navigator and left-column rows with
`min-height` (the old height formula) and `align-self: stretch`; the left
column is a flex column stretched to the same height, and the Box panel has
`margin-block-start: auto`, so it ends where the tools end.
The Box panel keeps `--review-box-min-height` (176 px, its filled state), so the
picture does not change size when a box is selected.
Checked on the 61-frame run at 1897x928, 1859x881, 1400x900, 1400x640,
1200x700, 800x700, 2560x1440: Box bottom = tool row bottom, picture height
unchanged by selecting a box. Build PASS, 1049 tests pass.
