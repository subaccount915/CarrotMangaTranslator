/** @vitest-environment jsdom */

import React from "react";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TextWithVerticalSpacing } from "../src/renderer/src/components/VerticalTextSpacing";
import {
  resolveVerticalGraphemeAdvancePx,
  segmentVerticalTextGraphemes,
  tokenizeVerticalTextSpacing,
} from "../src/renderer/src/lib/verticalTextSpacing";
import {
  VERTICAL_WAVE_GLYPH_PATH,
  VERTICAL_WAVE_GLYPH_TRANSFORM,
} from "../src/renderer/src/lib/verticalTextSpacing";
describe("vertical text spacing", () => {
  it("renders consecutive vertical dots as a compact run while preserving the source", () => {
    const { container } = render(
      <TextWithVerticalSpacing
        direction="vertical"
        text="가...．"
        spacing={{ fontSizePx: 20, lineHeight: 1.2, letterSpacingEm: 0 }}
      />,
    );
    expect(segmentVerticalTextGraphemes("가...．")).toEqual(["가", "...．"]);
    const dots = container.querySelector(
      '[data-vertical-presentation="ellipsis"]',
    );
    expect(dots?.getAttribute("aria-label")).toBe("...．");
    expect(dots?.querySelector("path")?.getAttribute("d")).toBe(
      "M50 24h0.01M50 50h0.01M50 76h0.01M50 102h0.01",
    );
    expect(
      parseFloat(dots?.parentElement?.style.inlineSize ?? "0"),
    ).toBeCloseTo(25.2);
  });

  it("keeps an isolated period in a full cell and horizontal dots unchanged", () => {
    const { container, rerender } = render(
      <TextWithVerticalSpacing
        direction="vertical"
        text="가.나"
        spacing={{ fontSizePx: 20, lineHeight: 1.2, letterSpacingEm: 0 }}
      />,
    );
    const dot = container.querySelector('[data-vertical-presentation="dot"]');
    expect(dot?.parentElement?.style.inlineSize).toBe("24px");
    rerender(<TextWithVerticalSpacing direction="horizontal" text="가...나" />);
    expect(container.textContent).toBe("가...나");
  });

  it("keeps source text while assigning half and full em advances", () => {
    expect(tokenizeVerticalTextSpacing("가 나　다")).toEqual([
      { text: "가" },
      { text: " ", advanceEm: 0.5, kind: "ascii" },
      { text: "나" },
      { text: "　", advanceEm: 1, kind: "ideographic" },
      { text: "다" },
    ]);
  });

  it("renders explicit vertical spacing without changing horizontal text", () => {
    const { container, rerender } = render(
      <TextWithVerticalSpacing direction="vertical" text="가 나　다" />,
    );
    expect(container.textContent).toBe("가 나　다");
    expect(
      container.querySelector<HTMLElement>('[data-vertical-space="ascii"]')
        ?.style.inlineSize,
    ).toBe("0.5em");
    expect(
      container.querySelector<HTMLElement>(
        '[data-vertical-space="ideographic"]',
      )?.style.inlineSize,
    ).toBe("1em");

    rerender(
      <TextWithVerticalSpacing direction="horizontal" text="가 나　다" />,
    );
    expect(container.querySelector("[data-vertical-space]")).toBeNull();
    expect(container.textContent).toBe("가 나　다");
  });

  it("applies negative tracking consistently to both vertical space widths", () => {
    expect(resolveVerticalGraphemeAdvancePx(" ", 20, 24, -2)).toBe(8);
    expect(resolveVerticalGraphemeAdvancePx("　", 20, 24, -2)).toBe(18);
    expect(resolveVerticalGraphemeAdvancePx("가", 20, 24, -2)).toBe(24);
  });

  it("tokenizes vertical punctuation without changing its source text", () => {
    const source = "…⋯—―〜～∼♡♥♪♬!! !? ?! ??";
    const tokens = tokenizeVerticalTextSpacing(source);

    expect(tokens.map((token) => token.text).join("")).toBe(source);
    expect(
      tokens
        .filter((token) => token.kind === "ellipsis")
        .map((token) => token.displayText),
    ).toEqual(["︙", "︙"]);
    expect(tokens.find((token) => token.text === "—―")?.kind).toBe("dash");
    expect(
      tokens
        .filter((token) => token.kind === "rotate")
        .map((token) => token.displayText),
    ).toEqual(["︴", "︴", "︴"]);
    expect(
      tokens
        .filter((token) => token.kind === "combine")
        .map((token) => token.text),
    ).toEqual(["!!", "!?", "?!", "??"]);
    expect(segmentVerticalTextGraphemes("가!!나")).toEqual(["가", "!!", "나"]);
  });

  it("renders paired punctuation as one upright vertical unit", () => {
    const source = "가!!나!?다?!라??마";
    const { container, rerender } = render(
      <TextWithVerticalSpacing direction="vertical" text={source} />,
    );
    const combined = Array.from(
      container.querySelectorAll<HTMLElement>(
        '[data-vertical-symbol="combine"]',
      ),
    );

    expect(container.textContent).toBe(source);
    expect(combined.map((symbol) => symbol.textContent)).toEqual([
      "!!",
      "!?",
      "?!",
      "??",
    ]);
    for (const symbol of combined) {
      expect(symbol.style.textCombineUpright).toBe("all");
      expect(symbol.style.textOrientation).toBe("upright");
      expect(symbol.dataset.verticalSource).toBe(symbol.textContent);
    }

    rerender(<TextWithVerticalSpacing direction="horizontal" text={source} />);
    expect(container.textContent).toBe(source);
    expect(
      container.querySelector('[data-vertical-symbol="combine"]'),
    ).toBeNull();
  });

  it("rotates brackets in vertical text without changing the stored characters", () => {
    const source = "가(나)［다］{라}「마」";
    const { container, rerender } = render(
      <TextWithVerticalSpacing
        direction="vertical"
        text={source}
        spacing={{ fontSizePx: 20, lineHeight: 1.2, letterSpacingEm: 0 }}
      />,
    );
    const brackets = [
      ...container.querySelectorAll<HTMLElement>(
        '[data-vertical-symbol="bracket"]',
      ),
    ];
    expect(brackets.map((node) => node.dataset.verticalSource)).toEqual([
      "(",
      ")",
      "［",
      "］",
      "{",
      "}",
    ]);
    const cornerBrackets = [
      ...container.querySelectorAll<HTMLElement>("[data-vertical-cell]"),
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
    expect(
      brackets.every(
        (node) =>
          node.style.transform === "rotate(90deg)" &&
          node.style.writingMode === "horizontal-tb",
      ),
    ).toBe(true);
    expect(container.textContent).toBe(source);
    expect(segmentVerticalTextGraphemes("가(나)다")).toEqual([
      "가",
      "(",
      "나",
      ")",
      "다",
    ]);
    expect(resolveVerticalGraphemeAdvancePx("(", 20, 24, 0)).toBe(24);

    rerender(<TextWithVerticalSpacing direction="horizontal" text={source} />);
    expect(container.textContent).toBe(source);
    expect(
      container.querySelector('[data-vertical-symbol="bracket"]'),
    ).toBeNull();
  });

  it("keeps consecutive dashes in one centered vertical run", () => {
    const { container } = render(
      <TextWithVerticalSpacing direction="vertical" text="가——나" />,
    );
    const dash = container.querySelector<HTMLElement>(
      '[data-vertical-symbol="dash"]',
    );

    expect(dash?.textContent).toBe("");
    expect(dash?.dataset.verticalSource).toBe("——");
    expect(dash?.dataset.verticalPresentation).toBe("dash");
    expect(dash?.style.inlineSize).toBe("2em");
    expect(dash?.querySelector("svg")?.getAttribute("viewBox")).toBe(
      "0 0 100 200",
    );
    expect(dash?.querySelector("path")?.getAttribute("d")).toBe("M50 0V200");
    expect(segmentVerticalTextGraphemes("가——나")).toEqual([
      "가",
      "—",
      "—",
      "나",
    ]);
  });

  it("rotates horizontal line symbols in vertical text while preserving source and spacing", () => {
    const source = "가나-다–라−마－바";
    const { container, rerender } = render(
      <TextWithVerticalSpacing
        direction="vertical"
        text={source}
        spacing={{ fontSizePx: 20, lineHeight: 1.2, letterSpacingEm: 0 }}
      />,
    );
    const symbols = [
      ...container.querySelectorAll<HTMLElement>(
        '[data-vertical-symbol="sideways-line"]',
      ),
    ];
    expect(symbols.map((node) => node.dataset.verticalSource)).toEqual([
      "-",
      "–",
      "−",
      "－",
    ]);
    expect(
      symbols.every(
        (node) =>
          node.style.writingMode === "horizontal-tb" &&
          node.style.transform === "rotate(90deg)",
      ),
    ).toBe(true);
    expect(container.textContent).toBe(source);
    expect(segmentVerticalTextGraphemes("가~나-다")).toEqual([
      "가",
      "~",
      "나",
      "-",
      "다",
    ]);
    expect(resolveVerticalGraphemeAdvancePx("-", 20, 24, 0)).toBe(24);
    rerender(<TextWithVerticalSpacing direction="horizontal" text={source} />);
    expect(container.textContent).toBe(source);
    expect(
      container.querySelector('[data-vertical-symbol="sideways-line"]'),
    ).toBeNull();
  });

  it("connects consecutive ASCII tildes using the existing vertical wave glyph", () => {
    const text = "가~~나";
    const { container, rerender } = render(
      <TextWithVerticalSpacing
        direction="vertical"
        text={text}
        spacing={{ fontSizePx: 20, lineHeight: 1.2, letterSpacingEm: 0 }}
      />,
    );
    const waves = [
      ...container.querySelectorAll<HTMLElement>(
        '[data-vertical-presentation="wave"]',
      ),
    ];
    expect(waves.map((wave) => wave.dataset.verticalSource)).toEqual([
      "~",
      "~",
    ]);
    expect(waves.map((wave) => wave.getAttribute("aria-label"))).toEqual([
      "~",
      "~",
    ]);
    expect(
      waves.every(
        (wave) =>
          wave.querySelector("path")?.getAttribute("d") ===
          VERTICAL_WAVE_GLYPH_PATH,
      ),
    ).toBe(true);
    const cells = [
      ...container.querySelectorAll<HTMLElement>("[data-vertical-cell]"),
    ];
    expect(cells.map((cell) => parseFloat(cell.style.inlineSize))).toEqual([
      24, 20, 20, 24,
    ]);
    expect(segmentVerticalTextGraphemes(text)).toEqual(["가", "~", "~", "나"]);
    rerender(<TextWithVerticalSpacing direction="horizontal" text={text} />);
    expect(container.textContent).toBe(text);
    expect(
      container.querySelector('[data-vertical-presentation="wave"]'),
    ).toBeNull();
  });

  it("makes a centered dash thicker for a bold text run", () => {
    const { container } = render(
      <>
        <TextWithVerticalSpacing direction="vertical" text="—" />
        <TextWithVerticalSpacing bold direction="vertical" text="—" />
      </>,
    );
    const dashStrokes = container.querySelectorAll<SVGPathElement>(
      '[data-vertical-presentation="dash"] path:last-child',
    );

    expect(dashStrokes[0]?.style.strokeWidth).toBe("0.055em");
    expect(dashStrokes[1]?.style.strokeWidth).toBe("0.085em");
  });

  it("uses dedicated vertical presentation forms", () => {
    const { container } = render(
      <TextWithVerticalSpacing direction="vertical" text="…—!!♡" />,
    );

    expect(container.textContent).toBe("!!♡");
    const ellipsis = container.querySelector<HTMLElement>(
      '[data-vertical-presentation="ellipsis"]',
    );
    expect(ellipsis?.dataset.verticalSource).toBe("…");
    expect(ellipsis?.querySelectorAll("path")).toHaveLength(2);
    expect(
      container
        .querySelector<HTMLElement>('[data-vertical-symbol="dash"]')
        ?.querySelector("path")
        ?.getAttribute("d"),
    ).toBe("M50 0V100");
    expect(
      container.querySelector<HTMLElement>('[data-vertical-symbol="upright"]')
        ?.style.textOrientation,
    ).toBe("upright");
    expect(
      container.querySelector<HTMLElement>('[data-vertical-symbol="combine"]')
        ?.style.textCombineUpright,
    ).toBe("all");
  });

  it("maps wave variants to one consistent vertical presentation glyph", () => {
    const { container } = render(
      <TextWithVerticalSpacing direction="vertical" text="∼～" />,
    );
    const symbols = container.querySelectorAll<HTMLElement>(
      '[data-vertical-symbol="rotate"]',
    );

    expect(symbols).toHaveLength(2);
    for (const symbol of symbols) {
      expect(symbol.dataset.verticalPresentation).toBe("wave");
      expect(symbol.querySelector("path")?.getAttribute("d")).toBe(
        VERTICAL_WAVE_GLYPH_PATH,
      );
      expect(symbol.querySelector("path")?.getAttribute("transform")).toBe(
        VERTICAL_WAVE_GLYPH_TRANSFORM,
      );
    }
  });

  it("uses the same wave shape regardless of the surrounding font", () => {
    const { container } = render(
      <>
        <span style={{ fontFamily: "serif" }}>
          <TextWithVerticalSpacing direction="vertical" text="〜" />
        </span>
        <span style={{ fontFamily: "cursive" }}>
          <TextWithVerticalSpacing direction="vertical" text="〜" />
        </span>
      </>,
    );
    const paths = Array.from(
      container.querySelectorAll<SVGPathElement>(
        '[data-vertical-presentation="wave"] path:last-child',
      ),
      (path) => path.getAttribute("d"),
    );

    expect(paths).toEqual([VERTICAL_WAVE_GLYPH_PATH, VERTICAL_WAVE_GLYPH_PATH]);
  });
});
