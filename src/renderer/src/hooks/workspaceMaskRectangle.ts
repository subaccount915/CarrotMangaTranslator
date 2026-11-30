import {
  MAX_MASK_RUNS,
  MAX_MASK_STROKES,
} from "../../../shared/ipcSchemaPrimitives";
import type {
  InpaintingMaskRun,
  InpaintingMaskStroke,
} from "../../../shared/inpaintingTypes";
import { appI18n } from "../appI18n";
import type { UseWorkspaceInpaintingPointerHandlersOptions } from "./workspaceInpaintingPointerTypes";
import type { RetouchShapeDrawing } from "./workspaceRetouchShapeGesture";

/** Remove a dragged rectangle from the mask without touching page pixels. */
export function subtractWorkspaceMaskRectangle(
  options: UseWorkspaceInpaintingPointerHandlersOptions,
  shape: RetouchShapeDrawing,
): void {
  const page = options.selectedPage;
  const pageId = options.selectedPageIdRef.current;
  if (!page || page.id !== pageId) return;
  const before = options.patternMaskStrokesByPage[pageId] ?? [];
  if (!before.length) return;
  const x1 = Math.max(0, Math.floor(Math.min(shape.start.x, shape.end.x)));
  const y1 = Math.max(0, Math.floor(Math.min(shape.start.y, shape.end.y)));
  const x2 = Math.min(
    page.width,
    Math.ceil(Math.max(shape.start.x, shape.end.x)),
  );
  const y2 = Math.min(
    page.height,
    Math.ceil(Math.max(shape.start.y, shape.end.y)),
  );
  if (x1 >= x2 || y1 >= y2) return;
  const needed = Math.ceil((y2 - y1) / MAX_MASK_RUNS);
  if (before.length + needed > MAX_MASK_STROKES) {
    options.pushStatus(
      appI18n.t("inpainting.textMask.limit", { ns: "renderer" }),
    );
    return;
  }
  const strokes: InpaintingMaskStroke[] = [];
  for (let start = y1; start < y2; start += MAX_MASK_RUNS) {
    const runs: InpaintingMaskRun[] = [];
    for (let y = start; y < Math.min(y2, start + MAX_MASK_RUNS); y++)
      runs.push([y, x1, x2]);
    strokes.push({ runs, subtract: true });
  }
  const after = [...before, ...strokes];
  options.setPatternMaskStrokesByPage({
    ...options.patternMaskStrokesByPage,
    [pageId]: after,
  });
  options.onPatternMaskChange(pageId, before, after);
}
