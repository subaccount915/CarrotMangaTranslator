import type { MangaPage } from "../../shared/libraryTypes";
import type {
  ImageDecodeFallback,
  PatternPageInpaintingOptions,
} from "./inpaintingTypes";
import { loadPageImage } from "./imageIO";
import {
  buildPatternPageMask,
  type PatternMaskContext,
} from "./patternPageMask";

type PatternWorkingBitmap = {
  assetPath: string;
  bitmap: Buffer;
  height: number;
  width: number;
};

export async function createPatternMaskContext(
  page: MangaPage,
  working: PatternWorkingBitmap,
  options: PatternPageInpaintingOptions,
): Promise<PatternMaskContext> {
  const detector = options.inpaintingEngine?.automaticMask;
  const automaticMask =
    detector && options.inpaintingEngine?.model !== "codex"
      ? {
          mode: detector.mode,
          ...(await detector.detect(
            await resolveAutomaticMaskSource(
              page,
              working,
              options.decodeFallback,
            ),
            working.width,
            working.height,
            options.signal,
          )),
        }
      : undefined;
  return buildPatternPageMask({
    blockId: options.blockId,
    blockIds: options.blockIds,
    page,
    bitmap: working.bitmap,
    collectSourceGlyphEvidence: false,
    width: working.width,
    height: working.height,
    automaticMask,
    mode:
      options.inpaintingEngine?.model === "codex"
        ? "codex-region"
        : !automaticMask &&
            (options.inpaintingEngine?.model === "flux-klein" ||
              options.typographySegmentation)
          ? "flux-region"
          : "glyph",
    bubbleLayoutConstraintBlockIds: options.bubbleLayoutConstraintBlockIds,
    excludedBlockIds: options.excludedBlockIds,
    sharedInpaintGroupIdsByBlock: options.sharedInpaintGroupIdsByBlock,
    typographySegmentation: options.typographySegmentation,
    sourceEraseConstraintsByBlock: options.sourceEraseConstraintsByBlock,
    signal: options.signal,
  });
}

async function resolveAutomaticMaskSource(
  page: MangaPage,
  working: PatternWorkingBitmap,
  decodeFallback?: ImageDecodeFallback,
): Promise<Buffer> {
  if (page.imagePath === working.assetPath) return working.bitmap;
  const original = await loadPageImage(page.imagePath, decodeFallback);
  const size = original.getSize();
  if (size.width !== working.width || size.height !== working.height)
    throw new Error(
      "CTD requires matching original and inpainted page dimensions.",
    );
  return original.toBitmap();
}
