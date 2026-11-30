import { buildLocalMask, maskBoundsInRect } from "./imageRaster";
import type { PixelRect } from "./maskGeometry";

/** Recover light outlines that the detector peeled away from the dark glyphs. */
export function resolveOutlinedCtdMask(
  seed: Uint8Array,
  bounds: PixelRect,
  bitmap: Buffer,
  pageWidth: number,
): Uint8Array | undefined {
  const { w, h } = bounds;
  const area = seed.reduce((sum, pixel) => sum + pixel, 0);
  if (area < seed.length * 0.1 || area > seed.length * 0.71) return undefined;
  const local = { x: 0, y: 0, w, h };
  const extent = maskBoundsInRect(seed, w, local);
  if (!extent || extent.w < w * 0.72 || extent.h < h * 0.72) return undefined;

  const radius = Math.min(13, Math.max(4, Math.round(Math.min(w, h) * 0.07)));
  const near = buildLocalMask(seed, w, local, radius);
  const surround = buildLocalMask(seed, w, local, radius + 5);
  const { halo, nearRatio, surroundRatio, haloArea } = measureLightOutline({
    seed,
    bounds,
    bitmap,
    pageWidth,
    near,
    surround,
  });
  // Thin lettering needs stronger separation from nearby pale artwork.
  const minimumContrast = radius < 8 ? 0.065 : 0.035;
  if (
    haloArea < area * 0.07 ||
    nearRatio < 0.24 ||
    surroundRatio > 0.64 ||
    nearRatio - surroundRatio < minimumContrast
  ) {
    return undefined;
  }

  const antialiasBand = buildLocalMask(halo, w, local, 2);
  return seed.map((pixel, index) => pixel | antialiasBand[index]);
}

function measureLightOutline({
  seed,
  bounds,
  bitmap,
  pageWidth,
  near,
  surround,
}: {
  seed: Uint8Array;
  bounds: PixelRect;
  bitmap: Buffer;
  pageWidth: number;
  near: Uint8Array;
  surround: Uint8Array;
}) {
  const halo = new Uint8Array(seed.length);
  let nearArea = 0;
  let haloArea = 0;
  let surroundArea = 0;
  let lightSurroundArea = 0;
  for (let index = 0; index < seed.length; index++) {
    if (seed[index] || !surround[index]) continue;
    const x = bounds.x + (index % bounds.w);
    const y = bounds.y + Math.floor(index / bounds.w);
    const offset = (y * pageWidth + x) * 4;
    const low = Math.min(
      bitmap[offset],
      bitmap[offset + 1],
      bitmap[offset + 2],
    );
    const high = Math.max(
      bitmap[offset],
      bitmap[offset + 1],
      bitmap[offset + 2],
    );
    const isLight = low >= 187 && high - low <= 33;
    if (near[index]) {
      nearArea++;
      if (isLight) {
        halo[index] = 1;
        haloArea++;
      }
    } else {
      surroundArea++;
      if (isLight) lightSurroundArea++;
    }
  }
  return {
    halo,
    haloArea,
    nearRatio: haloArea / Math.max(1, nearArea),
    surroundRatio: lightSurroundArea / Math.max(1, surroundArea),
  };
}
