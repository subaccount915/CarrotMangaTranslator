import { PNG } from "pngjs";
import type { CodexBoundaryPreview } from "../../shared/inpaintingTypes";
import type { Raster } from "../pipeline/codexTypesettingPixelSampling";
import type { registerTypesettingPatch } from "../pipeline/codexTypesettingRegistration";
import { maskBoundsInRect } from "./imageRaster";
import { expandRect, type PixelRect } from "./maskGeometry";

/** Keep both views in the same source coordinate system, before blending and tone matching. */
export function createCodexBoundaryPreview(
  {
    source,
    registered,
    paintedMask,
  }: { source: Raster; registered: Raster; paintedMask: Uint8Array },
  registration: ReturnType<typeof registerTypesettingPatch>,
  erase: PixelRect,
  crop: PixelRect,
  page: { width: number; height: number },
): CodexBoundaryPreview {
  const cell = registration.maskBoundary?.failedBounds;
  const side = registration.boundary.failedBounds;
  const full = { x: 0, y: 0, w: source.width, h: source.height };
  const focus =
    cell ?? side ?? maskBoundsInRect(paintedMask, source.width, full) ?? erase;
  const kind: CodexBoundaryPreview["kind"] = cell
    ? "mask-cell"
    : side
      ? "side"
      : "erase";
  const context = expandRect(focus, source.width, source.height, 32);
  const onPage = (box: PixelRect) => ({
    ...box,
    x: box.x + crop.x,
    y: box.y + crop.y,
  });
  return {
    kind,
    workArea: crop,
    pageWidth: page.width,
    pageHeight: page.height,
    focus: onPage(focus),
    context: onPage(context),
    sourceUrl: cropDataUrl(source, context),
    registeredUrl: cropDataUrl(registered, context),
  };
}

function cropDataUrl(image: Raster, rect: PixelRect): string {
  const scale = Math.min(1, 192 / Math.max(rect.w, rect.h));
  const width = Math.max(1, Math.round(rect.w * scale));
  const height = Math.max(1, Math.round(rect.h * scale));
  const preview = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    const sy = rect.y + Math.floor(((y + 0.5) * rect.h) / height);
    for (let x = 0; x < width; x++) {
      const sx = rect.x + Math.floor(((x + 0.5) * rect.w) / width);
      const from = (sy * image.width + sx) * 4;
      preview.data.set(
        image.data.subarray(from, from + 4),
        (y * width + x) * 4,
      );
    }
  }
  return "data:image/png;base64," + PNG.sync.write(preview).toString("base64");
}
