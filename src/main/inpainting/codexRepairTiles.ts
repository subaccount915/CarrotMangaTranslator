import { dilateBinaryMaskDisk } from "./patternMaskMorphology";
import { CodexRepairGeometryError } from "./codexRepairComposite";
import type { CodexRepairRequest, InpaintingEngine } from "./inpaintingEngine";
import type { CodexErasureTarget } from "../application/codexTypesettingContracts";
import { bboxOverlapRatio } from "../../shared/geometry";
import { maskBoundsInRect } from "./imageRaster";
import {
  alignRectToMultiple,
  expandRect,
  rectHasMask,
  resolveContextTiles,
  type ContextTile,
  type PixelRect,
} from "./maskGeometry";

import { fitsCodexPaintCanvas } from "../pipeline/codexPaintCanvas";

export function codexMaskValue(
  mask: Uint8Array | undefined,
  at: number,
): number {
  return mask?.[at] ?? 0;
}

/** Split elongated native context before generation to avoid reframed tall crops. */
export function planCodexRepairTiles(
  window: PixelRect,
  width: number,
  height: number,
  mask: Uint8Array,
  mode?: "region" | "paint",
): ContextTile[] {
  const crop = expandRect(
    window,
    width,
    height,
    Math.max(48, Math.ceil(Math.max(window.w, window.h) * 0.35)),
  );
  if (mode === "paint" && !fitsCodexPaintCanvas(crop.w, crop.h))
    return resolveContextTiles(crop, width, height, 1024, 64, 1).filter(
      ({ writeBounds }) => rectHasMask(mask, width, writeBounds),
    );
  const short = Math.min(crop.w, crop.h);
  if (Math.max(crop.w, crop.h) <= short * 2)
    return [{ cropBounds: crop, writeBounds: crop }];
  // Existing native context tiling; no synthetic padding or output reframing.
  // Keep overlap inside 2:1 as well. The 821x2000 and 407x1181 real SFX
  // failures were legal requests, but ImageGen reframed their tall context.
  return resolveContextTiles(
    crop,
    width,
    height,
    Math.floor(short * 1.6),
    Math.floor(short * 0.15),
    1,
  )
    .filter(({ writeBounds }) => rectHasMask(mask, width, writeBounds))
    .map((tile) => {
      const { cropBounds } = tile;
      const long = Math.max(cropBounds.w, cropBounds.h);
      if (long <= Math.min(cropBounds.w, cropBounds.h) * 2) return tile;
      // A short final strip still needs enough native context. Expand its
      // input only; the disjoint write bounds continue to own each pixel once.
      return {
        ...tile,
        cropBounds: alignRectToMultiple(
          cropBounds,
          width,
          height,
          Math.ceil(long / 2),
        ),
      };
    });
}

/** On a rejected large painted area, retry at most two disjoint write regions. */
export function planCodexRegistrationRetry(
  tile: ContextTile,
  width: number,
  height: number,
  mask: Uint8Array,
): ContextTile[] {
  const bounds = maskBoundsInRect(mask, width, tile.writeBounds);
  if (!bounds || Math.max(bounds.w, bounds.h) < 256) return [];
  const horizontal = bounds.w >= bounds.h;
  const firstSize = Math.floor((horizontal ? bounds.w : bounds.h) / 2);
  const writes = horizontal
    ? [
        { ...bounds, w: firstSize },
        { ...bounds, x: bounds.x + firstSize, w: bounds.w - firstSize },
      ]
    : [
        { ...bounds, h: firstSize },
        { ...bounds, y: bounds.y + firstSize, h: bounds.h - firstSize },
      ];
  if (writes.some((write) => !rectHasMask(mask, width, write))) return [];
  const tiles = writes.map((writeBounds) => {
    const context = Math.max(
      48,
      Math.ceil(Math.max(writeBounds.w, writeBounds.h) * 0.15),
    );
    let cropBounds = expandRect(writeBounds, width, height, context);
    const long = Math.max(cropBounds.w, cropBounds.h);
    if (long > Math.min(cropBounds.w, cropBounds.h) * 2)
      cropBounds = alignRectToMultiple(
        cropBounds,
        width,
        height,
        Math.ceil(long / 2),
      );
    return { cropBounds, writeBounds };
  });
  return tiles.every(
    ({ cropBounds }) =>
      fitsCodexPaintCanvas(cropBounds.w, cropBounds.h) &&
      cropBounds.w * cropBounds.h < tile.cropBounds.w * tile.cropBounds.h * 0.9,
  )
    ? tiles
    : [];
}

export function prepareCodexRepairMask(
  mask: Uint8Array,
  width: number,
  height: number,
  options: Parameters<InpaintingEngine["inpaint"]>[5],
) {
  const mode = options?.codexMaskMode ?? "paint";
  const feather = Math.max(
    0,
    Math.min(24, Math.round(options?.featherPx ?? 8)),
  );
  return {
    mode,
    feather,
    paintedCore: mode === "paint" ? mask : undefined,
    mask:
      mode === "paint"
        ? dilateBinaryMaskDisk(mask, width, height, feather)
        : mask,
  };
}

/** A neighboring reading crossing the window is context, not another erase target. */
export function prepareCodexErasureTargets(
  targets: CodexErasureTarget[] | undefined,
  cropBounds: PixelRect,
  window: PixelRect,
): CodexErasureTarget[] | undefined {
  return targets
    ?.filter(
      (target) =>
        bboxOverlapRatio(target.bounds, window) === 1 &&
        bboxOverlapRatio(target.bounds, cropBounds) > 0,
    )
    .map((target) => ({
      ...target,
      bounds: {
        ...target.bounds,
        x: target.bounds.x - cropBounds.x,
        y: target.bounds.y - cropBounds.y,
      },
    }));
}

/** Roll back earlier tiles of a held block before the next block reads this page. */
export async function applyCodexRepairTiles(
  request: CodexRepairRequest,
  tiles: ContextTile[],
  partial: { bounds: PixelRect[]; index: number; before?: Buffer } | undefined,
  apply: (tile: ContextTile, index: number) => Promise<void>,
) {
  try {
    for (const [tileIndex, tile] of tiles.entries()) {
      request.signal.throwIfAborted();
      await apply(tile, tileIndex);
    }
  } catch (error) {
    request.signal.throwIfAborted();
    if (!partial || !(error instanceof CodexRepairGeometryError)) throw error;
    const { bounds, index, before } = partial;
    const area = bounds[index];
    // The page counts modified pixels per block. A shared write area could
    // otherwise cause a rejected block to be reported as completed.
    if (
      bounds.some((peer, i) => i !== index && bboxOverlapRatio(area, peer) > 0)
    )
      throw error;
    if (before) {
      for (let y = 0; y < area.h; y++)
        before.copy(
          request.bitmap,
          ((area.y + y) * request.width + area.x) * 4,
          y * area.w * 4,
          (y + 1) * area.w * 4,
        );
    }
    return error;
  }
}
