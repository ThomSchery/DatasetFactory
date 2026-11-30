"""Fit RapidOCR's estimated character cells to bright, connected HUD glyphs."""

from __future__ import annotations

from collections import Counter
from dataclasses import replace

from PIL import Image

from backend.app.engines.definition import BBox
from backend.app.engines.definition.ocr_mapping import OcrCandidate

# These characters normally have one connected stroke in HUD fonts. Disconnected
# punctuation (e.g. a colon) needs a different model to retain all its strokes.
_SINGLE_COMPONENT = frozenset("0123456789/-")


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


def fit_hud_glyphs(
    image: Image.Image, candidates: tuple[OcrCandidate, ...]
) -> tuple[OcrCandidate, ...]:
    if not any(item.char in _SINGLE_COMPONENT for item in candidates):
        return candidates

    import cv2
    import numpy as np

    # Work on the original pixels. Testing the darkest RGB channel suppresses
    # coloured score plates that are bright in just one or two channels.
    intensity = np.asarray(image.convert("RGB")).min(axis=2)
    mask = (intensity >= 170).astype(np.uint8)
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
        if patch.max() < 205 or float(patch.max()) - float(np.median(edges)) < 48:
            continue
        glyphs.append(BBox(x, y, w, h))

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
                result[i] = replace(candidates[i], bbox_local=glyphs[j])
                del remaining[i]
        remaining = {
            i: [(score, j) for score, j in options if j not in claimed]
            for i, options in remaining.items()
        }
    return tuple(result)
