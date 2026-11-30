// @vitest-environment jsdom
import React, { useRef, useState } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useStagePointerRouter } from "../src/renderer/src/hooks/useStagePointerRouter";
import { useWorkspacePanHandlers } from "../src/renderer/src/hooks/useWorkspacePanHandlers";
import type { StageTool } from "../src/renderer/src/lib/stageTool";

const input = {
  down: vi.fn(() => true),
  move: vi.fn(() => true),
  up: vi.fn(() => true),
  leave: vi.fn(),
  deselect: vi.fn(),
};
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
function Harness({ tool }: { tool: StageTool }) {
  const [currentTool, setCurrentTool] = useState(tool);
  const stageRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const panHandlers = useWorkspacePanHandlers({
    stageRef,
    workspacePanelRef: panelRef,
    resetKey: currentTool,
  });
  const noop = () => false;
  const handlers = useStagePointerRouter({
    stageTool: currentTool,
    panHandlers,
    jobActive: false,
    setSelectedBlockId: input.deselect,
    setSelectedBlockIds: input.deselect,
    inpaintingHandlers: {
      cancelDrawing: noop,
      onPointerDown: input.down,
      onPointerMove: input.move,
      onPointerUp: input.up,
      onPointerLeave: input.leave,
    },
    blockCreateHandlers: {
      cancelBlockCreate: noop,
      onBlockCreatePointerDown: noop,
      onBlockCreatePointerMove: noop,
      onBlockCreatePointerUp: noop,
    },
    blockDrag: {
      cancelActiveDrag: noop,
      onBlockPointerDown: noop,
      onBlockPointerMove: noop,
      finishDrag: noop,
    },
    bubbleLayoutHandlers: {
      applyBubbleLayoutDraft: noop,
      cancelBubbleLayoutDraft: noop,
      undoBubbleLayoutPoint: noop,
      onBubbleLayoutPointerDown: noop,
      onBubbleLayoutPointerMove: noop,
      onBubbleLayoutPointerUp: noop,
      onBubbleLayoutPointerLeave: noop,
    },
    regionSelectionHandlers: {
      cancelRegionSelection: noop,
      startRegionTranslationSelection: noop,
      onRegionPointerDown: noop,
      onRegionPointerMove: noop,
      onRegionPointerUp: noop,
    },
    marqueeSelectionHandlers: {
      cancelMarqueeSelection: noop,
      onMarqueePointerDown: noop,
      onMarqueePointerMove: noop,
      onMarqueePointerUp: noop,
    },
  });
  return (
    <section ref={panelRef} data-testid="panel">
      <button onClick={() => setCurrentTool("select")}>switch</button>
      <div
        ref={stageRef}
        data-testid="stage"
        onPointerDown={handlers.onStagePointerDown}
        onPointerMove={handlers.onStagePointerMove}
        onPointerUp={handlers.onStagePointerUp}
        onPointerCancel={handlers.onStagePointerUp}
      />
    </section>
  );
}
function start() {
  const stage = screen.getByTestId("stage");
  const panel = screen.getByTestId("panel");
  panel.scrollLeft = 400;
  panel.scrollTop = 300;
  return { stage, panel };
}
function pointer(stage: HTMLElement, button = 2, altKey = false) {
  fireEvent.pointerDown(stage, {
    button,
    altKey,
    clientX: 20,
    clientY: 20,
    pointerId: 1,
  });
  fireEvent.pointerMove(stage, {
    buttons: 2,
    altKey,
    clientX: 70,
    clientY: 60,
    pointerId: 1,
  });
}
describe("right-button retouch navigation", () => {
  it.each([
    "brush",
    "eraser",
    "mask",
    "clone",
    "heal",
    "rectangle",
    "ellipse",
    "eraser-rectangle",
    "mask-rectangle",
    "mask-eraser",
    "mask-eraser-rectangle",
    "picker",
  ] as const)("pans with %s without invoking editing handlers", (tool) => {
    render(<Harness tool={tool} />);
    const { stage, panel } = start();
    pointer(stage);
    fireEvent.pointerUp(stage, {
      button: 2,
      clientX: 70,
      clientY: 60,
      pointerId: 1,
    });
    expect(panel.scrollLeft).toBe(350);
    expect(panel.scrollTop).toBe(260);
    expect(input.down).not.toHaveBeenCalled();
    expect(input.move).not.toHaveBeenCalled();
    expect(input.up).not.toHaveBeenCalled();
    expect(input.deselect).not.toHaveBeenCalled();
  });
  it("leaves Alt-right drag to the existing brush-size handler", () => {
    render(<Harness tool="brush" />);
    const { stage, panel } = start();
    pointer(stage, 2, true);
    fireEvent.pointerUp(stage, {
      button: 2,
      altKey: true,
      clientX: 70,
      clientY: 60,
      pointerId: 1,
    });
    expect(input.down).toHaveBeenCalledOnce();
    expect(input.move).toHaveBeenCalledOnce();
    expect(input.up).toHaveBeenCalledOnce();
    expect(panel.scrollLeft).toBe(400);
  });
  it("finishes a pending pan on tool change", () => {
    render(<Harness tool="brush" />);
    const { stage, panel } = start();
    pointer(stage);
    act(() => fireEvent.click(screen.getByText("switch")));
    expect(panel.scrollLeft).toBe(350);
    expect(panel.scrollTop).toBe(260);
  });
});
