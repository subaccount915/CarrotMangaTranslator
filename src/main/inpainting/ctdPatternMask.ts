import type { TranslationBlock } from "../../shared/textTypes";
import type {
  AutomaticTextMaskEvidence,
  InpaintingEngine,
  InpaintingWindowMask,
} from "./inpaintingEngine";
import { mergeMaskIntoPage, type PixelRect } from "./maskGeometry";
import { projectWindowMask } from "./bubbleLayoutConstraintMask";
import { resolveOutlinedCtdMask } from "./ctdOutlinedMask";
import { dilateBinaryMaskDisk } from "./patternMaskMorphology";
import { protectUnselectedPatternText } from "./patternBlockEligibility";
import { maskComponents } from "./rasterMasks";
import { resolveOutlinedHeadingMask } from "./outlinedHeadingMask";

export type CtdPageMask = AutomaticTextMaskEvidence & {
  mode: NonNullable<InpaintingEngine["automaticMask"]>["mode"];
};

type PageRaster = { width: number; height: number; bitmap: Buffer };

type CarrotCandidate = {
  windowMask: InpaintingWindowMask;
  filledFallback?: true;
  ellipsis?: InpaintingWindowMask;
};
type BlockOptions = PageRaster &
  Parameters<typeof protectUnselectedPatternText>[1] & {
    sourceRect: PixelRect;
    block: Pick<TranslationBlock, "type" | "sourceText">;
  };

export function resolveCtdBlockDetection(
  pageMask: CtdPageMask,
  options: BlockOptions,
  detectCarrot: () => CarrotCandidate,
) {
  const { block, sourceRect } = options;
  const baseline = resolveCtdBlockMask(
    pageMask,
    options,
    sourceRect,
    detectCarrot,
  );
  const heading =
    pageMask.mode === "hybrid" && block.type === "nonsolid"
      ? resolveOutlinedHeadingMask(block.sourceText, sourceRect, options)
      : undefined;
  const windowMask = heading
    ? mergeSupportedHeadingMask(heading, baseline)
    : baseline;
  return {
    usedOtsu: false,
    windowMask: protectUnselectedPatternText(windowMask, options),
  };
}

function mergeSupportedHeadingMask(
  heading: InpaintingWindowMask,
  baseline: InpaintingWindowMask,
): InpaintingWindowMask {
  const candidate = projectWindowMask(baseline, heading.bounds);
  const overlap = candidate.reduce(
    (sum, pixel, i) => sum + pixel * heading.data[i],
    0,
  );
  const baselineArea = baseline.data.reduce((sum, pixel) => sum + pixel, 0);
  // Keep detector detail only when nearly all of its mask follows the title.
  if (overlap < baselineArea * 0.87) return heading;
  return {
    bounds: heading.bounds,
    data: heading.data.map((pixel, i) => pixel | candidate[i]),
  };
}

/** Clip CTD pixels to the saved OCR box before adding any heuristic evidence. */
export function resolveCtdBlockMask(
  pageMask: CtdPageMask,
  page: PageRaster,
  bounds: PixelRect,
  detectCarrot: () => CarrotCandidate,
): InpaintingWindowMask {
  const pageBounds = { x: 0, y: 0, w: page.width, h: page.height };
  const ctd = projectWindowMask(
    { bounds: pageBounds, data: pageMask.data },
    bounds,
  );
  if (pageMask.mode === "ballons-ctd") return { bounds, data: ctd };

  const carrot = detectCarrot();
  const recovered = pageMask.recovered
    ? projectWindowMask(
        { bounds: pageBounds, data: pageMask.recovered },
        bounds,
      )
    : undefined;
  const outlineSeed =
    carrot.filledFallback && !ctd.includes(1) && recovered ? recovered : ctd;
  const outlined = resolveOutlinedCtdMask(
    outlineSeed,
    bounds,
    page.bitmap,
    page.width,
  );
  if (outlined) return { bounds, data: outlined };
  if (carrot.filledFallback) return carrot.windowMask;
  const mask = resolveHybridGlyphMask(ctd, bounds, carrot);
  return recovered
    ? mergeSupportedRecovery(ctd, recovered, bounds, mask)
    : mask;
}

function resolveHybridGlyphMask(
  ctd: Uint8Array,
  bounds: PixelRect,
  carrot: CarrotCandidate,
): InpaintingWindowMask {
  const glyphs = projectWindowMask(carrot.windowMask, bounds);
  if (!ctdHasSufficientCoverage(ctd, glyphs, carrot)) return carrot.windowMask;
  const fringe = dilateBinaryMaskDisk(ctd, bounds.w, bounds.h, 2);
  const ellipsis =
    carrot.ellipsis && projectWindowMask(carrot.ellipsis, bounds);
  return {
    bounds,
    data: ctd.map((pixel, index) =>
      pixel || ellipsis?.[index] || (glyphs[index] && fringe[index]) ? 1 : 0,
    ),
  };
}

function mergeSupportedRecovery(
  ctd: Uint8Array,
  recovered: Uint8Array,
  bounds: PixelRect,
  mask: InpaintingWindowMask,
): InpaintingWindowMask {
  if (!recovered.some((pixel, index) => pixel > ctd[index])) return mask;
  const selected = projectWindowMask(mask, bounds);
  const local = { x: 0, y: 0, w: bounds.w, h: bounds.h };
  // A recovered component must substantially overlap already selected ink.
  // Only its additional pixels inside this OCR box can extend the write mask.
  for (const { rect, data, area } of maskComponents(
    recovered,
    bounds.w,
    bounds.h,
    1,
  )) {
    const existing = projectWindowMask({ bounds: local, data: selected }, rect);
    const overlap = data.reduce(
      (sum, pixel, index) => sum + pixel * existing[index],
      0,
    );
    if (overlap < area * 0.5 || overlap === area) continue;
    const refined = projectWindowMask({ bounds: local, data: ctd }, rect);
    const additional = data.map((pixel, index) =>
      pixel && !refined[index] ? 1 : 0,
    );
    mergeMaskIntoPage(selected, bounds.w, rect, additional);
  }
  const additional = projectWindowMask({ bounds, data: selected }, mask.bounds);
  return {
    bounds: mask.bounds,
    data: mask.data.map((pixel, index) => pixel | additional[index]),
  };
}

function ctdHasSufficientCoverage(
  ctd: Uint8Array,
  glyphs: Uint8Array,
  carrot: CarrotCandidate,
): boolean {
  let glyphsCovered = 0;
  for (let index = 0; index < ctd.length; index++)
    glyphsCovered += ctd[index] * glyphs[index];
  return (
    glyphsCovered > 0 &&
    glyphsCovered >=
      carrot.windowMask.data.reduce((total, pixel) => total + pixel, 0) * 0.8
  );
}
