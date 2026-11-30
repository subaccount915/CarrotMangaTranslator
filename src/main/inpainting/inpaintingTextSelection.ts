import type {
  InpaintingMaskRun,
  InpaintingTextMaskRequest,
} from "../../shared/inpaintingTypes";
import { loadPageImage } from "./imageIO";
import type { ImageDecodeFallback } from "./inpaintingTypes";
import { buildPatternTextMask } from "./patternTextMask";

export async function selectInpaintingTextMask(
  { imagePath, start, end }: InpaintingTextMaskRequest,
  decodeFallback?: ImageDecodeFallback,
): Promise<InpaintingMaskRun[]> {
  const source = await loadPageImage(imagePath, decodeFallback);
  const size = source.getSize();
  const x = Math.max(0, Math.floor(Math.min(start.x, end.x)));
  const y = Math.max(0, Math.floor(Math.min(start.y, end.y)));
  const w = Math.min(size.width, Math.ceil(Math.max(start.x, end.x))) - x;
  const h = Math.min(size.height, Math.ceil(Math.max(start.y, end.y))) - y;
  if (w < 3 || h < 3) return [];
  if (w * h > 1_048_576)
    throw new Error("Select a smaller text area, up to one megapixel.");
  const bitmap = source.crop({ x, y, width: w, height: h }).toBitmap();
  return detectInpaintingTextRuns(bitmap, { x, y, w, h });
}

export function detectInpaintingTextRuns(
  bitmap: Buffer,
  area: { x: number; y: number; w: number; h: number },
): InpaintingMaskRun[] {
  const { x, y, w, h } = area;
  const { mask } = buildPatternTextMask(
    bitmap,
    w,
    h,
    { x: 0, y: 0, w, h },
    Math.min(4, Math.max(1, Math.round(Math.min(w, h) / 32))),
  );
  const runs: InpaintingMaskRun[] = [];
  for (let row = 0; row < h; row += 1) {
    let start = -1;
    for (let column = 0; column <= w; column += 1) {
      if (column < w && mask[row * w + column])
        start = start < 0 ? column : start;
      else if (start >= 0) {
        runs.push([y + row, x + start, x + column]);
        start = -1;
      }
    }
  }
  return runs;
}
