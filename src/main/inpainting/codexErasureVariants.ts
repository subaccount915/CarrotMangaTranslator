import { PNG } from "pngjs";
import type { PixelRect } from "./maskGeometry";

export function assertCodexCropGeometry(
  page: { width: number; height: number },
  crop: PNG,
  rect: PixelRect,
) {
  if (
    !rect ||
    ![rect.x, rect.y, rect.w, rect.h].every(Number.isSafeInteger) ||
    rect.w !== crop.width ||
    rect.h !== crop.height ||
    rect.x < 0 ||
    rect.y < 0 ||
    rect.x + rect.w > page.width ||
    rect.y + rect.h > page.height
  )
    throw new Error("Codex 반환 영역의 픽셀 좌표가 작업 페이지와 다릅니다.");
}

/** Immutable crop variants, with local source pixels restored at exactly the redacted coordinates. */
export function composeCodexErasureVariants(
  page: { original: PNG; before: PNG; hidden?: Uint8Array },
  crop: PNG,
  rect: PixelRect,
) {
  const { original, before, hidden } = page;
  const { width } = before;
  assertCodexCropGeometry(before, crop, rect);

  const returned = new PNG({ width: rect.w, height: rect.h });
  crop.data.copy(returned.data);
  const edited =
    before === original
      ? undefined
      : new PNG({ width: rect.w, height: rect.h });
  let hasPreviousEdits = false;
  let unrestored: { coverage: PNG; pixels: PNG } | undefined;
  for (let y = 0; y < rect.h; y++) {
    for (let x = 0; x < rect.w; x++) {
      const sourcePixel = (y + rect.y) * width + x + rect.x;
      const dst = (y * rect.w + x) * 4;
      const src = sourcePixel * 4;
      if (hidden?.[sourcePixel]) {
        unrestored ??= {
          coverage: new PNG({ width: rect.w, height: rect.h }),
          pixels: new PNG({ width: rect.w, height: rect.h }),
        };
        unrestored.coverage.data.fill(255, dst, dst + 4);
        crop.data.copy(unrestored.pixels.data, dst, dst, dst + 4);
        original.data.copy(returned.data, dst, src, src + 4);
      }
      if (!edited) continue;
      const changed =
        before.data.readUInt32LE(src) !== original.data.readUInt32LE(src);
      hasPreviousEdits ||= changed;
      if (changed) before.data.copy(edited.data, dst, src, src + 4);
      else returned.data.copy(edited.data, dst, dst, dst + 4);
    }
  }
  return {
    returned,
    withEdits: hasPreviousEdits ? edited : undefined,
    unrestored,
  };
}

/** Both masked variants use the exact saved write footprint and preserve the current page alpha. */
export function applyCodexErasureCrop(
  working: PNG,
  crop: PNG,
  rect: PixelRect,
  support?: PNG,
) {
  assertCodexCropGeometry(working, crop, rect);
  if (!support) {
    PNG.bitblt(crop, working, 0, 0, crop.width, crop.height, rect.x, rect.y);
    return;
  }
  assertCodexCropGeometry(working, support, rect);
  for (let y = 0; y < rect.h; y++) {
    for (let x = 0; x < rect.w; x++) {
      const src = (y * crop.width + x) * 4;
      const dst = ((rect.y + y) * working.width + rect.x + x) * 4;
      if (support.data[src + 3] && crop.data[src + 3] && working.data[dst + 3])
        crop.data.copy(working.data, dst, src, src + 3);
    }
  }
}
