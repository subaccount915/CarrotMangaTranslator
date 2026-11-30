import { nativeImage } from "electron";
import { PNG } from "pngjs";
import type {
  CapturedCodexImage,
  CodexRepairRequest,
} from "./inpaintingEngine";
import type { Raster } from "../pipeline/codexTypesettingPixelSampling";
import type { PixelRect } from "./maskGeometry";

type Repair = { output: Raster; difference: { opacity: Float64Array } };

/** Both automatic paste and manual override consume the same native pixels and write permissions. */
function visitCodexRepairPixels(
  request: CodexRepairRequest,
  rect: PixelRect,
  repair: Repair,
  write: (pixels: Buffer, local: number, page: number) => void,
) {
  const png = Object.assign(
    new PNG({ width: rect.w, height: rect.h }),
    repair.output,
  );
  const pixels = nativeImage.createFromBuffer(PNG.sync.write(png)).toBitmap();
  for (let y = 0; y < rect.h; y++) {
    for (let x = 0; x < rect.w; x++) {
      const local = y * rect.w + x;
      const page = (rect.y + y) * request.width + rect.x + x;
      if (repair.difference.opacity[local] && !request.protectedMask?.[page])
        write(pixels, local, page);
    }
  }
}

export function pasteCodexRepair(
  request: CodexRepairRequest,
  rect: PixelRect,
  repair: Repair,
) {
  visitCodexRepairPixels(request, rect, repair, (pixels, local, page) => {
    pixels.copy(request.bitmap, page * 4, local * 4, local * 4 + 4);
  });
}

export async function saveRejectedCodexPatch(
  captured: CapturedCodexImage,
  request: CodexRepairRequest,
  rect: PixelRect,
  repair: Repair,
): Promise<string | undefined> {
  const writeMask = new Uint8Array(rect.w * rect.h);
  const patch = Buffer.alloc(writeMask.length * 4);
  visitCodexRepairPixels(request, rect, repair, (pixels, local, page) => {
    const from = local * 4;
    const to = page * 4;
    if (
      !request.bitmap[to + 3] ||
      pixels.readUInt32LE(from) === request.bitmap.readUInt32LE(to)
    )
      return;
    writeMask[local] = 1;
    pixels.copy(patch, from, from, from + 4);
  });
  if (!writeMask.some(Boolean)) return undefined;
  const png = nativeImage
    .createFromBitmap(patch, { width: rect.w, height: rect.h })
    .toPNG();
  return (await captured.saveRejectedPatch({ png, writeMask }))
    ? captured.id
    : undefined;
}
