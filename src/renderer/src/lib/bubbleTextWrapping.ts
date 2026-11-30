import type { TextStyleRun } from "../../../shared/richTextMarkup";
import {
  allowsLongTokenFallback,
  keepsWordsTogether,
  resolveTextWordBreak,
  type TextWordBreak,
} from "../../../shared/textWrapping";
import type {
  BlockTextLine,
  TextLineSlot,
  WrappedTextMeasurement,
} from "./textLineTypes";
import {
  buildNaturalUnits,
  resolveGraphemeSpacing,
  measureGraphemeSequence,
  measureStyledGraphemes,
  stackNarrowHorizontalEllipses,
  measureUniformStyledGraphemes,
  toBlockTextLine,
  type StyledGrapheme,
  type TextMeasurementContext,
} from "./overlayTextWrapping";
import type {
  TextRunRenderStyle,
  TextRunStyleResolver,
} from "./textStyleRunResolution";

export type SlottedWrappedTextMeasurement = WrappedTextMeasurement & {
  fits: boolean;
  consumedAll: boolean;
};

const WIDTH_EPSILON_PX = 1e-6;

/**
 * Wrap rich text through a finite sequence of shape-derived line slots.
 *
 * Slots use the effective inline coordinate system used for glyph measurement
 * after font-width scaling. Explicit newlines consume a slot, and all
 * word-breaking modes share the rectangular renderer's segmentation rules.
 */
export function measureStyledWrappedTextInSlots(
  context: TextMeasurementContext,
  runs: TextStyleRun[],
  slots: readonly TextLineSlot[],
  lineHeightPx: number,
  fontSize: number,
  fontFamily: string,
  letterSpacingPx: number,
  wordBreak: TextWordBreak,
  resolveRunStyle?: TextRunStyleResolver,
  contentWidth = Infinity,
): SlottedWrappedTextMeasurement {
  const graphemes = measureStyledGraphemes(
    context,
    runs,
    fontSize,
    fontFamily,
    resolveRunStyle,
  );
  return measureWrappedTextInSlots(
    stackNarrowHorizontalEllipses(
      graphemes,
      contentWidth,
      fontSize,
      letterSpacingPx,
    ),
    slots,
    lineHeightPx,
    letterSpacingPx,
    wordBreak,
    true,
  );
}

/**
 * Vertical writing has a uniform top-to-bottom glyph advance. This variant
 * keeps rich styles and the same word-break policy while avoiding horizontal
 * canvas widths, which do not describe a vertical column.
 */
export function measureUniformStyledWrappedTextInSlots(
  runs: TextStyleRun[],
  slots: readonly TextLineSlot[],
  columnWidthPx: number,
  graphemeAdvancePx: number,
  wordBreak: TextWordBreak,
  resolveGraphemeAdvancePx?: (
    grapheme: string,
    style: TextRunRenderStyle,
  ) => number,
  resolveRunStyle?: TextRunStyleResolver,
  segmentText?: (text: string, run: TextStyleRun) => string[],
): SlottedWrappedTextMeasurement {
  const graphemes = measureUniformStyledGraphemes(
    runs,
    graphemeAdvancePx,
    resolveGraphemeAdvancePx,
    resolveRunStyle,
    segmentText,
  );
  return measureWrappedTextInSlots(
    graphemes,
    slots,
    columnWidthPx,
    0,
    wordBreak,
  );
}

function measureWrappedTextInSlots(
  graphemes: StyledGrapheme[],
  slots: readonly TextLineSlot[],
  lineHeightPx: number,
  letterSpacingPx: number,
  wordBreak: TextWordBreak,
  horizontal = false,
): SlottedWrappedTextMeasurement {
  const paragraphs = splitParagraphs(graphemes);
  const lines: BlockTextLine[] = [];
  let fits = true;
  let consumedAll = true;

  for (const paragraph of paragraphs) {
    const measured = wrapParagraphInSlots(
      paragraph.graphemes,
      slots.slice(lines.length),
      letterSpacingPx,
      resolveTextWordBreak(wordBreak),
      horizontal,
    );
    if (
      !paragraph.graphemes.length &&
      paragraph.terminator?.lineHeight !== undefined &&
      measured.lines[0]
    ) {
      measured.lines[0].leadingRuns = [{ ...paragraph.terminator }];
    }
    lines.push(...measured.lines);
    fits = fits && measured.fits;
    if (!measured.consumedAll) {
      consumedAll = false;
      fits = false;
      break;
    }
  }

  return summarizeSlottedLines(lines, lineHeightPx, fits, consumedAll);
}

function splitParagraphs(graphemes: StyledGrapheme[]): Array<{
  graphemes: StyledGrapheme[];
  terminator?: StyledGrapheme;
}> {
  const paragraphs: Array<{
    graphemes: StyledGrapheme[];
    terminator?: StyledGrapheme;
  }> = [{ graphemes: [] }];
  for (const grapheme of graphemes) {
    const paragraph = paragraphs[paragraphs.length - 1];
    if (grapheme.text === "\n") {
      paragraph.terminator = grapheme;
      paragraphs.push({ graphemes: [] });
    } else {
      paragraph.graphemes.push(grapheme);
    }
  }
  return paragraphs;
}

function wrapParagraphInSlots(
  graphemes: StyledGrapheme[],
  slots: readonly TextLineSlot[],
  letterSpacingPx: number,
  wordBreak: TextWordBreak,
  horizontal: boolean,
): {
  lines: BlockTextLine[];
  fits: boolean;
  consumedAll: boolean;
} {
  const firstSlot = slots[0];
  if (!firstSlot) {
    return { lines: [], fits: false, consumedAll: false };
  }
  if (graphemes.length === 0) {
    return {
      lines: [toSlottedLine([], 0, firstSlot)],
      fits: true,
      consumedAll: true,
    };
  }

  const units =
    wordBreak === "break-all"
      ? graphemes.map((grapheme) => [grapheme])
      : buildNaturalUnits(
          graphemes,
          !keepsWordsTogether(wordBreak),
          horizontal && wordBreak === "keep-all-overflow",
        );
  return new SlotParagraphWriter(
    slots,
    letterSpacingPx,
    allowsLongTokenFallback(wordBreak),
  ).wrap(units);
}

class SlotParagraphWriter {
  private readonly lines: BlockTextLine[] = [];
  private line: StyledGrapheme[] = [];
  private lineWidth = 0;
  private fits = true;

  constructor(
    private readonly slots: readonly TextLineSlot[],
    private readonly letterSpacingPx: number,
    private readonly emergencyBreak: boolean,
  ) {}

  wrap(units: StyledGrapheme[][]): {
    lines: BlockTextLine[];
    fits: boolean;
    consumedAll: boolean;
  } {
    for (const unit of units) {
      if (!this.consumeUnit(unit)) return this.result(false);
    }
    return this.pushLine() ? this.result(true) : this.result(false);
  }

  private consumeUnit(unit: StyledGrapheme[]): boolean {
    let remaining = unit;
    while (remaining.length > 0) {
      const slot = this.currentSlot();
      if (!slot) return false;
      const width = measureGraphemeSequence(remaining, this.letterSpacingPx);
      if (this.mustMoveToNextLine(width, slot)) {
        if (!this.pushLine()) return false;
        continue;
      }
      if (!this.emergencyBreak || width <= slot.availableWidth) {
        this.appendWhole(remaining, width, slot);
        return true;
      }
      remaining = this.appendEmergencyPrefix(remaining, slot);
      if (remaining.length > 0 && !this.pushLine()) return false;
    }
    return true;
  }

  private mustMoveToNextLine(width: number, slot: TextLineSlot): boolean {
    return (
      this.line.length > 0 &&
      this.lineWidth +
        resolveGraphemeSpacing(this.line.at(-1), this.letterSpacingPx) +
        width >
        slot.availableWidth + WIDTH_EPSILON_PX
    );
  }

  private appendWhole(
    graphemes: StyledGrapheme[],
    width: number,
    slot: TextLineSlot,
  ): void {
    if (this.line.length > 0)
      this.lineWidth += resolveGraphemeSpacing(
        this.line.at(-1),
        this.letterSpacingPx,
      );
    this.line.push(...graphemes);
    this.lineWidth += width;
    if (this.lineWidth > slot.availableWidth + WIDTH_EPSILON_PX) {
      this.fits = false;
    }
  }

  private appendEmergencyPrefix(
    graphemes: StyledGrapheme[],
    slot: TextLineSlot,
  ): StyledGrapheme[] {
    const takeCount = fittingPrefixLength(
      graphemes,
      slot.availableWidth,
      this.letterSpacingPx,
    );
    const prefix = graphemes.slice(0, takeCount);
    this.line.push(...prefix);
    this.lineWidth = measureGraphemeSequence(prefix, this.letterSpacingPx);
    return graphemes.slice(takeCount);
  }

  private pushLine(): boolean {
    const slot = this.currentSlot();
    if (!slot) return false;
    this.lines.push(toSlottedLine(this.line, this.lineWidth, slot));
    if (this.lineWidth > slot.availableWidth + WIDTH_EPSILON_PX) {
      this.fits = false;
    }
    this.line = [];
    this.lineWidth = 0;
    return true;
  }

  private currentSlot(): TextLineSlot | undefined {
    return this.slots[this.lines.length];
  }

  private result(consumedAll: boolean): {
    lines: BlockTextLine[];
    fits: boolean;
    consumedAll: boolean;
  } {
    return {
      lines: this.lines,
      fits: this.fits && consumedAll,
      consumedAll,
    };
  }
}

function fittingPrefixLength(
  graphemes: StyledGrapheme[],
  maxWidth: number,
  letterSpacingPx: number,
): number {
  let width = 0;
  for (const [index, grapheme] of graphemes.entries()) {
    const nextWidth =
      width +
      grapheme.width +
      (index > 0
        ? resolveGraphemeSpacing(graphemes[index - 1], letterSpacingPx)
        : 0);
    if (index > 0 && nextWidth > maxWidth + WIDTH_EPSILON_PX) return index;
    width = nextWidth;
  }
  return Math.max(1, graphemes.length);
}

function toSlottedLine(
  graphemes: StyledGrapheme[],
  width: number,
  slot: TextLineSlot,
): BlockTextLine {
  return { ...toBlockTextLine(graphemes, width), slot };
}

function summarizeSlottedLines(
  lines: BlockTextLine[],
  lineHeightPx: number,
  fits: boolean,
  consumedAll: boolean,
): SlottedWrappedTextMeasurement {
  return {
    lines,
    lineCount: lines.length,
    totalHeight: lines.length * lineHeightPx,
    maxLineWidth: lines.reduce(
      (largest, line) => Math.max(largest, line.width),
      0,
    ),
    fits,
    consumedAll,
  };
}
