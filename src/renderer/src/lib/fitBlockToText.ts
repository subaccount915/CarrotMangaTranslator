import { resolveBlockDisplayText } from "../../../shared/blockDisplayText";
import { getActiveGeneratedLettering } from "../../../shared/generatedLettering";
import { constrainEditableRenderBbox } from "../../../shared/editableRenderGeometry";
import { resolveFontWidthScale } from "../../../shared/geometry";
import { parseRichText } from "../../../shared/richTextMarkup";
import { hasInlineTextShadow } from "../../../shared/richTextShadow";
import type { TranslationBlock } from "../../../shared/textTypes";
import type { BlockFontCatalog } from "./fonts";
import { resolvePageDialogueFontSizes } from "./dialogueFontSizeMatching";
import {
  resolveBlockTextLayout,
  type BlockTextLayout,
  type PixelRect,
  type ViewportSize,
} from "./overlayLayout";
import { resolvePageSourceFontFaceFallbacks } from "./sourceFontSizeMatching";

export type TextBoxFitReason =
  "empty" | "unsupported" | "bubble-layout" | "no-safe-fit";
export type TextBoxFitResult =
  { patch: Partial<TranslationBlock> } | { reason: TextBoxFitReason };
type LayoutContext = {
  pageSize: ViewportSize;
  catalog: BlockFontCatalog;
  sourceFontFaceFallbackPx?: number;
  dialogueFontSizePx?: number;
};

/** Tighten only when the production layout can prove the same text and placement. */
// eslint-disable-next-line complexity -- The action rejects unsupported geometry before testing safe candidates.
export function fitBlockToText(
  block: TranslationBlock,
  pageSize: ViewportSize,
  catalog: BlockFontCatalog,
  pageBlocks: readonly TranslationBlock[] = [block],
  sourceFontFaceFallbackPx?: number,
): TextBoxFitResult {
  const text = resolveBlockDisplayText(block);
  if (!text.trim()) return { reason: "empty" };
  const fittedText =
    block.translatedText === text ? trimEdgeBlankLines(text) : text;
  if (block.bubbleLayout) return { reason: "bubble-layout" };
  if (
    block.curveLayout ||
    block.perspectiveTransform ||
    block.warpTransform ||
    getActiveGeneratedLettering(block)
  )
    return { reason: "unsupported" };
  const context = createLayoutContext(
    block,
    pageSize,
    catalog,
    pageBlocks,
    sourceFontFaceFallbackPx,
  );
  const before = layout(block, text, context);
  if (before.overflow || !before.lines?.length)
    return { reason: "no-safe-fit" };
  if (hasScaledAbsoluteInlineStyle(block, text, before.fontSizePx))
    return { reason: "unsupported" };
  const bounds = textBounds(before, block);
  if (!bounds) return { reason: "no-safe-fit" };
  for (const nextRect of candidateRects(bounds, before.rect)) {
    if (
      nextRect.width > before.rect.width ||
      nextRect.height > before.rect.height ||
      (nextRect.width >= before.rect.width - 0.5 &&
        nextRect.height >= before.rect.height - 0.5)
    )
      continue;
    const bbox = toNormalizedBbox(
      nextRect,
      before.rect,
      pageSize,
      block.rotationDeg ?? 0,
    );
    const constrained = constrainEditableRenderBbox(block, bbox);
    if (
      ["x", "y", "w", "h"].some(
        (key) =>
          Math.abs(
            bbox[key as keyof typeof bbox] -
              constrained[key as keyof typeof bbox],
          ) > 0.001,
      )
    )
      continue;
    const patch: Partial<TranslationBlock> = {
      renderBbox: bbox,
      renderBboxSpace: "normalized_1000",
      ...(fittedText !== text ? { translatedText: fittedText } : {}),
      ...(Math.abs(before.fontSizePx - block.fontSizePx) > 0.001
        ? { fontSizePx: before.fontSizePx }
        : {}),
      autoFitText: false,
      fontSizeIntent: "manual",
    };
    const afterBlock = { ...block, ...patch };
    const after = layout(afterBlock, fittedText, {
      ...context,
      dialogueFontSizePx: undefined,
    });
    if (sameTextLayout(before, after, block, afterBlock, nextRect))
      return { patch };
  }
  return { reason: "no-safe-fit" };
}

function createLayoutContext(
  block: TranslationBlock,
  pageSize: ViewportSize,
  catalog: BlockFontCatalog,
  pageBlocks: readonly TranslationBlock[],
  sourceFontFaceFallbackPx?: number,
): LayoutContext {
  return {
    pageSize,
    catalog,
    sourceFontFaceFallbackPx:
      sourceFontFaceFallbackPx ??
      resolvePageSourceFontFaceFallbacks(pageBlocks, pageSize).get(block.id),
    dialogueFontSizePx: resolvePageDialogueFontSizes(
      pageBlocks,
      pageSize,
      catalog,
    ).get(block.id),
  };
}

function layout(
  block: TranslationBlock,
  text: string,
  context: LayoutContext,
): BlockTextLayout {
  return resolveBlockTextLayout(
    block,
    text,
    context.pageSize,
    context.pageSize,
    context.catalog,
    {
      sourceFontFaceFallbackPx: context.sourceFontFaceFallbackPx,
      dialogueFontSizePx: context.dialogueFontSizePx,
    },
  );
}

function hasScaledAbsoluteInlineStyle(
  block: TranslationBlock,
  text: string,
  displayedSize: number,
): boolean {
  if (Math.abs(displayedSize - block.fontSizePx) < 0.001) return false;
  if (
    block.textGlow?.enabled &&
    block.textGlow.opacity > 0 &&
    block.textGlow.blurPx > 0
  )
    return true;
  return parseRichText(text).runs.some(
    (run) =>
      hasInlineTextShadow(run) ||
      [
        run.sizePx,
        run.outlineWidthPx,
        run.outerOutlineWidthPx,
        run.glowBlurPx,
        run.shadowOffsetXpx,
        run.shadowOffsetYpx,
        run.shadowBlurPx,
      ].some((v) => v !== undefined),
  );
}

function horizontalLineRects(
  layout: BlockTextLayout,
  block: TranslationBlock,
): PixelRect[] {
  const lines = layout.lines ?? [];
  const scaleX = resolveFontWidthScale(block.fontWidthScale);
  const largestFontSize = lines
    .flatMap((line) => line.runs)
    .reduce(
      (largest, run) =>
        Math.max(largest, run.renderedFontSizePx ?? layout.fontSizePx),
      layout.fontSizePx,
    );
  const ordinaryHeight = largestFontSize * block.lineHeight;
  const totalHeight = lines.reduce(
    (sum, line) =>
      sum +
      (line.leadingOffsetPx ?? 0) +
      (line.lineBoxHeightPx ?? ordinaryHeight),
    0,
  );
  let y = (layout.layoutHeight - totalHeight) / 2;
  return lines.map((line) => {
    const height = line.lineBoxHeightPx ?? ordinaryHeight;
    y += line.leadingOffsetPx ?? 0;
    const available = layout.textContentWidth;
    const extra = Math.max(0, available - line.width);
    const alignment =
      block.textAlign === "left"
        ? 0
        : block.textAlign === "right"
          ? extra
          : extra / 2;
    const rect = {
      left: alignment * scaleX,
      top: y,
      width: line.width * scaleX,
      height,
    };
    y += height;
    return rect;
  });
}
function lineRects(
  layout: BlockTextLayout,
  block: TranslationBlock,
): PixelRect[] {
  return block.renderDirection === "vertical"
    ? verticalLineRects(layout, block)
    : horizontalLineRects(layout, block);
}

function verticalLineRects(
  layout: BlockTextLayout,
  block: TranslationBlock,
): PixelRect[] {
  const lines = layout.lines ?? [];
  const scaleX = resolveFontWidthScale(block.fontWidthScale);
  const columnFontSize = lines
    .flatMap((line) => line.runs)
    .reduce(
      (largest, run) =>
        Math.max(largest, run.renderedFontSizePx ?? layout.fontSizePx),
      layout.fontSizePx,
    );
  const widths = lines.map(
    (line) =>
      (line.lineBoxHeightPx ?? columnFontSize * block.lineHeight) * scaleX,
  );
  const totalWidth = widths.reduce(
    (sum, width, index) =>
      sum + width + (lines[index].leadingOffsetPx ?? 0) * scaleX,
    0,
  );
  let right = (layout.layoutWidth + totalWidth) / 2;
  return lines.map((line, index) => {
    const width = widths[index];
    right -= (line.leadingOffsetPx ?? 0) * scaleX + width;
    const available = layout.fitInnerHeight;
    const extra = Math.max(0, available - line.width);
    const alignment =
      block.textAlign === "left"
        ? 0
        : block.textAlign === "right"
          ? extra
          : extra / 2;
    return {
      left: right,
      top: alignment,
      width,
      height: line.width,
    };
  });
}
function textBounds(
  layout: BlockTextLayout,
  block: TranslationBlock,
): PixelRect | null {
  const rects = lineRects(layout, block).filter(
    (rect, index) =>
      rect.width > 0 &&
      Boolean(layout.lines?.[index] && hasVisibleLine(layout.lines[index])),
  );
  if (!rects.length) return null;
  const left = Math.min(...rects.map((r) => r.left));
  const top = Math.min(...rects.map((r) => r.top));
  const right = Math.max(...rects.map((r) => r.left + r.width));
  const bottom = Math.max(...rects.map((r) => r.top + r.height));
  return { left, top, width: right - left, height: bottom - top };
}
function expand(rect: PixelRect, padding: number): PixelRect {
  return {
    left: rect.left - padding,
    top: rect.top - padding,
    width: rect.width + padding * 2,
    height: rect.height + padding * 2,
  };
}
function candidateRects(bounds: PixelRect, old: PixelRect): PixelRect[] {
  return [2, 4, 8, 16, 32].flatMap((padding) => {
    const expanded = expand(bounds, padding);
    const left = Math.max(0, expanded.left);
    const top = Math.max(0, expanded.top);
    const right = Math.min(old.width, expanded.left + expanded.width);
    const bottom = Math.min(old.height, expanded.top + expanded.height);
    return [{ left, top, width: right - left, height: bottom - top }, expanded];
  });
}
function toNormalizedBbox(
  inner: PixelRect,
  old: PixelRect,
  page: ViewportSize,
  rotation: number,
) {
  const radians = (rotation * Math.PI) / 180;
  const dx = inner.left + inner.width / 2 - old.width / 2;
  const dy = inner.top + inner.height / 2 - old.height / 2;
  const centerX =
    old.left + old.width / 2 + dx * Math.cos(radians) - dy * Math.sin(radians);
  const centerY =
    old.top + old.height / 2 + dx * Math.sin(radians) + dy * Math.cos(radians);
  return {
    x: ((centerX - inner.width / 2) / page.width) * 1000,
    y: ((centerY - inner.height / 2) / page.height) * 1000,
    w: (inner.width / page.width) * 1000,
    h: (inner.height / page.height) * 1000,
  };
}
function trimEdgeBlankLines(value: string): string {
  return value
    .replace(/^(?:[^\S\r\n]*(?:\r\n?|\n))+/u, "")
    .replace(/(?:(?:\r\n?|\n)[^\S\r\n]*)+$/u, "");
}

function hasVisibleLine(
  line: NonNullable<BlockTextLayout["lines"]>[number],
): boolean {
  return line.runs.some((run) => /\S/u.test(run.text));
}

function sameTextLayout(
  before: BlockTextLayout,
  after: BlockTextLayout,
  oldBlock: TranslationBlock,
  newBlock: TranslationBlock,
  inner: PixelRect,
): boolean {
  if (
    after.overflow ||
    Math.abs(before.fontSizePx - after.fontSizePx) > 0.01 ||
    !before.lines ||
    !after.lines
  )
    return false;
  const oldRects = lineRects(before, oldBlock);
  const newRects = lineRects(after, newBlock);
  const visibleBefore = before.lines
    .map((line, index) => ({ line, rect: oldRects[index] }))
    .filter(({ line }) => hasVisibleLine(line));
  const visibleAfter = after.lines
    .map((line, index) => ({ line, rect: newRects[index] }))
    .filter(({ line }) => hasVisibleLine(line));
  if (visibleBefore.length !== visibleAfter.length) return false;
  return visibleBefore.every(({ line, rect: a }, index) => {
    const other = visibleAfter[index];
    const b = other?.rect;
    if (!other || !a || !b) return false;
    return (
      line.runs.map((r) => r.text).join("") ===
        other.line.runs.map((r) => r.text).join("") &&
      Math.abs(a.left - b.left - inner.left) <= 1 &&
      Math.abs(a.top - b.top - inner.top) <= 1 &&
      Math.abs(a.width - b.width) <= 1 &&
      Math.abs(a.height - b.height) <= 1
    );
  });
}
