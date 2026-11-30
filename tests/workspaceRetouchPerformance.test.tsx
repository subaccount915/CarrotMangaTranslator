import { SampledRetouchProvider } from "../src/renderer/src/inpainting/SampledRetouchProvider";
// @vitest-environment jsdom

import React, {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { InpaintingMaskStroke } from "../src/shared/inpaintingTypes";
import type { MangaPage } from "../src/shared/libraryTypes";
import { useWorkspaceInpaintingPointerHandlers } from "../src/renderer/src/hooks/useWorkspaceInpaintingPointerHandlers";
import type { InpaintingTool } from "../src/renderer/src/inpainting/inpaintingTypes";

type RetouchHarnessApi = {
  appendRetouchPoint: ReturnType<typeof vi.fn>;
  applyRetouchOperation: ReturnType<typeof vi.fn>;
  getBounds: ReturnType<typeof vi.fn>;
  getMasks: () => Record<string, InpaintingMaskStroke[]>;
  getPoints: () => Array<{ x: number; y: number }>;
  getRenderCount: () => number;
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("workspace retouch pointer performance", () => {
  it("clears the live mask immediately when a stroke is committed", () => {
    const frames = installAnimationFrameController();
    const api = renderRetouchHarness("mask");
    const stage = screen.getByTestId("retouch-stage");
    const canvas = document.createElement("canvas");
    canvas.dataset.retouchLiveCanvas = "";
    canvas.hidden = true;
    const context = {
      arc: vi.fn(),
      beginPath: vi.fn(),
      clearRect: vi.fn(),
      fill: vi.fn(),
      lineTo: vi.fn(),
      moveTo: vi.fn(),
      restore: vi.fn(),
      save: vi.fn(),
      setTransform: vi.fn(),
      stroke: vi.fn(),
    };
    Object.defineProperty(canvas, "getContext", { value: () => context });
    stage.append(canvas);
    fireEvent.pointerDown(stage, { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(stage, { clientX: 40, clientY: 40, pointerId: 1 });
    frames.flush();
    expect(canvas.hidden).toBe(false);
    fireEvent.pointerUp(stage, { clientX: 40, clientY: 40, pointerId: 1 });
    expect(api.current.getMasks()["page-1"]).toHaveLength(1);
    expect(canvas.hidden).toBe(true);
    expect(context.clearRect).toHaveBeenCalled();
  });
  it("does not change the mask when a rectangle gesture is cancelled", () => {
    installAnimationFrameController();
    const api = renderRetouchHarness("mask-eraser-rectangle");
    const stage = screen.getByTestId("retouch-stage");
    fireEvent.pointerDown(stage, { clientX: 10, clientY: 12, pointerId: 1 });
    fireEvent.pointerMove(stage, { clientX: 20, clientY: 24, pointerId: 1 });
    fireEvent.pointerCancel(stage, { clientX: 20, clientY: 24, pointerId: 1 });
    expect(api.current.getMasks()["page-1"]).toHaveLength(1);
    expect(api.current.applyRetouchOperation).not.toHaveBeenCalled();
  });
  it.each([false, true])(
    "subtracts the dragged rectangle from the mask without retouching the image (reverse: %s)",
    (reverse) => {
      installAnimationFrameController();
      const api = renderRetouchHarness("mask-eraser-rectangle");
      const stage = screen.getByTestId("retouch-stage");
      const start = reverse
        ? { clientX: 20, clientY: 24 }
        : { clientX: 10, clientY: 12 };
      const end = reverse
        ? { clientX: 10, clientY: 12 }
        : { clientX: 20, clientY: 24 };
      fireEvent.pointerDown(stage, { ...start, pointerId: 1 });
      fireEvent.pointerMove(stage, { ...end, pointerId: 1 });
      fireEvent.pointerUp(stage, { ...end, pointerId: 1 });
      const strokes = api.current.getMasks()["page-1"];
      expect(strokes).toHaveLength(2);
      expect(strokes[1]).toEqual({
        subtract: true,
        runs: Array.from({ length: 120 }, (_, i) => [120 + i, 100, 200]),
      });
      expect(api.current.applyRetouchOperation).not.toHaveBeenCalled();
    },
  );
  it("records a mask eraser stroke without changing the image", () => {
    installAnimationFrameController();
    const api = renderRetouchHarness("mask-eraser");
    const stage = screen.getByTestId("retouch-stage");
    fireEvent.pointerDown(stage, { clientX: 10, clientY: 10, pointerId: 3 });
    fireEvent.pointerMove(stage, { clientX: 40, clientY: 60, pointerId: 3 });
    fireEvent.pointerUp(stage, { clientX: 40, clientY: 60, pointerId: 3 });
    expect(api.current.getMasks()["page-1"]).toEqual([
      { points: [{ x: 100, y: 100 }], radiusPx: 50 },
      {
        points: [
          { x: 100, y: 100 },
          { x: 400, y: 600 },
        ],
        radiusPx: 28,
        subtract: true,
      },
    ]);
    expect(api.current.applyRetouchOperation).not.toHaveBeenCalled();
  });
  it("adds the detected rows after dragging a rectangle without retouching the image", async () => {
    installAnimationFrameController();
    const select = vi.fn().mockResolvedValue([[130, 110, 115]]);
    vi.stubGlobal("mangaApi", { selectInpaintingTextMask: select });
    const api = renderRetouchHarness("mask-rectangle");
    const stage = screen.getByTestId("retouch-stage");
    await act(async () => {
      fireEvent.pointerDown(stage, { clientX: 10, clientY: 12, pointerId: 1 });
      fireEvent.pointerMove(stage, { clientX: 18, clientY: 21, pointerId: 1 });
      fireEvent.pointerUp(stage, { clientX: 20, clientY: 24, pointerId: 1 });
    });
    expect(select).toHaveBeenCalledWith({
      imagePath: "page-1.png",
      start: { x: 100, y: 120 },
      end: { x: 200, y: 240 },
    });
    expect(api.current.getMasks()["page-1"]).toEqual([
      { runs: [[130, 110, 115]] },
    ]);
    expect(api.current.applyRetouchOperation).not.toHaveBeenCalled();
  });

  it("preserves Alt color sampling on the paint brush, including provider failure", async () => {
    installAnimationFrameController();
    const sample = vi
      .fn()
      .mockResolvedValueOnce({ color: "#123456" })
      .mockRejectedValueOnce(new Error("sample failed"));
    vi.stubGlobal("mangaApi", { sampleInpaintingColor: sample });
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const api = renderRetouchHarness();
    const stage = screen.getByTestId("retouch-stage");
    await act(async () => {
      fireEvent.pointerDown(stage, {
        clientX: 10,
        clientY: 20,
        altKey: true,
        button: 0,
        pointerId: 1,
      });
    });
    expect(sample).toHaveBeenCalledWith({
      imagePath: "page-1.png",
      x: 100,
      y: 200,
    });
    expect(api.current.applyRetouchOperation).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.pointerDown(stage, {
        clientX: 10,
        clientY: 20,
        altKey: true,
        button: 0,
        pointerId: 2,
      });
    });
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ message: "sample failed" }),
    );
    expect(api.current.getPoints()).toEqual([]);
  });
  it("batches a hover burst into one compositor cursor frame without rerendering", () => {
    const frames = installAnimationFrameController();
    const api = renderRetouchHarness();
    const stage = screen.getByTestId("retouch-stage");
    const initialRenderCount = api.current.getRenderCount();

    for (let coordinate = 1; coordinate <= 99; coordinate += 1) {
      fireEvent.pointerMove(stage, {
        clientX: coordinate,
        clientY: coordinate,
        pointerId: 1,
      });
    }

    expect(api.current.getRenderCount()).toBe(initialRenderCount);
    expect(api.current.getBounds).toHaveBeenCalledTimes(1);
    expect(frames.count()).toBe(1);
    expect(api.current.appendRetouchPoint).not.toHaveBeenCalled();

    act(() => frames.flush());

    const cursor = stage.querySelector<HTMLElement>(
      "[data-retouch-live-cursor]",
    );
    expect(cursor?.style.transform).toContain("translate3d(99px, 99px, 0)");
    expect(cursor?.style.visibility).toBe("visible");
  });

  it("keeps drawing samples in refs and applies one brush operation on pointerup", () => {
    const frames = installAnimationFrameController();
    const api = renderRetouchHarness();
    const stage = screen.getByTestId("retouch-stage");
    const initialRenderCount = api.current.getRenderCount();

    fireEvent.pointerDown(stage, { clientX: 10, clientY: 10, pointerId: 3 });
    for (const coordinate of [20, 30, 40, 50]) {
      fireEvent.pointerMove(stage, {
        clientX: coordinate,
        clientY: coordinate,
        pointerId: 3,
      });
    }
    fireEvent.pointerUp(stage, { clientX: 50, clientY: 50, pointerId: 3 });

    expect(api.current.getRenderCount()).toBe(initialRenderCount);
    expect(api.current.getBounds).toHaveBeenCalledTimes(1);
    expect(api.current.appendRetouchPoint).toHaveBeenCalledTimes(5);
    expect(api.current.applyRetouchOperation).toHaveBeenCalledTimes(1);
    expect(api.current.applyRetouchOperation).toHaveBeenCalledWith({
      geometry: {
        kind: "stroke",
        points: [
          { x: 100, y: 100 },
          { x: 200, y: 200 },
          { x: 300, y: 300 },
          { x: 400, y: 400 },
          { x: 500, y: 500 },
        ],
        radiusPx: 28,
      },
      mode: "paint",
    });
    expect(frames.count()).toBe(0);
  });

  it("keeps every mask sample while the page is processing and refuses paint on the same page", () => {
    installAnimationFrameController();
    const mask = renderRetouchHarness("mask", true);
    const stage = screen.getByTestId("retouch-stage");
    fireEvent.pointerDown(stage, { clientX: 10, clientY: 10, pointerId: 3 });
    fireEvent.pointerMove(stage, { clientX: 40, clientY: 60, pointerId: 3 });
    fireEvent.pointerUp(stage, { clientX: 40, clientY: 60, pointerId: 3 });
    expect(mask.current.getMasks()["page-1"]).toEqual([
      {
        points: [
          { x: 100, y: 100 },
          { x: 400, y: 600 },
        ],
        radiusPx: 28,
      },
    ]);
    expect(mask.current.applyRetouchOperation).not.toHaveBeenCalled();
    cleanup();
    const brush = renderRetouchHarness("brush", true);
    const blockedStage = screen.getByTestId("retouch-stage");
    fireEvent.pointerDown(blockedStage, {
      clientX: 10,
      clientY: 10,
      pointerId: 4,
    });
    fireEvent.pointerMove(blockedStage, {
      clientX: 40,
      clientY: 60,
      pointerId: 4,
    });
    fireEvent.pointerUp(blockedStage, {
      clientX: 40,
      clientY: 60,
      pointerId: 4,
    });
    expect(brush.current.applyRetouchOperation).not.toHaveBeenCalled();
    expect(brush.current.appendRetouchPoint).not.toHaveBeenCalled();
  });

  it("commits one reverse-drag rectangle operation without collecting stroke points", () => {
    const frames = installAnimationFrameController();
    const api = renderRetouchHarness("rectangle");
    const stage = screen.getByTestId("retouch-stage");
    const initialRenderCount = api.current.getRenderCount();

    fireEvent.pointerDown(stage, { clientX: 80, clientY: 90, pointerId: 7 });
    fireEvent.pointerMove(stage, { clientX: 40, clientY: 50, pointerId: 7 });
    fireEvent.pointerUp(stage, { clientX: 20, clientY: 30, pointerId: 7 });

    expect(api.current.getRenderCount()).toBe(initialRenderCount);
    expect(api.current.getBounds).toHaveBeenCalledTimes(1);
    expect(api.current.appendRetouchPoint).not.toHaveBeenCalled();
    expect(api.current.applyRetouchOperation).toHaveBeenCalledOnce();
    expect(api.current.applyRetouchOperation).toHaveBeenCalledWith({
      geometry: {
        kind: "rectangle",
        start: { x: 800, y: 900 },
        end: { x: 200, y: 300 },
      },
      mode: "paint",
    });
    expect(frames.count()).toBe(0);
  });

  it("commits a rectangle eraser as one restore operation", () => {
    const frames = installAnimationFrameController();
    const api = renderRetouchHarness("eraser-rectangle");
    const stage = screen.getByTestId("retouch-stage");

    fireEvent.pointerDown(stage, { clientX: 15, clientY: 25, pointerId: 8 });
    fireEvent.pointerMove(stage, { clientX: 65, clientY: 75, pointerId: 8 });
    fireEvent.pointerUp(stage, { clientX: 65, clientY: 75, pointerId: 8 });

    expect(api.current.appendRetouchPoint).not.toHaveBeenCalled();
    expect(api.current.applyRetouchOperation).toHaveBeenCalledOnce();
    expect(api.current.applyRetouchOperation).toHaveBeenCalledWith({
      geometry: {
        kind: "rectangle",
        start: { x: 150, y: 250 },
        end: { x: 650, y: 750 },
      },
      mode: "restore",
    });
    expect(frames.count()).toBe(0);
  });

  it("keeps a shifted brush drag straight while the pointer is still moving", () => {
    const frames = installAnimationFrameController();
    const api = renderRetouchHarness();
    const stage = screen.getByTestId("retouch-stage");

    fireEvent.pointerDown(stage, {
      clientX: 10,
      clientY: 10,
      pointerId: 9,
      shiftKey: true,
    });
    fireEvent.pointerMove(stage, {
      clientX: 40,
      clientY: 20,
      pointerId: 9,
      shiftKey: true,
    });
    fireEvent.pointerMove(stage, {
      clientX: 70,
      clientY: 80,
      pointerId: 9,
      shiftKey: true,
    });

    expect(api.current.getPoints()).toEqual([
      { x: 100, y: 100 },
      { x: 700, y: 800 },
    ]);

    fireEvent.pointerUp(stage, {
      clientX: 70,
      clientY: 80,
      pointerId: 9,
      shiftKey: true,
    });
    expect(api.current.applyRetouchOperation).toHaveBeenCalledWith({
      geometry: {
        kind: "stroke",
        points: [
          { x: 100, y: 100 },
          { x: 700, y: 800 },
        ],
        radiusPx: 28,
      },
      mode: "paint",
    });
    expect(frames.count()).toBe(0);
  });
  it("samples with Alt and submits one frozen clone operation through the production pointer handlers", async () => {
    installAnimationFrameController();
    vi.stubGlobal("mangaApi", {
      cancelInpaintingRetouch: vi.fn(async () => {}),
    });
    const api = renderRetouchHarness("clone");
    const stage = screen.getByTestId("retouch-stage");
    fireEvent.pointerDown(stage, {
      clientX: 10,
      clientY: 10,
      pointerId: 3,
      altKey: true,
      button: 0,
    });
    expect(api.current.appendRetouchPoint).not.toHaveBeenCalled();
    fireEvent.pointerDown(stage, {
      clientX: 50,
      clientY: 50,
      pointerId: 4,
      button: 0,
    });
    fireEvent.pointerMove(stage, { clientX: 60, clientY: 55, pointerId: 4 });
    await act(async () => {
      fireEvent.pointerUp(stage, {
        clientX: 60,
        clientY: 55,
        pointerId: 4,
        button: 0,
      });
    });
    expect(api.current.applyRetouchOperation).toHaveBeenCalledOnce();
    expect(api.current.applyRetouchOperation).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "clone",
        sampled: expect.objectContaining({ offset: { x: -400, y: -400 } }),
        expectedRevision: expect.stringMatching(/^page-v1:/),
      }),
    );
  });
});

function renderRetouchHarness(
  tool: InpaintingTool = "brush",
  jobActive = false,
): React.MutableRefObject<RetouchHarnessApi> {
  const api = React.createRef<RetouchHarnessApi>();
  const view = (
    <RetouchHarness
      tool={tool}
      jobActive={jobActive}
      onReady={(nextApi) => {
        api.current = nextApi;
      }}
    />
  );
  render(
    tool === "clone" || tool === "heal" ? (
      <SampledRetouchProvider>{view}</SampledRetouchProvider>
    ) : (
      view
    ),
  );
  if (!api.current) {
    throw new Error("Retouch harness did not initialize.");
  }
  return api as React.MutableRefObject<RetouchHarnessApi>;
}

function RetouchHarness({
  onReady,
  tool,
  jobActive,
}: {
  onReady: (api: RetouchHarnessApi) => void;
  tool: InpaintingTool;
  jobActive: boolean;
}): React.JSX.Element {
  const renderCountRef = useRef(0);
  renderCountRef.current += 1;
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const drawingRef = useRef(false);
  const pointsRef = useRef<Array<{ x: number; y: number }>>([]);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const selectedPageIdRef = useRef<string | null>("page-1");
  const [, setPaintColor] = useState("#ffffff");
  const [, setSelectedBlockId] = useState<string | null>(null);
  const [masks, setMasks] = useState<Record<string, InpaintingMaskStroke[]>>(
    tool === "mask-eraser" || tool === "mask-eraser-rectangle"
      ? { "page-1": [{ points: [{ x: 100, y: 100 }], radiusPx: 50 }] }
      : {},
  );
  const page = useMemo(makePage, []);
  const appendRetouchPoint = useMemo(() => vi.fn(), []);
  const applyRetouchOperation = useMemo(() => vi.fn(async () => undefined), []);
  const getBounds = useMemo(() => vi.fn(() => makeDomRect()), []);
  const appendPoint = useCallback(
    (point: { x: number; y: number }) => {
      const next = { x: Math.round(point.x), y: Math.round(point.y) };
      pointsRef.current.push(next);
      lastPointRef.current = point;
      appendRetouchPoint(next);
      return next;
    },
    [appendRetouchPoint],
  );
  const handlers = useWorkspaceInpaintingPointerHandlers({
    appendRetouchPoint: appendPoint,
    applyRetouchOperation,
    imageRef,
    inpaintingBrushRadius: 28,
    inpaintingPaintColor: "#ffffff",
    inpaintingRetouchDrawingRef: drawingRef,
    inpaintingRetouchPointsRef: pointsRef,
    inpaintingTool: tool,
    inpaintingToolActive: true,
    jobActive,
    lastInpaintingRetouchPointRef: lastPointRef,
    onPatternMaskChange: () => undefined,
    patternMaskStrokesByPage: masks,
    pushStatus: () => undefined,
    selectedPage: page,
    selectedPageIdRef,
    selectedPageImagePath: page.imagePath,
    setInpaintingPaintColor: setPaintColor,
    setPatternMaskStrokesByPage: setMasks,
    setSelectedBlockId,
    stageRef,
  });

  useLayoutEffect(() => {
    if (imageRef.current) imageRef.current.getBoundingClientRect = getBounds;
    onReady({
      appendRetouchPoint,
      applyRetouchOperation,
      getBounds,
      getMasks: () => masks,
      getPoints: () => pointsRef.current,
      getRenderCount: () => renderCountRef.current,
    });
  }, [appendRetouchPoint, applyRetouchOperation, getBounds, masks, onReady]);

  return (
    <div
      data-testid="retouch-stage"
      onPointerCancel={handlers.onPointerUp}
      onPointerDown={handlers.onPointerDown}
      onPointerLeave={handlers.onPointerLeave}
      onPointerMove={handlers.onPointerMove}
      onPointerUp={handlers.onPointerUp}
      ref={stageRef}
    >
      <img alt="" ref={imageRef} />
      <div data-retouch-live-cursor="" />
    </div>
  );
}

function installAnimationFrameController(): {
  count: () => number;
  flush: () => void;
} {
  let nextId = 1;
  const callbacks = new Map<number, FrameRequestCallback>();
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn((callback: FrameRequestCallback) => {
      const id = nextId;
      nextId += 1;
      callbacks.set(id, callback);
      return id;
    }),
  );
  vi.stubGlobal(
    "cancelAnimationFrame",
    vi.fn((id: number) => {
      callbacks.delete(id);
    }),
  );
  return {
    count: () => callbacks.size,
    flush: () => {
      const queued = Array.from(callbacks.values());
      callbacks.clear();
      for (const callback of queued) callback(16.67);
    },
  };
}

function makeDomRect(): DOMRect {
  return {
    bottom: 100,
    height: 100,
    left: 0,
    right: 100,
    top: 0,
    width: 100,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  };
}

function makePage(): MangaPage {
  return {
    id: "page-1",
    name: "page-1.png",
    imagePath: "page-1.png",
    dataUrl: "",
    width: 1000,
    height: 1000,
    blocks: [],
    analysisStatus: "idle",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}
