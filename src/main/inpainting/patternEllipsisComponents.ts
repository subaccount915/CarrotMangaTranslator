import type { PixelRect } from "./maskGeometry";

export function sourceHasEllipsis(text: string): boolean {
  return /[.．・･·](?:\s*[.．・･·]){2}|[…⋯︙]/u.test(text);
}

type EllipsisDot = {
  pixels: number[];
  x: number;
  y: number;
  diameter: number;
};

/** Only compact dark marks on a pale background can override speck removal. */
export function resolveEllipsisDot(
  pixels: number[],
  luminances: Float32Array,
  rect: PixelRect,
  focus: PixelRect,
  maxDiameter: number,
): EllipsisDot | undefined {
  if (pixels.length < 4 || pixels.length > maxDiameter ** 2) return;
  const bounds = componentBounds(pixels, rect.w);
  const diameter = Math.max(bounds.w, bounds.h);
  if (
    diameter > maxDiameter ||
    Math.min(bounds.w, bounds.h) < Math.max(2, diameter * 0.6) ||
    pixels.length < bounds.w * bounds.h * 0.5
  )
    return;
  const x = bounds.x + (bounds.w - 1) / 2;
  const y = bounds.y + (bounds.h - 1) / 2;
  if (
    rect.x + bounds.x < focus.x ||
    rect.y + bounds.y < focus.y ||
    rect.x + bounds.x + bounds.w > focus.x + focus.w ||
    rect.y + bounds.y + bounds.h > focus.y + focus.h ||
    !hasLightPaperAroundDot(bounds, luminances, rect)
  )
    return;
  const ink =
    pixels.reduce((sum, pixel) => sum + luminances[pixel], 0) / pixels.length;
  return ink < 155 ? { pixels, x, y, diameter } : undefined;
}

function componentBounds(pixels: number[], width: number): PixelRect {
  let left = width;
  let right = 0;
  let top = Infinity;
  let bottom = 0;
  for (const pixel of pixels) {
    const x = pixel % width;
    const y = Math.floor(pixel / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

function hasLightPaperAroundDot(
  dot: PixelRect,
  luminances: Float32Array,
  rect: PixelRect,
): boolean {
  const x = dot.x + Math.floor(dot.w / 2);
  const y = dot.y + Math.floor(dot.h / 2);
  return [
    [dot.x - 2, y],
    [dot.x + dot.w + 1, y],
    [x, dot.y - 2],
    [x, dot.y + dot.h + 1],
  ].every(
    ([px, py]) =>
      px >= 0 &&
      py >= 0 &&
      px < rect.w &&
      py < rect.h &&
      luminances[py * rect.w + px] >= 190,
  );
}

export function restoreAlignedEllipsisDots(
  mask: Uint8Array,
  dots: EllipsisDot[],
): number {
  let added = 0;
  for (const axis of ["x", "y"] as const) {
    const ordered = [...dots].sort((a, b) => a[axis] - b[axis]);
    for (let index = 0; index < ordered.length; index++) {
      const center = ordered[index];
      const before = findAdjacentDot(ordered, index, -1, axis);
      const after = findAdjacentDot(ordered, index, 1, axis);
      if (!before || !after) continue;
      const firstGap = center[axis] - before[axis];
      const secondGap = after[axis] - center[axis];
      if (Math.abs(firstGap - secondGap) > Math.min(firstGap, secondGap) * 0.35)
        continue;
      added +=
        addDot(mask, before) + addDot(mask, center) + addDot(mask, after);
    }
  }
  return added;
}

function addDot(mask: Uint8Array, dot: EllipsisDot): number {
  let added = 0;
  for (const pixel of dot.pixels) {
    if (!mask[pixel]) added++;
    mask[pixel] = 1;
  }
  return added;
}

function findAdjacentDot(
  dots: EllipsisDot[],
  index: number,
  step: -1 | 1,
  axis: "x" | "y",
): EllipsisDot | undefined {
  const center = dots[index];
  const cross = axis === "x" ? "y" : "x";
  for (let next = index + step; next >= 0 && next < dots.length; next += step) {
    const dot = dots[next];
    const gap = Math.abs(dot[axis] - center[axis]);
    if (gap > center.diameter * 4.5) break;
    if (
      gap >= center.diameter * 1.25 &&
      dot.diameter >= center.diameter * 0.65 &&
      dot.diameter <= center.diameter * 1.55 &&
      Math.abs(dot[cross] - center[cross]) <= center.diameter * 0.55
    )
      return dot;
  }
}
