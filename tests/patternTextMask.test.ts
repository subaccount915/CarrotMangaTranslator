import { describe, expect, it } from "vitest";
import { buildPatternTextMask } from "../src/main/inpainting/patternTextMask";
import {
  buildMaskFromStrokes,
  sanitizeMaskStrokes,
} from "../src/main/inpainting/rasterMasks";
import { detectInpaintingTextRuns } from "../src/main/inpainting/inpaintingTextSelection";
import { StartInpaintingRequestSchema } from "../src/shared/ipcJobSchemas";
import { resolveRetouchStageModel } from "../src/renderer/src/components/imageStageModel";

describe("pattern text mask", () => {
  it("subtracts strokes from painted and detected masks, then allows painting again", () => {
    const input = [
      { runs: [[10, 2, 19] as [number, number, number]] },
      { points: [{ x: 10, y: 10 }], radiusPx: 5 },
      { points: [{ x: 10, y: 10 }], radiusPx: 3, subtract: true },
      { points: [{ x: 10, y: 10 }], radiusPx: 2 },
    ];
    const strokes = sanitizeMaskStrokes(input, 24, 24);
    const request = StartInpaintingRequestSchema.parse({
      chapterId: "11111111-1111-4111-8111-111111111111",
      pageId: "22222222-2222-4222-8222-222222222222",
      mode: "page-pattern-drawn",
      strokes,
    });
    expect(
      request.mode === "page-pattern-drawn" && request.strokes[2],
    ).toMatchObject({ subtract: true });
    expect(strokes[2]).toMatchObject({ subtract: true });
    const mask = buildMaskFromStrokes(strokes, 24, 24);
    expect(mask[10 * 24 + 10]).toBe(1);
    expect(mask[10 * 24 + 13]).toBe(0);
    expect(mask[10 * 24 + 15]).toBe(1);
    expect(mask[10 * 24 + 2]).toBe(1);
    expect(mask[5 * 24 + 2]).toBe(0);
  });

  it("subtracts rectangle runs while preserving other mask pixels and the IPC payload", () => {
    const strokes = [
      { runs: [[10, 2, 19] as [number, number, number]] },
      { runs: [[10, 8, 12] as [number, number, number]], subtract: true },
    ];
    const request = StartInpaintingRequestSchema.parse({
      chapterId: "11111111-1111-4111-8111-111111111111",
      pageId: "22222222-2222-4222-8222-222222222222",
      mode: "page-pattern-drawn",
      engine: "codex",
      strokes,
    });
    if (request.mode !== "page-pattern-drawn") throw new Error("Wrong request");
    const mask = buildMaskFromStrokes(
      sanitizeMaskStrokes(request.strokes, 24, 24),
      24,
      24,
    );
    expect(mask[10 * 24 + 7]).toBe(1);
    expect(mask[10 * 24 + 8]).toBe(0);
    expect(mask[10 * 24 + 11]).toBe(0);
    expect(mask[10 * 24 + 12]).toBe(1);
    const displayed = resolveRetouchStageModel({
      maskStrokes: request.strokes,
    });
    expect(displayed.maskStrokePaths[1]).toMatchObject({
      path: "M 8 10 H 12 V 11 H 8 Z",
      subtract: true,
      pixelAligned: true,
    });
    const rectangle = resolveRetouchStageModel({
      maskStrokes: [
        {
          runs: [
            [10, 8, 12],
            [11, 8, 12],
            [12, 8, 12],
          ],
          subtract: true,
        },
      ],
    });
    expect(rectangle.maskStrokePaths[0].path).toBe("M 8 10 H 12 V 13 H 8 Z");
  });
  it("round-trips a rectangular glyph selection as exact page pixels", () => {
    const bitmap = createBitmap(28, 28, 248);
    expect(
      detectInpaintingTextRuns(bitmap, { x: 8, y: 12, w: 28, h: 28 }),
    ).toEqual([]);
    fillRect(bitmap, 28, { x: 8, y: 4, w: 4, h: 18 }, 36);
    fillRect(bitmap, 28, { x: 12, y: 10, w: 6, h: 4 }, 36);
    const runs = detectInpaintingTextRuns(bitmap, {
      x: 8,
      y: 12,
      w: 28,
      h: 28,
    });
    const strokes = sanitizeMaskStrokes([{ runs }], 48, 48);
    const mask = buildMaskFromStrokes(strokes, 48, 48);
    expect(mask[22 * 48 + 17]).toBe(1);
    expect(mask[14 * 48 + 10]).toBe(0);
    expect(mask[22 * 48 + 14]).toBe(0);
    expect(mask.reduce((sum, bit) => sum + bit, 0)).toBe(
      runs.reduce((sum, [, start, end]) => sum + end - start, 0),
    );
  });

  it("uses Otsu retry for low-contrast text that adaptive thresholds miss", () => {
    const width = 40;
    const height = 40;
    const bitmap = createBitmap(width, height, 180);
    fillRect(bitmap, width, { x: 15, y: 13, w: 8, h: 12 }, 165);

    const result = buildPatternTextMask(
      bitmap,
      width,
      height,
      { x: 0, y: 0, w: width, h: height },
      1,
      { focusRect: { x: 12, y: 10, w: 16, h: 18 } },
    );

    expect(result.strategy).toBe("otsu");
    expect(result.count).toBeGreaterThan(80);
    expect(result.mask[18 * width + 18]).toBe(1);
  });

  it("keeps a high-contrast bubble outline outside the source box", () => {
    const width = 48;
    const height = 48;
    const bitmap = createBitmap(width, height, 248);
    drawRectOutline(bitmap, width, { x: 7, y: 7, w: 34, h: 34 }, 10);
    fillRect(bitmap, width, { x: 20, y: 17, w: 7, h: 15 }, 10);

    const result = buildPatternTextMask(
      bitmap,
      width,
      height,
      { x: 0, y: 0, w: width, h: height },
      3,
      { focusRect: { x: 16, y: 14, w: 16, h: 21 } },
    );

    expect(result.strategy).toBe("adaptive");
    expect(result.mask[24 * width + 23]).toBe(1);
    expect(result.mask[7 * width + 24]).toBe(0);
    expect(result.mask[24 * width + 7]).toBe(0);
  });
});

function createBitmap(width: number, height: number, value: number): Buffer {
  const bitmap = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      writePixel(bitmap, width, x, y, value);
    }
  }
  return bitmap;
}

function fillRect(
  bitmap: Buffer,
  width: number,
  rect: { x: number; y: number; w: number; h: number },
  value: number,
): void {
  for (let y = rect.y; y < rect.y + rect.h; y += 1) {
    for (let x = rect.x; x < rect.x + rect.w; x += 1) {
      writePixel(bitmap, width, x, y, value);
    }
  }
}

function drawRectOutline(
  bitmap: Buffer,
  width: number,
  rect: { x: number; y: number; w: number; h: number },
  value: number,
): void {
  for (let x = rect.x; x < rect.x + rect.w; x += 1) {
    writePixel(bitmap, width, x, rect.y, value);
    writePixel(bitmap, width, x, rect.y + rect.h - 1, value);
  }
  for (let y = rect.y; y < rect.y + rect.h; y += 1) {
    writePixel(bitmap, width, rect.x, y, value);
    writePixel(bitmap, width, rect.x + rect.w - 1, y, value);
  }
}

function writePixel(
  bitmap: Buffer,
  width: number,
  x: number,
  y: number,
  value: number,
): void {
  const offset = (y * width + x) * 4;
  bitmap[offset] = value;
  bitmap[offset + 1] = value;
  bitmap[offset + 2] = value;
  bitmap[offset + 3] = 255;
}
