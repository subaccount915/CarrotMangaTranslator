import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fitBlockToText } from "../src/renderer/src/lib/fitBlockToText";
import { DEFAULT_BLOCK_FONT_CATALOG } from "../src/renderer/src/lib/fonts";
import type { TranslationBlock } from "../src/shared/textTypes";
import narrowDialogue from "./fixtures/narrowDialogueBubble.json";
import { normalizeTranslationBlockPatch } from "../src/renderer/src/hooks/useUpdateSelectedBlockAction";

const originalDocument = globalThis.document;
const page = { width: 1000, height: 1000 };
function block(patch: Partial<TranslationBlock> = {}): TranslationBlock {
  return {
    id: "a",
    type: "nonsolid",
    bbox: { x: 100, y: 100, w: 100, h: 100 },
    renderBbox: { x: 100, y: 100, w: 500, h: 300 },
    sourceText: "渡",
    translatedText: "와타루",
    confidence: 1,
    sourceDirection: "horizontal",
    renderDirection: "horizontal",
    fontSizePx: 30,
    lineHeight: 1.2,
    textAlign: "center",
    textColor: "#000000",
    backgroundColor: "#ffffff",
    opacity: 1,
    autoFitText: false,
    fontSizeIntent: "manual",
    ...patch,
  };
}
beforeEach(() => {
  const context = {
    font: "",
    measureText(text: string) {
      const size = Number(/([\d.]+)px/.exec(this.font)?.[1] ?? 16);
      return { width: [...text].length * size * 0.95 } as TextMetrics;
    },
  };
  Object.defineProperty(globalThis, "document", {
    value: { createElement: () => ({ getContext: () => context }) },
    configurable: true,
    writable: true,
  });
});
afterEach(() => {
  Object.defineProperty(globalThis, "document", {
    value: originalDocument,
    configurable: true,
    writable: true,
  });
});
describe("fit selected block around existing text", () => {
  it("preserves font size, source geometry and centered position", () => {
    const source = block();
    const result = fitBlockToText(source, page, DEFAULT_BLOCK_FONT_CATALOG);
    expect(result).toHaveProperty("patch");
    if (!("patch" in result)) return;
    expect(result.patch).toMatchObject({
      autoFitText: false,
      fontSizeIntent: "manual",
      renderBboxSpace: "normalized_1000",
    });
    expect(result.patch.renderBbox?.w).toBeLessThan(120);
    expect(result.patch.renderBbox?.h).toBeLessThan(50);
    expect(
      (result.patch.renderBbox?.x ?? 0) + (result.patch.renderBbox?.w ?? 0) / 2,
    ).toBeCloseTo(350);
    expect(
      (result.patch.renderBbox?.y ?? 0) + (result.patch.renderBbox?.h ?? 0) / 2,
    ).toBeCloseTo(250);
    expect(source.bbox).toEqual({ x: 100, y: 100, w: 100, h: 100 });
  });
  it("preserves existing line breaks and left alignment", () => {
    const result = fitBlockToText(
      block({ translatedText: "하나 둘\n셋", textAlign: "left" }),
      page,
      DEFAULT_BLOCK_FONT_CATALOG,
    );
    expect(result).toHaveProperty("patch");
    if (!("patch" in result)) return;
    expect(result.patch.renderBbox?.x).toBe(100);
    expect(result.patch.renderBbox?.h).toBeLessThan(100);
  });
  it("fits vertical text without changing its size", () => {
    const source = block({
      renderDirection: "vertical",
      translatedText: "縦書き",
      textAlign: "center",
    });
    const result = fitBlockToText(source, page, DEFAULT_BLOCK_FONT_CATALOG);
    expect(result).toHaveProperty("patch");
    if (!("patch" in result)) return;
    expect(result.patch.fontSizePx ?? source.fontSizePx).toBe(30);
    expect(result.patch.renderBbox?.w).toBeLessThan(80);
    expect(result.patch.renderBbox?.h).toBeLessThan(150);
  });
  it("preserves inline font sizes through the real block update path", () => {
    const source = block({ translatedText: "[size=20]와[/size]타루" });
    const result = fitBlockToText(source, page, DEFAULT_BLOCK_FONT_CATALOG);
    expect(result).toHaveProperty("patch");
    if (!("patch" in result)) return;
    const updated = normalizeTranslationBlockPatch(source, result.patch, page);
    expect(updated.translatedText).toBe(source.translatedText);
    expect(updated.bbox).toEqual(source.bbox);
  });
  it("preserves balloon geometry instead of scaling it when tightening", () => {
    const bubbleLayout = {
      version: 1 as const,
      direction: "horizontal" as const,
      confidence: 1,
      origin: "manual" as const,
      insetRatio: 0,
      regions: [
        {
          spans: [{ blockStart: 0, blockEnd: 1, inlineStart: 0, inlineEnd: 1 }],
        },
      ],
    };
    const source = block({ bubbleLayout });
    const result = fitBlockToText(source, page, DEFAULT_BLOCK_FONT_CATALOG);
    expect(result).toEqual({ reason: "bubble-layout" });
    expect(source.bubbleLayout).toEqual(bubbleLayout);
    expect(source.bbox).toEqual({ x: 100, y: 100, w: 100, h: 100 });
  });
  it("freezes the resolved auto-fit font size when shrinking", () => {
    const source = block({
      autoFitText: true,
      fontSizeIntent: "manual",
      sourceFontSizeLimitEnabled: false,
    });
    const result = fitBlockToText(source, page, DEFAULT_BLOCK_FONT_CATALOG);
    expect(result).toHaveProperty("patch");
    if (!("patch" in result)) return;
    expect(result.patch.autoFitText).toBe(false);
    expect(result.patch.fontSizePx).toBeGreaterThan(source.fontSizePx);
  });
  it("keeps a rotated block centered on the same rendered text", () => {
    const result = fitBlockToText(
      block({ rotationDeg: 30 }),
      page,
      DEFAULT_BLOCK_FONT_CATALOG,
    );
    expect(result).toHaveProperty("patch");
  });
  it("preserves existing geometry when a fitted balloon cannot be safely tightened", () => {
    const source = structuredClone(narrowDialogue.block) as TranslationBlock;
    const snapshot = JSON.stringify(source);
    const result = fitBlockToText(
      source,
      { width: narrowDialogue.width, height: narrowDialogue.height },
      DEFAULT_BLOCK_FONT_CATALOG,
    );
    expect(result).toEqual({ reason: "bubble-layout" });
    expect(JSON.stringify(source)).toBe(snapshot);
  });
  it("fits a block with a trailing newline", () => {
    const source = block({
      bbox: { x: 419, y: 790, w: 432, h: 123 },
      renderBbox: {
        x: 211.25105339036384,
        y: 321.3473303670746,
        w: 615.9080459770115,
        h: 282.48275862068965,
      },
      fontSizePx: 191,
      translatedText: "자폭\n",
      lineHeight: 1.18,
    });
    const result = fitBlockToText(
      source,
      { width: 1125, height: 1600 },
      DEFAULT_BLOCK_FONT_CATALOG,
    );
    expect(result).toHaveProperty("patch");
    if (!("patch" in result)) return;
    expect(result.patch.translatedText).toBe("자폭");
    expect(result.patch.fontSizePx ?? source.fontSizePx).toBe(191);
    expect(result.patch.renderBbox?.h).toBeLessThan(source.renderBbox?.h ?? 0);
    const updated = normalizeTranslationBlockPatch(source, result.patch, {
      width: 1125,
      height: 1600,
    });
    expect(updated.translatedText).toBe("자폭");
    expect(updated.bbox).toEqual(source.bbox);
    expect(source.translatedText).toBe("자폭\n");
  });
  it("removes only outer blank lines and preserves internal breaks", () => {
    const source = block({
      translatedText: "  \r\n하나\n\n둘\r\n ",
      sourceText: "원문\n",
    });
    const result = fitBlockToText(source, page, DEFAULT_BLOCK_FONT_CATALOG);
    expect(result).toHaveProperty("patch");
    if (!("patch" in result)) return;
    expect(result.patch.translatedText).toBe("하나\n\n둘");
    expect(result.patch.sourceText).toBeUndefined();
    expect(source.sourceText).toBe("원문\n");
  });
  it("refuses geometry that cannot be preserved safely", () => {
    expect(
      fitBlockToText(
        block({ warpTransform: { version: 1 } as never }),
        page,
        DEFAULT_BLOCK_FONT_CATALOG,
      ),
    ).toEqual({ reason: "unsupported" });
    expect(
      fitBlockToText(
        block({ translatedText: "", sourceText: "" }),
        page,
        DEFAULT_BLOCK_FONT_CATALOG,
      ),
    ).toEqual({ reason: "empty" });
  });
});
