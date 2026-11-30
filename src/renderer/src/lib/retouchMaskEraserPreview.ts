import type { RetouchLivePoint } from "./retouchLiveGeometry";

function findPath(stage: HTMLElement): SVGPathElement | null {
  return stage.querySelector<SVGPathElement>("[data-retouch-live-mask-eraser]");
}

export function clearLiveMaskEraser(stage: HTMLElement): void {
  findPath(stage)?.setAttribute("d", "");
}

function renderLiveMaskEraser(
  stage: HTMLElement,
  points: readonly RetouchLivePoint[],
  last: RetouchLivePoint | null,
  reset: boolean,
  radius: number,
): RetouchLivePoint | null {
  const path = findPath(stage);
  if (!path) return null;
  let d = reset ? "" : (path.getAttribute("d") ?? "");
  if (reset) last = null;
  path.setAttribute("stroke-width", String(radius * 2));
  for (const point of points) {
    d += last
      ? ` L ${point.x} ${point.y}`
      : ` M ${point.x} ${point.y} l 0.01 0`;
    last = point;
  }
  path.setAttribute("d", d);
  return last;
}

export function renderMaskEraserPreview(
  stage: HTMLElement,
  preview: {
    pendingPoints: RetouchLivePoint[];
    lastDrawnPoint: RetouchLivePoint | null;
    resetBeforeDraw: boolean;
    style: { radiusPx: number };
  },
): void {
  preview.lastDrawnPoint = renderLiveMaskEraser(
    stage,
    preview.pendingPoints,
    preview.lastDrawnPoint,
    preview.resetBeforeDraw,
    preview.style.radiusPx,
  );
  preview.pendingPoints.length = 0;
  preview.resetBeforeDraw = false;
}
