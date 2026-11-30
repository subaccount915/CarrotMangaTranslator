import { randomUUID } from "node:crypto";
import { rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PNG } from "pngjs";
import { renameWithTransientRetry } from "../libraryStore/storage";
import { assertCodexCropGeometry } from "./codexErasureVariants";
import type { PixelRect } from "./maskGeometry";
import type { CapturedCodexImage } from "./inpaintingEngine";

type PatchPage = { original: PNG; before: PNG; hidden?: Uint8Array };
type RejectedPatch = Parameters<CapturedCodexImage["saveRejectedPatch"]>[0];

export const maskedCodexFilename = "masked.png";

export async function hasCodexRejectedPatch(
  directory: string,
): Promise<boolean> {
  try {
    return (await stat(join(directory, maskedCodexFilename))).isFile();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

/** The compositor supplies exact RGBA plus its write mask. Alpha zero is reserved
 * for untouched pixels on disk; eligible partial alpha is stored unmodified. */
export async function saveCodexRejectedPatch(
  directory: string,
  rect: PixelRect,
  page: PatchPage,
  patch: RejectedPatch,
): Promise<boolean> {
  const pixels = PNG.sync.read(patch.png);
  assertCodexCropGeometry(page.before, pixels, rect);
  if (
    page.original.width !== page.before.width ||
    page.original.height !== page.before.height ||
    (page.hidden &&
      page.hidden.length !== page.before.width * page.before.height) ||
    patch.writeMask.length !== pixels.width * pixels.height
  )
    throw new Error("Codex 강제 적용 마스크의 크기가 다릅니다.");
  if (!restrictToWritablePixels(pixels, patch.writeMask, page, rect))
    return false;
  const temporary = join(directory, ".pending-masked-" + randomUUID());
  try {
    await writeFile(temporary, PNG.sync.write(pixels), {
      mode: 0o600,
      flag: "wx",
    });
    await renameWithTransientRetry(
      temporary,
      join(directory, maskedCodexFilename),
    );
  } finally {
    await rm(temporary, { force: true });
  }
  return true;
}

function restrictToWritablePixels(
  pixels: PNG,
  writeMask: Uint8Array,
  page: PatchPage,
  rect: PixelRect,
) {
  let hasPixels = false;
  for (let y = 0; y < rect.h; y++) {
    for (let x = 0; x < rect.w; x++) {
      const at = y * rect.w + x;
      const pageAt = (y + rect.y) * page.before.width + x + rect.x;
      const offset = at * 4;
      const alpha = pageAt * 4 + 3;
      if (
        writeMask[at] &&
        !page.hidden?.[pageAt] &&
        page.before.data[alpha] &&
        page.original.data[alpha] &&
        pixels.data[offset + 3]
      ) {
        hasPixels = true;
      } else {
        pixels.data.fill(0, offset, offset + 4);
      }
    }
  }
  return hasPixels;
}
