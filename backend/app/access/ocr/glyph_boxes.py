"""Fit RapidOCR's estimated character cells to bright, connected HUD glyphs.

RapidOCR reports one box per character, but those boxes are estimates: it splits
the text line into cells, which drift by up to a whole character and are often
twice as tall as the glyph. Training data needs the glyph itself, so the boxes
are rebuilt from the pixels of the original crop in two passes:

1. every text row is aligned in reading order: the characters of the OCR lines
   on a row are paired, left to right, with the bright glyphs of that row. This
   survives cells that drift and lines that RapidOCR splits or reads twice;
2. what is left is matched cell by cell to the nearest glyph that fits it.

A character that neither pass can place keeps its OCR cell, for a person to
correct in Review.
"""

from __future__ import annotations

import string
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, replace
from typing import TYPE_CHECKING

from PIL import Image

from backend.app.engines.definition import BBox
from backend.app.engines.definition.ocr_mapping import OcrCandidate

if TYPE_CHECKING:
    import numpy as np
    from numpy.typing import NDArray


def _with_margin(box: BBox, mask: NDArray[np.uint8]) -> BBox:
    """Leave a small border around anti-aliased strokes, stopping at other ink."""
    height, width = mask.shape
    left, top = box.x, box.y
    right, bottom = left + box.width, top + box.height
    margin = max(1, min(3, round(box.height * 0.05)))
    for _ in range(margin):
        if left > 0 and not mask[top:bottom, left - 1].any():
            left -= 1
        if right < width and not mask[top:bottom, right].any():
            right += 1
        if top > 0 and not mask[top - 1, left:right].any():
            top -= 1
        if bottom < height and not mask[bottom, left:right].any():
            bottom += 1
    return BBox(left, top, right - left, bottom - top)


# These characters normally have one connected stroke in HUD fonts. Disconnected
# punctuation (e.g. a colon) needs a different model to retain all its strokes.
_SINGLE_COMPONENT = frozenset("0123456789/-")
# Characters a row alignment can place: one stroke each in a sans-serif HUD font,
# except those in _SPLIT, which are drawn in two parts and may take two glyphs.
_SPLIT = frozenset("ij:;!?%=")
_TWO_PARTS = frozenset(":;=")
_ROW_ALIGNABLE = frozenset(string.digits + string.ascii_letters + "/-") | _SPLIT


@dataclass(frozen=True)
class _Ink:
    mask: NDArray[np.uint8]
    glyphs: tuple[BBox, ...]


def _ink(
    intensity: NDArray[np.uint8], threshold: int = 170, *, core: int = 205, contrast: int = 48
) -> _Ink:
    import cv2
    import numpy as np

    mask = (intensity >= threshold).astype(np.uint8)
    if not mask.any():
        return _Ink(mask, ())
    _, _, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    glyphs: list[BBox] = []
    for left, top, width, height, area in stats[1:]:
        x, y, w, h, pixels = map(int, (left, top, width, height, area))
        if pixels < 5 or pixels < 0.10 * w * h:
            continue
        patch = intensity[y : y + h, x : x + w]
        # A nearly white plate with a darker glyph is background. Require both
        # a bright core and a contrasting surround before treating it as ink.
        surround = intensity[max(0, y - 1) : y + h + 1, max(0, x - 1) : x + w + 1]
        edges = np.concatenate((surround[0], surround[-1], surround[:, 0], surround[:, -1]))
        if patch.max() < core or float(patch.max()) - float(np.median(edges)) < contrast:
            continue
        glyphs.append(BBox(x, y, w, h))
    return _Ink(mask, tuple(glyphs))


def _text_contrast_inks(image: Image.Image) -> tuple[_Ink, ...]:
    import cv2
    import numpy as np

    # Translucent lettering can cross both dark and bright scenery within a word.
    # Subtract the local background before looking for connected strokes. Try
    # stronger edges first so a highlight beside a letter does not enlarge it.
    bright = np.asarray(image.convert("RGB")).min(axis=2)
    residual = np.asarray(cv2.subtract(bright, cv2.medianBlur(bright, 11)), dtype=np.uint8)
    return tuple(_ink(residual, level, core=52, contrast=12) for level in (40, 16))


def _inks(image: Image.Image) -> tuple[_Ink, ...]:
    import numpy as np

    # Work on the original pixels. Testing the darkest RGB channel suppresses
    # coloured score plates that are bright in just one or two channels.
    rgb = np.asarray(image.convert("RGB"))
    bright = rgb.min(axis=2)
    # In overtime the clock changes from white to red. Saturation alone
    # includes the red score plate, so retain the same size and contrast checks.
    red = rgb[:, :, 0]
    other = rgb[:, :, 1:].max(axis=2)
    vivid_red = np.where(red.astype(np.int16) - other >= 100, red, 0).astype(np.uint8)
    # A damage flash tints white HUD digits pink or orange: red stays near full,
    # green and blue drop. Pure red bars (green near zero) and grey or white
    # backgrounds (blue close to red) stay out.
    green = rgb[:, :, 1]
    blue = rgb[:, :, 2]
    warm = np.where(
        (red >= 200) & (green >= 90) & (red.astype(np.int16) - blue >= 40), red, 0
    ).astype(np.uint8)
    # Overcharged health turns the digits cyan: green and blue near full, red low.
    cool = np.where(
        (blue >= 200) & (blue.astype(np.int16) - red >= 60), np.minimum(green, blue), 0
    ).astype(np.uint8)
    # Last, white digits over a bright floor: the floor joins them at the usual
    # threshold, but only the digits themselves reach near-full brightness.
    return (_ink(bright), _ink(vivid_red), _ink(warm), _ink(cool), _ink(bright, 235))


def fit_hud_glyphs(
    image: Image.Image,
    lines: Sequence[Sequence[OcrCandidate]],
    allowed: frozenset[str] | None = None,
) -> tuple[OcrCandidate, ...]:
    """Fitted candidates in reading order, keeping only the `allowed` characters.

    `lines` holds every character the engine read, line by line, including the
    ones the region does not allow: they still occupy a glyph, and counting them
    is what lets a row be aligned in order.
    """
    keep = [[allowed is None or candidate.char in allowed for candidate in line] for line in lines]
    if not any(any(flags) for flags in keep):
        return ()
    result = [list(line) for line in lines]
    fitted = [[False] * len(line) for line in lines]

    inks: tuple[_Ink, ...] | None = None
    if any(
        candidate.char in _SINGLE_COMPONENT or candidate.char in _ROW_ALIGNABLE
        for line in lines
        for candidate in line
    ):
        inks = _inks(image)
        placed: set[int] = set()
        text_lines = {
            i
            for i, line in enumerate(lines)
            if sum(c.char in string.ascii_letters for c in line) >= 3
        }
        local_inks = _text_contrast_inks(image) if text_lines else ()
        for pass_index, ink in enumerate((*local_inks, *inks)):
            local = pass_index < len(local_inks)
            pending = [index for index, line in enumerate(lines) if line and index not in placed]
            if not pending:
                break
            for row_lines, glyphs in _rows_for_lines(lines, pending, ink):
                if local and text_lines.isdisjoint(row_lines):
                    continue
                sequence = [
                    (index, position)
                    for index in row_lines
                    for position in range(len(lines[index]))
                ]
                matches = _align_row([lines[i][p] for i, p in sequence], glyphs)
                # Texture also produces local contrast. Trust this pass only when
                # it accounts for almost the entire OCR row in reading order.
                if local and sum(m is not None for m in matches) < 0.85 * len(matches):
                    continue
                accepted: set[int] = set()
                for index in row_lines:
                    found = [
                        match for (i, _), match in zip(sequence, matches, strict=True) if i == index
                    ]
                    # A line is trusted to this ink only when most of it was found.
                    if 2 * sum(match is not None for match in found) < len(found):
                        continue
                    accepted.add(index)
                    placed.add(index)
                    for position, match in enumerate(found):
                        if match is not None:
                            result[index][position] = replace(
                                lines[index][position], bbox_local=_with_margin(match, ink.mask)
                            )
                            fitted[index][position] = True
                _drop_seam_duplicates(sequence, matches, lines, accepted, keep, fitted)

    # Cell-by-cell matching for what the row pass left, among the glyphs it did not take.
    pending_cells = [
        (index, position)
        for index, line in enumerate(lines)
        for position, candidate in enumerate(line)
        if keep[index][position]
        and not fitted[index][position]
        and candidate.char in _SINGLE_COMPONENT
    ]
    if pending_cells and inks is not None:
        taken = {
            result[index][position].bbox_local
            for index, flags in enumerate(fitted)
            for position, done in enumerate(flags)
            if done
        }
        for ink in inks:
            cells = tuple(result[index][position] for index, position in pending_cells)
            free = tuple(
                glyph for glyph in ink.glyphs if _with_margin(glyph, ink.mask) not in taken
            )
            matched = _match_cells(cells, free, ink.mask)
            if any(matched[i] is not cells[i] for i in range(len(cells))):
                for (index, position), candidate in zip(pending_cells, matched, strict=True):
                    result[index][position] = candidate
                break

    return tuple(
        candidate
        for index, line in enumerate(result)
        for position, candidate in enumerate(line)
        if keep[index][position]
    )


def _drop_seam_duplicates(
    sequence: Sequence[tuple[int, int]],
    matches: Sequence[BBox | None],
    lines: Sequence[Sequence[OcrCandidate]],
    accepted: set[int],
    keep: list[list[bool]],
    fitted: list[list[bool]],
) -> None:
    """Forget a character read twice where two OCR lines of one row meet.

    RapidOCR sometimes ends one line and starts the next with the same glyph
    ("FRAGGED" + "DLuqAtMe"). Only one of the two can own the glyph; the other
    would become a second, misplaced annotation of the same character.
    """
    for k, (index, position) in enumerate(sequence):
        if index not in accepted or matches[k] is not None or fitted[index][position]:
            continue
        char = lines[index][position].char
        for neighbour in (k - 1, k + 1):
            if not 0 <= neighbour < len(sequence) or matches[neighbour] is None:
                continue
            other_index, other_position = sequence[neighbour]
            if other_index != index and lines[other_index][other_position].char == char:
                keep[index][position] = False
                break


def _union(boxes: Sequence[BBox]) -> BBox:
    left = min(box.x for box in boxes)
    top = min(box.y for box in boxes)
    right = max(box.x + box.width for box in boxes)
    bottom = max(box.y + box.height for box in boxes)
    return BBox(left, top, right - left, bottom - top)


def _rows(glyphs: Sequence[BBox]) -> list[list[BBox]]:
    """Group glyphs into text rows: glyphs that share a top line or a baseline.

    Tall glyphs seed the rows first, so the small "/100" beside a large health value
    joins the row of that value (they share the baseline) rather than starting its
    own, while a number from another HUD layer that merely overlaps the row does not.
    """

    def fits(glyph: BBox, row_top: float, row_bottom: float) -> float | None:
        top, bottom = glyph.y, glyph.y + glyph.height
        tolerance = 0.2 * (row_bottom - row_top)
        overlap = min(bottom, row_bottom) - max(top, row_top)
        aligned = abs(top - row_top) <= tolerance or abs(bottom - row_bottom) <= tolerance
        enough = overlap >= 0.6 * min(glyph.height, row_bottom - row_top)
        return overlap if enough and aligned else None

    rows: list[list[BBox]] = []
    seeds: list[tuple[float, float]] = []
    for glyph in sorted(glyphs, key=lambda box: -box.height):
        for index, (row_top, row_bottom) in enumerate(seeds):
            if fits(glyph, row_top, row_bottom) is not None:
                rows[index].append(glyph)
                break
        else:
            rows.append([glyph])
            seeds.append((glyph.y, glyph.y + glyph.height))

    # A tall seed may be two shapes stuck together. Re-measure every row by the
    # median top and bottom of its members and place each glyph again against that.
    def median(values: list[int]) -> float:
        ordered = sorted(values)
        middle = len(ordered) // 2
        return ordered[middle] if len(ordered) % 2 else (ordered[middle - 1] + ordered[middle]) / 2

    spans = [(median([g.y for g in row]), median([g.y + g.height for g in row])) for row in rows]
    regrouped: list[list[BBox]] = [[] for _ in spans]
    for glyph in glyphs:
        best: tuple[float, int] | None = None
        for index, (row_top, row_bottom) in enumerate(spans):
            overlap = fits(glyph, row_top, row_bottom)
            if overlap is not None and (best is None or overlap > best[0]):
                best = (overlap, index)
        if best is None:
            regrouped.append([glyph])
        else:
            regrouped[best[1]].append(glyph)
    return [row for row in regrouped if row]


def _rows_for_lines(
    lines: Sequence[Sequence[OcrCandidate]], pending: Sequence[int], ink: _Ink
) -> list[tuple[list[int], list[BBox]]]:
    """Each text row of `ink` with the OCR lines that sit on it, left to right.

    Cells may be twice as tall as the glyph and shifted, so a line is placed on the
    row that holds the vertical centre of most of its cells.
    """
    has_dash = any(candidate.char == "-" for index in pending for candidate in lines[index])
    glyphs = [
        glyph
        for glyph in ink.glyphs
        # Bars and plates under the digits are wider than tall; a "-" is the exception.
        if glyph.width <= 1.3 * glyph.height or has_dash
    ]
    rows = _rows(glyphs)
    members: dict[int, list[int]] = {}
    for index in pending:
        cells = [candidate.bbox_local for candidate in lines[index]]
        best: tuple[int, int, int] | None = None
        for number, row in enumerate(rows):
            top = min(glyph.y for glyph in row)
            bottom = max(glyph.y + glyph.height for glyph in row)
            inside = sum(top <= cell.y + cell.height / 2 <= bottom for cell in cells)
            area = sum(
                max(0, min(cell.x + cell.width, glyph.x + glyph.width) - max(cell.x, glyph.x))
                * max(0, min(cell.y + cell.height, glyph.y + glyph.height) - max(cell.y, glyph.y))
                for cell in cells
                for glyph in row
            )
            if best is None or (inside, area) > best[:2]:
                best = (inside, area, number)
        if best is not None and 2 * best[0] >= len(cells):
            members.setdefault(best[2], []).append(index)

    grouped: list[tuple[list[int], list[BBox]]] = []
    for number, indices in members.items():
        indices.sort(key=lambda i: min(candidate.bbox_local.x for candidate in lines[i]))
        cells = [candidate.bbox_local for i in indices for candidate in lines[i]]
        span = _union(cells)
        pitch = span.width / len(cells)
        window = [
            glyph
            for glyph in rows[number]
            if span.x - 0.6 * pitch
            <= glyph.x + glyph.width / 2
            <= span.x + span.width + 0.6 * pitch
        ]
        # Specks of a motion streak are no glyphs. Cells run up to two and a half
        # times the height of a large digit, and the small "/100" is 0.6 of one.
        tallest = max((glyph.height for glyph in window), default=0)
        cell_height = sorted(cell.height for cell in cells)[len(cells) // 2]
        floor = max(0.3 * tallest, 0.15 * cell_height)
        window = sorted(
            (glyph for glyph in window if glyph.height >= floor or has_dash),
            key=lambda glyph: glyph.x,
        )
        if window:
            grouped.append((indices, window))
    return grouped


_SKIP_CHAR = 0.9
_SKIP_GLYPH = 0.6
_MAX_OFFSET = 1.2


def _align_row(candidates: Sequence[OcrCandidate], glyphs: Sequence[BBox]) -> list[BBox | None]:
    """The glyph of each character in reading order, None where none is certain.

    An order-preserving alignment: each character takes one glyph (or two, for a
    character drawn in parts or a glyph broken by blur), and characters or glyphs
    with no partner are skipped at a cost. Positions are compared in character
    widths, both as read and after stretching the cells over the glyphs, because
    RapidOCR's cells can be shifted or squeezed as a whole; the cheaper reading wins.
    """
    count = len(candidates)
    if count == 0 or not glyphs:
        return [None] * count
    if not any(candidate.char in _ROW_ALIGNABLE for candidate in candidates):
        return [None] * count
    cells = [candidate.bbox_local for candidate in candidates]
    span = _union(cells)
    glyph_span = _union(glyphs)
    pitch = max(1.0, span.width / count)

    def centre(box: BBox) -> float:
        return box.x + box.width / 2

    readings = [
        (
            [(centre(cell) - span.x) / pitch for cell in cells],
            [(centre(glyph) - span.x) / pitch for glyph in glyphs],
        )
    ]
    # Stretching assumes the glyphs cover the same text as the cells; with glyphs
    # missing it would spread the few found over the whole line.
    if abs(len(glyphs) - count) <= 1:
        readings.append(
            (
                [(centre(cell) - span.x) / max(1, span.width) * count for cell in cells],
                [
                    (centre(glyph) - glyph_span.x) / max(1, glyph_span.width) * count
                    for glyph in glyphs
                ],
            )
        )
    best_cost = float("inf")
    best: list[BBox | None] = [None] * count
    for cell_pos, glyph_pos in readings:
        cost, matches = _dp_align(candidates, glyphs, cell_pos, glyph_pos, pitch)
        if cost < best_cost:
            best_cost, best = cost, matches
    return best


def _dp_align(
    candidates: Sequence[OcrCandidate],
    glyphs: Sequence[BBox],
    cell_pos: Sequence[float],
    glyph_pos: Sequence[float],
    pitch: float,
) -> tuple[float, list[BBox | None]]:
    n, m = len(candidates), len(glyphs)
    inf = float("inf")
    cost = [[inf] * (m + 1) for _ in range(n + 1)]
    step: list[list[tuple[int, int, BBox | None] | None]] = [[None] * (m + 1) for _ in range(n + 1)]
    cost[0][0] = 0.0
    for i in range(n + 1):
        for j in range(m + 1):
            here = cost[i][j]
            if here == inf:
                continue
            if i < n and here + _SKIP_CHAR < cost[i + 1][j]:
                cost[i + 1][j] = here + _SKIP_CHAR
                step[i + 1][j] = (i, j, None)
            if j < m and here + _SKIP_GLYPH < cost[i][j + 1]:
                cost[i][j + 1] = here + _SKIP_GLYPH
                step[i][j + 1] = (i, j, None)
            if i == n:
                continue
            char = candidates[i].char
            split = char in _SPLIT
            # A character outside the known shapes (a misread such as a CJK sign)
            # still covers a glyph; it may take one, at a price, so it does not
            # block the row.
            unknown = 0.0 if char in _ROW_ALIGNABLE else 0.4
            for take in (1, 2):
                if j + take > m:
                    break
                # Two dots or two bars are never one glyph, unless blur joins them.
                if take == 1 and char in _TWO_PARTS:
                    continue
                parts = glyphs[j : j + take]
                box = parts[0] if take == 1 else _union(parts)
                if take == 2 and parts[1].x > parts[0].x + parts[0].width + 0.25 * pitch:
                    continue
                is_dash = char == "-" and box.height < 0.5 * box.width
                if box.width > 1.7 * pitch and not is_dash:
                    continue
                offset = abs(sum(glyph_pos[j : j + take]) / take - cell_pos[i])
                if offset > _MAX_OFFSET:
                    continue
                extra = 0.0
                if take == 1 and split:
                    extra = 0.5
                elif take == 2 and not split:
                    extra = 0.6
                total = here + offset + extra + unknown
                if total < cost[i + 1][j + take]:
                    cost[i + 1][j + take] = total
                    step[i + 1][j + take] = (i, j, box)
    # Walk back, recording the path: ("char", i, box) or ("glyph", j, None) for a skip.
    path: list[tuple[str, int, BBox | None]] = []
    i, j = n, m
    while (i, j) != (0, 0):
        previous = step[i][j]
        if previous is None:
            return inf, [None] * n
        pi, pj, taken = previous
        path.append(("glyph", pj, None) if pi == i else ("char", pi, taken))
        i, j = pi, pj
    path.reverse()

    matches: list[BBox | None] = [None] * n
    for kind, index, taken in path:
        if kind == "char":
            matches[index] = taken
    # A glyph skipped inside the stretch the line's cells cover is most likely a
    # character the OCR did not read; the matched characters on either side of it
    # could own it just as well, so neither is certain.
    # Both readings measure from the left edge of the first cell, in character widths.
    first, last = 0.0, float(n)
    matched_at = [k for k, (kind, _, box) in enumerate(path) if kind == "char" and box]
    for k, (kind, index, _) in enumerate(path):
        if kind != "glyph" or not first <= glyph_pos[index] <= last:
            continue
        before = [p for p in matched_at if p < k]
        after = [p for p in matched_at if p > k]
        if before:
            matches[path[before[-1]][1]] = None
        if after:
            matches[path[after[0]][1]] = None
    return cost[n][m], matches


def _match_distance(cell: BBox, glyph: BBox, char: str) -> float | None:
    # Includes the small "/100" on the same baseline as the large health value.
    min_height = 0.08 if char == "-" else 0.28
    if not min_height * cell.height <= glyph.height <= 1.2 * cell.height:
        return None
    if glyph.width > 1.7 * cell.width:
        return None
    if char == "-" and glyph.width < 2 * glyph.height:
        return None
    if char != "-" and glyph.width > 1.3 * glyph.height:
        return None

    overlap = min(cell.x + cell.width, glyph.x + glyph.width) - max(cell.x, glyph.x)
    if overlap < 0.4 * min(cell.width, glyph.width):
        return None
    dx = abs((glyph.x + glyph.width / 2) - (cell.x + cell.width / 2)) / cell.width
    dy = abs((glyph.y + glyph.height / 2) - (cell.y + cell.height / 2)) / cell.height
    if dx > 0.6 or dy > 0.35:
        return None
    return dx + dy


def _match_cells(
    candidates: tuple[OcrCandidate, ...], glyphs: tuple[BBox, ...], mask: NDArray[np.uint8]
) -> tuple[OcrCandidate, ...]:
    # Reserve clear matches first. A shifted cell between two digits can become
    # unambiguous once its neighbour has claimed one of the two components.
    remaining: dict[int, list[tuple[float, int]]] = {}
    for index, candidate in enumerate(candidates):
        if candidate.char in _SINGLE_COMPONENT:
            remaining[index] = sorted(
                (distance, j)
                for j, glyph in enumerate(glyphs)
                if (distance := _match_distance(candidate.bbox_local, glyph, candidate.char))
                is not None
            )

    result = list(candidates)
    while remaining:
        choices = {
            i: options[0][1]
            for i, options in remaining.items()
            if options and (len(options) == 1 or options[1][0] - options[0][0] > 0.14)
        }
        counts = Counter(choices.values())
        claimed = {j for j, count in counts.items() if count == 1}
        if not claimed:
            break
        for i, j in choices.items():
            if j in claimed:
                result[i] = replace(candidates[i], bbox_local=_with_margin(glyphs[j], mask))
                del remaining[i]
        remaining = {
            i: [(score, j) for score, j in options if j not in claimed]
            for i, options in remaining.items()
        }
    return tuple(result)
