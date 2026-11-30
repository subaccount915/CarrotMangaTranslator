import type { MangaPage } from "../../shared/libraryTypes";
import { projectWindowMask } from "./bubbleLayoutConstraintMask";
import type { InpaintingWindowMask } from "./inpaintingEngine";
import {
  bboxToPixelRect,
  expandRect,
  resolvePatternBlockMarginPx,
  resolvePatternDilationRadius,
} from "./maskGeometry";
import { buildPatternTextMask } from "./patternTextMask";

/** Keep the generous model context separate from the detected text write mask. */
export function resolveCodexTextWriteMask(
  options: { page: MangaPage; bitmap: Buffer; width: number; height: number },
  block: MangaPage["blocks"][number],
  regionMask: InpaintingWindowMask,
): InpaintingWindowMask {
  const sourceRect = bboxToPixelRect(block.bbox, options.page);
  const bounds = expandRect(
    sourceRect,
    options.width,
    options.height,
    resolvePatternBlockMarginPx(block, options.page),
  );
  const detected = buildPatternTextMask(
    options.bitmap,
    options.width,
    options.height,
    bounds,
    resolvePatternDilationRadius(block),
    { focusRect: sourceRect, ellipsisSource: block.sourceText },
  );
  if (!detected.count)
    throw new Error(
      "글자 영역을 안전하게 분리하지 못해 Codex 지우기를 적용하지 않았습니다. 글자에 맞게 직접 마스크를 그려 다시 시도해 주세요.",
    );
  const data = projectWindowMask(regionMask, bounds);
  for (let i = 0; i < data.length; i++)
    data[i] = data[i] && detected.mask[i] ? 1 : 0;
  const selected = data.reduce((sum, value) => sum + value, 0);
  if (!selected)
    throw new Error("선택 영역 안에서 지울 글자를 찾지 못했습니다.");
  const regionPixels = regionMask.data.reduce(
    (sum, value) => sum + Number(Boolean(value)),
    0,
  );
  if (regionPixels > 12000 && selected / regionPixels > 0.45)
    throw new Error(
      "글자와 주변 그림이 넓게 겹쳐 안전하게 분리하지 못했습니다. 글자에 맞게 직접 마스크를 그려 다시 시도해 주세요.",
    );
  return { bounds, data };
}
