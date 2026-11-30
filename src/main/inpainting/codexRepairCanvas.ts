import type { NativeImage } from "electron";
import { PNG } from "pngjs";
import {
  compositeCodexRepair,
  CodexRepairCoverageError,
} from "./codexRepairComposite";
import type { PixelRect } from "./maskGeometry";
import type { CodexRepairRequest } from "./inpaintingEngine";

/** Keep the existing stretch path, then try unexpanded portions of the same output. */
export function fitCodexGeneratedCanvas(
  generated: NativeImage,
  original: PNG,
  erase: PixelRect,
  mask: {
    permission: Uint8Array;
    core?: Uint8Array;
    compositePermission?: Uint8Array;
  },
  mode: CodexRepairRequest["mode"],
  aspectMismatch: boolean,
  recovery?: Parameters<typeof compositeCodexRepair>[7],
) {
  const size = generated.getSize();
  const composite = (image: NativeImage) =>
    compositeCodexRepair(
      original,
      PNG.sync.read(image.toPNG()),
      erase,
      mask.permission,
      mode,
      mask.core,
      mask.compositePermission,
      recovery,
    );
  if (size.width === original.width && size.height === original.height)
    return { repair: composite(generated), canvasFit: "native" };
  const repair = composite(
    generated.resize({
      width: original.width,
      height: original.height,
      quality: "best",
    }),
  );
  const bounds = repair.cropBounds;
  const fit = bounds
    ? `crop:${Math.round((bounds.x * original.width) / bounds.w)},${Math.round((bounds.y * original.height) / bounds.h)}`
    : "stretch";
  const stretched = { repair, canvasFit: fit };
  if (!aspectMismatch) return stretched;

  const scale = Math.max(
    original.width / size.width,
    original.height / size.height,
  );
  const width = Math.max(original.width, Math.round(size.width * scale));
  const height = Math.max(original.height, Math.round(size.height * scale));
  const scaled = generated.resize({ width, height, quality: "best" });
  // An expanded canvas may narrowly pass after stretching while a crop matches exactly.
  let best = repair.registration.accepted ? stretched : undefined;
  for (const fraction of [0, 0.5, 1]) {
    const x = Math.round((width - original.width) * fraction);
    const y = Math.round((height - original.height) * fraction);
    const candidate = scaled.crop({
      x,
      y,
      width: original.width,
      height: original.height,
    });
    try {
      const fitted = composite(candidate);
      if (
        fitted.registration.accepted &&
        (!best ||
          (fitted.registration.contextErrorAfter <
            best.repair.registration.contextErrorAfter &&
            (!best.repair.cropBounds ||
              fitted.registration.contextErrorAfter === 0)))
      )
        best = { repair: fitted, canvasFit: `crop:${x},${y}` };
    } catch (error) {
      if (!(error instanceof CodexRepairCoverageError)) throw error;
    }
  }
  return best ?? stretched;
}
