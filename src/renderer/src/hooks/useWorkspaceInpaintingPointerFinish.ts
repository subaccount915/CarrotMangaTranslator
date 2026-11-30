import { useSampledRetouch } from "../inpainting/sampledRetouchModel";
import { finishSampledGesture } from "./sampledRetouchGesture";
import { useCallback, type MutableRefObject, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { appI18n } from "../appI18n";
import type {
  InpaintingMaskRun,
  InpaintingMaskStroke,
} from "../../../shared/inpaintingTypes";
import { inpaintingGateway } from "../api/inpaintingGateway";
import { useEventCallback } from "./useEventCallback";
import {
  appendMaskStroke,
  constrainStrokeToLine,
  isMaskBrushTool,
  isMaskEraserTool,
  type ImagePoint,
} from "./workspaceInpaintingPointerState";
import type { ImagePointResolver } from "./useWorkspaceImagePointResolver";
import {
  commitWorkspaceRetouchShape,
  updateWorkspaceRetouchShape,
  type RetouchShapeDrawing,
} from "./workspaceRetouchShapeGesture";
import {
  finishRetouchStroke,
  replaceRetouchStrokePreview,
} from "../lib/retouchLiveOverlay";
import { releasePointerCaptureSafely } from "./workspacePointerCapture";
import { subtractWorkspaceMaskRectangle } from "./workspaceMaskRectangle";
import type {
  BrushRadiusDrag,
  UseWorkspaceInpaintingPointerHandlersOptions,
} from "./workspaceInpaintingPointerTypes";

export function useInpaintingPointerUp(
  options: UseWorkspaceInpaintingPointerHandlersOptions,
  getImagePixelPoint: ImagePointResolver["resolve"],
  shapeDrawingRef: MutableRefObject<RetouchShapeDrawing | null>,
  brushRadiusDragRef: MutableRefObject<BrushRadiusDrag | null>,
): (event: PointerEvent) => boolean {
  const sampled = useSampledRetouch();
  const selectText = useRectangularTextSelection(options);
  return useCallback(
    (event) => {
      if (finishBrushRadiusDrag(options, event, brushRadiusDragRef))
        return true;
      if (!options.inpaintingRetouchDrawingRef.current) return false;
      if (
        (options.inpaintingTool === "clone" ||
          options.inpaintingTool === "heal") &&
        sampled
      ) {
        releasePointerCaptureSafely(options.stageRef.current, event.pointerId);
        options.inpaintingRetouchDrawingRef.current = false;
        const end = getImagePixelPoint(event);
        if (end) options.appendRetouchPoint(end.point);
        const points = event.shiftKey
          ? constrainStrokeToLine(options.inpaintingRetouchPointsRef.current)
          : options.inpaintingRetouchPointsRef.current;
        options.inpaintingRetouchPointsRef.current = [];
        options.lastInpaintingRetouchPointRef.current = null;
        finishRetouchStroke(options.stageRef.current, Infinity);
        void finishSampledGesture(sampled, options, points);
      } else
        finishRetouchDrawing(
          options,
          event,
          getImagePixelPoint,
          shapeDrawingRef,
          selectText,
        );
      return true;
    },
    [
      brushRadiusDragRef,
      getImagePixelPoint,
      options,
      shapeDrawingRef,
      sampled,
      selectText,
    ],
  );
}

function useRectangularTextSelection(
  options: UseWorkspaceInpaintingPointerHandlersOptions,
): (shape: RetouchShapeDrawing) => void {
  const { t } = useTranslation("renderer");
  const applyTextSelection = useEventCallback(
    (
      pageId: string,
      imagePath: string,
      expected: InpaintingMaskStroke[] | undefined,
      runs: InpaintingMaskRun[],
    ) => {
      if (
        options.selectedPageIdRef.current !== pageId ||
        resolveMaskSelectionImage(options) !== imagePath ||
        options.patternMaskStrokesByPage[pageId] !== expected
      )
        return;
      if (runs.length === 0) {
        options.pushStatus(t("inpainting.textMask.empty"));
        return;
      }
      const before = expected ?? [];
      if (before.length >= 200) {
        options.pushStatus(t("inpainting.textMask.limit"));
        return;
      }
      const after = [...before, { runs }].slice(-200);
      options.setPatternMaskStrokesByPage({
        ...options.patternMaskStrokesByPage,
        [pageId]: after,
      });
      options.onPatternMaskChange(pageId, before, after);
    },
  );
  return (shape) => {
    const pageId = options.selectedPageIdRef.current;
    const imagePath = resolveMaskSelectionImage(options);
    if (!pageId || !imagePath) return;
    const expected = options.patternMaskStrokesByPage[pageId];
    void inpaintingGateway
      .selectInpaintingTextMask({
        imagePath,
        start: shape.start,
        end: shape.end,
      })
      .then((runs) => applyTextSelection(pageId, imagePath, expected, runs))
      .catch((error: unknown) => {
        console.error(error);
        options.pushStatus(t("inpainting.textMask.failed"));
      });
  };
}

function resolveMaskSelectionImage(
  options: UseWorkspaceInpaintingPointerHandlersOptions,
) {
  return options.selectedPageImagePath ?? options.selectedPage?.imagePath;
}

function finishBrushRadiusDrag(
  options: UseWorkspaceInpaintingPointerHandlersOptions,
  event: PointerEvent,
  dragRef: MutableRefObject<BrushRadiusDrag | null>,
): boolean {
  const drag = dragRef.current;
  if (!drag || event.pointerId !== drag.pointerId) return false;
  dragRef.current = null;
  releasePointerCaptureSafely(options.stageRef.current, event.pointerId);
  event.preventDefault();
  event.stopPropagation();
  return true;
}

function finishRetouchDrawing(
  options: UseWorkspaceInpaintingPointerHandlersOptions,
  event: PointerEvent,
  getImagePixelPoint: ImagePointResolver["resolve"],
  shapeDrawingRef: MutableRefObject<RetouchShapeDrawing | null>,
  selectText: (shape: RetouchShapeDrawing) => void,
): void {
  releasePointerCaptureSafely(options.stageRef.current, event.pointerId);
  options.inpaintingRetouchDrawingRef.current = false;
  const shapeDrawing = shapeDrawingRef.current;
  const shapeEnd = shapeDrawing ? getImagePixelPoint(event) : null;
  if (shapeDrawing && shapeEnd && options.stageRef.current) {
    updateWorkspaceRetouchShape(
      options.stageRef.current,
      shapeDrawing,
      shapeEnd,
    );
  }
  shapeDrawingRef.current = null;
  const points =
    !shapeDrawing && event.shiftKey
      ? finishStraightRetouchStroke(options, event, getImagePixelPoint)
      : options.inpaintingRetouchPointsRef.current;
  options.inpaintingRetouchPointsRef.current = [];
  options.lastInpaintingRetouchPointRef.current = null;
  if (shapeDrawing) {
    finishRetouchShape(options, shapeDrawing, event.type, selectText);
  } else {
    commitRetouchPoints(options, points, event.type);
  }
  finishRetouchStroke(
    options.stageRef.current,
    isMaskBrushTool(options.inpaintingTool) ||
      isMaskEraserTool(options.inpaintingTool)
      ? 0
      : 180,
  );
}

function finishRetouchShape(
  options: UseWorkspaceInpaintingPointerHandlersOptions,
  shape: RetouchShapeDrawing,
  eventType: string,
  selectText: (shape: RetouchShapeDrawing) => void,
): void {
  if (shape.selectText) {
    if (eventType !== "pointercancel") selectText(shape);
  } else if (shape.subtractMask) {
    if (eventType !== "pointercancel")
      subtractWorkspaceMaskRectangle(options, shape);
  } else {
    commitWorkspaceRetouchShape(options.applyRetouchOperation, shape);
  }
}

function finishStraightRetouchStroke(
  options: UseWorkspaceInpaintingPointerHandlersOptions,
  event: PointerEvent,
  getImagePixelPoint: ImagePointResolver["resolve"],
): ImagePoint[] {
  const resolved = getImagePixelPoint(event);
  if (resolved) options.appendRetouchPoint(resolved.point);
  const points = constrainStrokeToLine(
    options.inpaintingRetouchPointsRef.current,
  );
  options.inpaintingRetouchPointsRef.current = points;
  if (resolved && options.stageRef.current) {
    replaceRetouchStrokePreview(
      options.stageRef.current,
      points,
      resolved.geometry,
    );
  }
  return points;
}

function commitRetouchPoints(
  options: UseWorkspaceInpaintingPointerHandlersOptions,
  points: ImagePoint[],
  eventType: string,
): void {
  if (eventType === "pointercancel" && options.inpaintingTool === "mask-eraser")
    return;
  if (
    options.inpaintingTool === "brush" ||
    options.inpaintingTool === "eraser"
  ) {
    void options.applyRetouchOperation({
      geometry: {
        kind: "stroke",
        points,
        radiusPx: options.inpaintingBrushRadius,
      },
      mode: options.inpaintingTool === "brush" ? "paint" : "restore",
    });
    return;
  }
  if (!isMaskBrushTool(options.inpaintingTool) || points.length === 0) return;
  appendPatternMaskStroke(options, points);
}

function appendPatternMaskStroke(
  options: UseWorkspaceInpaintingPointerHandlersOptions,
  points: ImagePoint[],
): void {
  const pageId = options.selectedPageIdRef.current;
  if (!pageId) return;
  const before = options.patternMaskStrokesByPage[pageId] ?? [];
  if (before.length >= 200) {
    options.pushStatus(
      appI18n.t("inpainting.textMask.limit", { ns: "renderer" }),
    );
    return;
  }
  if (before.length === 0 && options.inpaintingTool === "mask-eraser") return;
  const next = appendMaskStroke(
    options.patternMaskStrokesByPage,
    pageId,
    points,
    options.inpaintingBrushRadius,
    options.inpaintingTool === "mask-eraser",
  );
  const after = next[pageId] ?? [];
  options.setPatternMaskStrokesByPage(next);
  options.onPatternMaskChange(pageId, before, after);
}
