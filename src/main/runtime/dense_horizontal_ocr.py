"""Conservative pixel-derived line crops for dense horizontal OCR paragraphs.

This is an internal recognition plan, never a change to user block geometry.
A single-column paragraph must supply repeated, wide, similarly sized ink rows
on a mostly uniform background. Ambiguous artwork/vertical text stays intact.
"""
from __future__ import annotations

import numpy as np
from PIL import Image, ImageOps


def _runs(active):
    indexes = np.flatnonzero(active)
    if not len(indexes):
        return []
    return [(int(part[0]), int(part[-1]) + 1) for part in
            np.split(indexes, np.flatnonzero(np.diff(indexes) > 1) + 1)]


def dense_horizontal_line_boxes(image: Image.Image) -> list[tuple[int, int, int, int]]:
    """Return inferred line boxes, or [] when there is no reliable paragraph.

    Gates are ratios to observed glyph height/density, not page coordinates.
    Eight rows deliberately restrict this fallback to long paragraphs; short
    manga dialogue keeps its established whole-block recognition path.
    """
    # Ignore the transport's optional pure-white outer padding when inferring
    # foreground polarity, especially for white text on dark paper. This removes
    # only empty border rows/columns; returned coordinates stay in source space.
    rgb = np.asarray(image.convert("RGB"))
    nonwhite = np.any(rgb != 255, axis=2)
    ys, xs = np.where(nonwhite)
    if not len(xs):
        return []
    origin_y = int(ys.min())
    analysis = image.crop((int(xs.min()), origin_y, int(xs.max()) + 1, int(ys.max()) + 1))
    gray = np.asarray(analysis.convert("L"), dtype=np.uint8)
    height, width = gray.shape
    if height < width or min(width, height) < 16:
        return []
    # Otsu separates text from paper without assuming white or a fixed shade.
    histogram = np.bincount(gray.ravel(), minlength=256).astype(float)
    weights = np.cumsum(histogram)
    moments = np.cumsum(histogram * np.arange(256))
    denominator = weights * (weights[-1] - weights)
    variance = np.divide((moments[-1] * weights - moments * weights[-1]) ** 2,
                         denominator, out=np.zeros(256), where=denominator > 0)
    threshold = int(np.argmax(variance))
    if variance[threshold] == 0:
        return []
    low = gray <= threshold
    # Both light and dark uniform paper are supported. Foreground must be the
    # minority; dense artwork does not have a reliable whitespace projection.
    ink = low if np.mean(low) <= 0.5 else ~low
    if np.mean(ink) > 0.3:
        return []
    row_runs = _runs(ink.sum(axis=1) >= max(1, width * 0.005))
    if len(row_runs) < 8:
        return []
    typical = float(np.median([end - start for start, end in row_runs]))
    if typical < 3:
        return []
    # A glyph can itself contain a blank scanline (e.g. る). Join only short
    # fragments separated by a sub-glyph gap. Normal line spacing is retained.
    merged = []
    for start, end in row_runs:
        if (merged and start - merged[-1][1] <= typical * 0.2 and
                min(end - start, merged[-1][1] - merged[-1][0]) < typical * 0.5):
            merged[-1] = (merged[-1][0], end)
        else:
            merged.append((start, end))
    heights = np.array([b - a for a, b in merged])
    typical = float(np.median(heights))
    if len(merged) < 8 or np.mean((heights >= typical * 0.6) & (heights <= typical * 1.6)) < 0.8:
        return []
    # Wide whitespace gutters persisting across the whole paragraph indicate
    # multiple text columns, not horizontal lines to concatenate top-to-bottom.
    columns = np.flatnonzero(ink.any(axis=0))
    gutters = _runs(~ink[:, int(columns[0]):int(columns[-1]) + 1].any(axis=0))
    if any(end - start >= max(1, int(typical / 2)) for start, end in gutters):
        return []
    spans = []
    for start, end in merged:
        xs = np.flatnonzero(ink[start:end].any(axis=0))
        if not len(xs):
            return []
        spans.append((int(xs[0]), int(xs[-1]) + 1))
    # Vertical columns have character-sized row spans. Require a substantial
    # majority of rows to be genuinely horizontal sentences, not stacked glyphs.
    if np.mean([(right - left) >= typical * 4 for left, right in spans]) < 0.8:
        return []
    densities = [float(np.mean(ink[start:end, left:right]))
                 for (start, end), (left, right) in zip(merged, spans)]
    if np.median(densities) > 0.65:
        return []
    gaps = np.array([merged[i + 1][0] - merged[i][1] for i in range(len(merged) - 1)])
    if np.median(gaps) < typical * 0.15 or np.median(gaps) > typical:
        return []
    # A background image with holes can mimic many rows. Genuine document rows
    # share a text margin; require a common left edge within a glyph width.
    lefts = np.array([span[0] for span in spans])
    if np.mean(np.abs(lefts - np.median(lefts)) <= typical) < 0.8:
        return []
    padding = max(1, round(typical * 0.06))
    return [(0, max(0, origin_y + start - padding), image.width,
             min(image.height, origin_y + end + padding)) for start, end in merged]


def dense_horizontal_crops(image: Image.Image) -> list[Image.Image]:
    """Keep one model padding margin even when the caller already padded.

    Extra OCR adds a 16px white border; Hayai's original crop path does not.
    Remove at most that existing pure-white side margin before reapplying the
    standard border. Only blank columns disappear; source ink is unchanged.
    """
    rgb = image.convert("RGB")
    pixels = np.asarray(rgb)
    blank = np.all(pixels == 255, axis=(0, 2))
    left = 0
    while left < min(16, rgb.width) and blank[left]:
        left += 1
    right = rgb.width
    while right > max(left, rgb.width - 16) and blank[right - 1]:
        right -= 1
    return [ImageOps.expand(rgb.crop((left, box[1], right, box[3])),
                            border=16, fill="white")
            for box in dense_horizontal_line_boxes(rgb)]
