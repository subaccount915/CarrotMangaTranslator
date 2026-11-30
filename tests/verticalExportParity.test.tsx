/** @vitest-environment jsdom */
import React from "react";
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TextWithVerticalSpacing } from "../src/renderer/src/components/VerticalTextSpacing";
import { OverlayText } from "../src/renderer/src/components/OverlayText";
import { resolveBlockTextLayout } from "../src/renderer/src/lib/overlayLayout";
import {
  doesBlockTextFit,
  resolveFixedVerticalTextLines,
} from "../src/renderer/src/lib/blockTextMeasurement";
import { DEFAULT_BLOCK_FONT_CATALOG } from "../src/renderer/src/lib/fonts";
import { batchChapter } from "./fixtures/conditionalBatch";

afterEach(() => vi.restoreAllMocks());

describe("vertical export layout at the device-scale rounding boundary", () => {
  it("measures and wraps each connected tilde as one visible wave cell", () => {
    const block = {
      ...batchChapter().pages[0].blocks[0],
      renderDirection: "vertical" as const,
      fontSizePx: 20,
      lineHeight: 1.2,
      wordBreak: "break-all" as const,
    };
    const lines = resolveFixedVerticalTextLines(
      block,
      "가~~나",
      20,
      100,
      44,
      DEFAULT_BLOCK_FONT_CATALOG,
    );
    expect(
      lines?.map((line) => line.runs.map((run) => run.text).join("")),
    ).toEqual(["가~", "~나"]);
    expect(lines?.map((line) => line.width)).toEqual([44, 44]);
  });

  it("uses the same vertical bracket cells for fixed-line rendering and export", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      font: "",
    } as CanvasRenderingContext2D);
    const block = {
      ...batchChapter().pages[0].blocks[0],
      renderDirection: "vertical" as const,
      fontSizePx: 20,
      lineHeight: 1.2,
      autoFitText: false,
    };
    const text = "가(나)「다」~라-";
    const size = { width: 1000, height: 1000 };
    const layout = resolveBlockTextLayout(
      block,
      text,
      size,
      size,
      DEFAULT_BLOCK_FONT_CATALOG,
    );
    expect(
      layout.lines
        ?.flatMap((line) => line.runs)
        .map((run) => run.text)
        .join(""),
    ).toBe(text);
    const { container } = render(
      <OverlayText
        block={block}
        displayText={text}
        fontCatalog={DEFAULT_BLOCK_FONT_CATALOG}
        layout={layout}
        renderDirection="vertical"
      />,
    );
    const main = container.querySelector(".overlay-text-main");
    const brackets = [
      ...(main?.querySelectorAll<HTMLElement>(
        '[data-vertical-symbol="bracket"]',
      ) ?? []),
    ];
    expect(brackets.map((node) => node.dataset.verticalSource)).toEqual([
      "(",
      ")",
    ]);
    expect(
      brackets.every((node) => node.style.transform === "rotate(90deg)"),
    ).toBe(true);
    const cornerBrackets = [
      ...(main?.querySelectorAll<HTMLElement>("[data-vertical-cell]") ?? []),
    ].filter((node) => node.textContent === "「" || node.textContent === "」");
    expect(cornerBrackets.map((node) => node.textContent)).toEqual([
      "「",
      "」",
    ]);
    expect(
      cornerBrackets.every(
        (node) => !node.querySelector("[data-vertical-symbol]"),
      ),
    ).toBe(true);
    const lines = [
      ...(main?.querySelectorAll<HTMLElement>(
        '[data-vertical-symbol="sideways-line"]',
      ) ?? []),
    ];
    expect(lines.map((node) => node.dataset.verticalSource)).toEqual(["-"]);
    expect(
      lines.every((node) => node.style.transform === "rotate(90deg)"),
    ).toBe(true);
    expect(
      main?.querySelector(
        '[data-vertical-presentation="wave"][data-vertical-source="~"]',
      ),
    ).not.toBeNull();
    expect(main?.querySelectorAll("[data-vertical-cell]")).toHaveLength(10);
  });
  it("auto-fits four explicit vertical columns without treating them as overflow", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      font: "",
    } as CanvasRenderingContext2D);
    const text = "근데\n긴 문장을 읽고\n다시 말해\n봤어?";
    const block = {
      ...batchChapter().pages[0].blocks[0],
      bbox: { x: 0, y: 0, w: 200, h: 300 },
      renderDirection: "vertical" as const,
      sourceDirection: "horizontal" as const,
      fontSizePx: 10,
      fontSizeIntent: "manual" as const,
      sourceFontSizeLimitEnabled: false,
      autoFitText: true,
      lineHeight: 1.18,
      translatedText: text,
    };
    const page = { width: 1000, height: 1000 };
    const layout = resolveBlockTextLayout(
      block,
      text,
      page,
      page,
      DEFAULT_BLOCK_FONT_CATALOG,
    );
    expect(layout.fontSizePx).toBeGreaterThan(10);
    expect(layout.lines).toHaveLength(4);
    expect(layout.overflow).toBe(false);
    expect(
      doesBlockTextFit(
        block,
        text,
        layout.fontSizePx,
        layout.fitInnerWidth,
        layout.fitInnerHeight,
        DEFAULT_BLOCK_FONT_CATALOG,
      ),
    ).toBe(true);
    expect(
      doesBlockTextFit(
        block,
        text,
        layout.fontSizePx + 1,
        layout.fitInnerWidth,
        layout.fitInnerHeight,
        DEFAULT_BLOCK_FONT_CATALOG,
      ),
    ).toBe(false);
  });

  it("retains the two-column limit for text without explicit breaks", () => {
    const block = {
      ...batchChapter().pages[0].blocks[0],
      renderDirection: "vertical" as const,
      fontSizePx: 20,
      lineHeight: 1,
      wordBreak: "break-all" as const,
    };
    expect(
      doesBlockTextFit(
        block,
        "가나다라마바",
        20,
        200,
        40,
        DEFAULT_BLOCK_FONT_CATALOG,
      ),
    ).toBe(false);
  });
  it("measures compact ellipses with the same advance used to render them", () => {
    const block = {
      ...batchChapter().pages[0].blocks[0],
      renderDirection: "vertical" as const,
      fontSizePx: 20,
      lineHeight: 1.2,
      letterSpacing: 0,
      wordBreak: "break-all" as const,
    };
    const lines = resolveFixedVerticalTextLines(
      block,
      "가...나",
      20,
      100,
      68,
      DEFAULT_BLOCK_FONT_CATALOG,
    );
    expect(
      lines?.map((line) => line.runs.map((run) => run.text).join("")),
    ).toEqual(["가...나"]);
    expect(lines?.[0].width).toBeCloseTo(68);
    const { container } = render(
      <TextWithVerticalSpacing
        direction="vertical"
        text="가...나"
        spacing={{ fontSizePx: 20, lineHeight: 1.2, letterSpacingEm: 0 }}
      />,
    );
    const cells = container.querySelectorAll<HTMLElement>(
      "[data-vertical-cell]",
    );
    expect(
      Array.from(cells, (cell) => parseFloat(cell.style.inlineSize)),
    ).toEqual([24, 20, 24]);
  });
  it("preserves newlines and fixed advances in width-scaled fallback runs", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      font: "",
    } as CanvasRenderingContext2D);
    const block = {
      ...batchChapter().pages[0].blocks[0],
      renderDirection: "vertical" as const,
      fontSizePx: 20,
      lineHeight: 1.2,
      autoFitText: false,
    };
    const displayText = "[width=1.2]가\n나[/width]";
    const size = { width: 1000, height: 1000 };
    const layout = {
      ...resolveBlockTextLayout(
        block,
        displayText,
        size,
        size,
        DEFAULT_BLOCK_FONT_CATALOG,
      ),
      lines: null,
    };
    const { container } = render(
      <OverlayText
        block={block}
        displayText={displayText}
        fontCatalog={DEFAULT_BLOCK_FONT_CATALOG}
        layout={layout}
        renderDirection="vertical"
      />,
    );
    const main = container.querySelector(".overlay-text-main");
    expect(main?.querySelectorAll("br")).toHaveLength(1);
    expect(main?.querySelectorAll("[data-vertical-cell]")).toHaveLength(2);
  });
  it("keeps explicit newlines outside fixed glyph cells", () => {
    const { container } = render(
      <TextWithVerticalSpacing
        direction="vertical"
        text={"가\n나"}
        spacing={{ fontSizePx: 20, lineHeight: 1.2, letterSpacingEm: 0 }}
      />,
    );
    expect(container.querySelectorAll("br")).toHaveLength(1);
    expect(container.querySelectorAll("[data-vertical-cell]")).toHaveLength(2);
  });
  it("keeps the reported six-character column within 481px at 67px font size", () => {
    const block = {
      ...batchChapter().pages[0].blocks[0],
      renderDirection: "vertical" as const,
      fontSizePx: 67,
      lineHeight: 1.18,
      letterSpacing: 0,
      fontWidthScale: 1,
      wordBreak: "keep-all-overflow" as const,
    };
    const lines = resolveFixedVerticalTextLines(
      block,
      "제1상·전신",
      67,
      105.374,
      481.038,
      DEFAULT_BLOCK_FONT_CATALOG,
    );
    expect(
      lines?.map((line) => line.runs.map((run) => run.text).join("")),
    ).toEqual(["제1상·전신"]);
    const { container } = render(
      <TextWithVerticalSpacing
        direction="vertical"
        text="제1상·전신"
        spacing={{ fontSizePx: 67, lineHeight: 1.18, letterSpacingEm: 0 }}
      />,
    );
    const cells = [
      ...container.querySelectorAll<HTMLElement>("[data-vertical-cell]"),
    ];
    expect(cells).toHaveLength(6);
    expect(
      cells.reduce((sum, cell) => sum + parseFloat(cell.style.inlineSize), 0),
    ).toBeCloseTo(474.36);
    expect(
      cells.every((cell) => parseFloat(cell.style.letterSpacing) === 0),
    ).toBe(true);
  });

  it("preserves explicit columns, paired punctuation, spaces and dash runs", () => {
    const block = {
      ...batchChapter().pages[0].blocks[0],
      renderDirection: "vertical" as const,
      lineHeight: 1.2,
    };
    const lines = resolveFixedVerticalTextLines(
      block,
      "가!!\n나",
      20,
      100,
      200,
      DEFAULT_BLOCK_FONT_CATALOG,
    );
    expect(
      lines?.map((line) => line.runs.map((run) => run.text).join("")),
    ).toEqual(["가!!", "나"]);
    const { container } = render(
      <TextWithVerticalSpacing
        direction="vertical"
        text="가!! 나　—―"
        spacing={{ fontSizePx: 20, lineHeight: 1.2, letterSpacingEm: -0.1 }}
      />,
    );
    const cells = [
      ...container.querySelectorAll<HTMLElement>("[data-vertical-cell]"),
    ];
    expect(cells.map((cell) => parseFloat(cell.style.inlineSize))).toEqual([
      22, 22, 8, 22, 18, 44,
    ]);
    expect(
      container.querySelectorAll('[data-vertical-symbol="combine"]'),
    ).toHaveLength(1);
    expect(
      container.querySelectorAll('[data-vertical-presentation="dash"]'),
    ).toHaveLength(1);
  });
});
