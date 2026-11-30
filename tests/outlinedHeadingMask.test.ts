import { expect, it } from "vitest";
import { resolveCtdBlockDetection } from "../src/main/inpainting/ctdPatternMask";
import type { PixelRect } from "../src/main/inpainting/maskGeometry";
import { makeChapter } from "./helpers/workShareFixtures";

function headingFixture(sourceText: string, outlined: boolean) {
  const width = 256;
  const height = 160;
  const bitmap = Buffer.alloc(width * height * 4, 125);
  const sourceRect: PixelRect = { x: 12, y: 24, w: 220, h: 112 };
  const paint = (x: number, y: number, value: number) => {
    const offset = (y * width + x) * 4;
    bitmap.fill(value, offset, offset + 3);
  };
  const rectangle = (
    x: number,
    y: number,
    w: number,
    h: number,
    value: number,
  ) => {
    for (let row = y; row < y + h; row++) {
      for (let col = x; col < x + w; col++) paint(col, row, value);
    }
  };
  const pale = outlined ? 250 : 125;
  for (const left of [28, 67, 106, 145]) {
    rectangle(left - 4, 48, 25, 43, pale);
    rectangle(left, 52, 17, 35, 25);
  }
  for (let y = -13; y <= 13; y++) {
    for (let x = -13; x <= 13; x++) {
      const distance = x * x + y * y;
      if (distance > 13 ** 2) continue;
      paint(
        210 + x,
        105 + y,
        distance >= 5 ** 2 && distance <= 8 ** 2 ? 25 : pale,
      );
    }
  }
  const [record] = makeChapter(
    "/workspace",
    "chapter",
    "heading",
    "page",
    "heading",
  ).pages;
  const block = { ...record.blocks[0], type: "nonsolid" as const, sourceText };
  const page = { ...record, width, height, blocks: [block], dataUrl: "" };
  const detection = {
    data: new Uint8Array(width * height),
    mode: "hybrid" as const,
  };
  const baseline = {
    bounds: sourceRect,
    data: new Uint8Array(sourceRect.w * sourceRect.h).fill(1),
  };
  return {
    detection,
    options: { page, block, sourceRect, width, height, bitmap },
    baseline,
  };
}

it("masks the disconnected full stop, its center and pale outlines without clearing the artwork", () => {
  const { detection, options, baseline } = headingFixture(
    "第２２話半分。",
    true,
  );
  const {
    windowMask: { bounds, data },
  } = resolveCtdBlockDetection(detection, options, () => ({
    windowMask: baseline,
    filledFallback: true,
  }));
  const selected = (x: number, y: number) =>
    data[(y - bounds.y) * bounds.w + x - bounds.x];
  expect(selected(210, 105)).toBe(1);
  expect(selected(218, 105)).toBe(1);
  expect(selected(223, 105)).toBe(1);
  expect(selected(25, 63)).toBe(1);
  expect(selected(185, 68)).toBe(0);
});

it.each([
  { text: "次の台詞。", outlined: true },
  { text: "第22話半分。", outlined: false },
])(
  "uses the existing mask without outlined title evidence",
  ({ text, outlined }) => {
    const { detection, options, baseline } = headingFixture(text, outlined);
    expect(
      resolveCtdBlockDetection(detection, options, () => ({
        windowMask: baseline,
        filledFallback: true,
      })).windowMask,
    ).toEqual(baseline);
  },
);
