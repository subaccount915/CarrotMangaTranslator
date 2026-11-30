import { expect, it, vi } from "vitest";
import { createContractInvoker } from "../src/preload/ipcContracts";
import { inpaintingIpcContracts } from "../src/shared/ipcJobContracts";
import { StartInpaintingRequestSchema } from "../src/shared/ipcJobSchemas";
import {
  buildMaskFromStrokes,
  sanitizeMaskStrokes,
} from "../src/main/inpainting/rasterMasks";

it("passes an edited mask through the preload contract and applies its subtraction", async () => {
  const request = {
    chapterId: "11111111-1111-4111-8111-111111111111",
    pageId: "22222222-2222-4222-8222-222222222222",
    mode: "page-pattern-drawn" as const,
    engine: "codex" as const,
    strokes: [
      { points: [{ x: 12, y: 12 }], radiusPx: 7 },
      { points: [{ x: 12, y: 12 }], radiusPx: 3, subtract: true },
      { runs: [[10, 15, 18] as [number, number, number]], subtract: true },
    ],
  };
  const invoke = vi.fn(async (_channel: string, ...args: unknown[]) => {
    const validated = StartInpaintingRequestSchema.parse(args[0]);
    if (validated.mode !== "page-pattern-drawn") throw new Error("Wrong mode");
    const mask = buildMaskFromStrokes(
      sanitizeMaskStrokes(validated.strokes, 25, 25),
      25,
      25,
    );
    expect(mask[12 * 25 + 12]).toBe(0);
    expect(mask[12 * 25 + 17]).toBe(1);
    expect(mask[10 * 25 + 16]).toBe(0);
    return { status: "completed" };
  });
  const call = createContractInvoker({ invoke });
  await expect(
    call(inpaintingIpcContracts.startInpainting, request),
  ).resolves.toEqual({ status: "completed" });
  expect(invoke).toHaveBeenCalledOnce();
});
