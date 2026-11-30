import type { MangaPage } from "../../shared/libraryTypes";
import type { TranslationBlock } from "../../shared/textTypes";
import {
  bboxToPixelRect,
  expandRect,
  type PixelRect,
} from "../inpainting/maskGeometry";
import { maskComponents } from "../inpainting/rasterMasks";
import { projectWindowMask } from "../inpainting/bubbleLayoutConstraintMask";

export function findLargeSubtitle(
  page: MangaPage,
  block: TranslationBlock,
  expected: number,
  mask: Uint8Array,
) {
  const anchor = bboxToPixelRect(block.bbox, page);
  const size = anchor.w;
  if (expected < 2 || expected > 6 || anchor.h < size * 1.6) return null;
  const x = Math.max(0, anchor.x - size * (expected + 2));
  const y = anchor.y + anchor.h;
  const right = Math.min(page.width, anchor.x + size * (expected + 2));
  const bottom = Math.min(page.height, y + Math.round(size * 2.3));
  if (bottom <= y) return null;
  const bounds = { x, y, w: right - x, h: bottom - y };
  const data = projectWindowMask(
    { bounds: { x: 0, y: 0, w: page.width, h: page.height }, data: mask },
    bounds,
  );
  const components = maskComponents(data, bounds.w, bounds.h, 16).map(
    ({ rect }) => rect,
  );
  const glyphs = components.filter(
    (rect) => rect.h >= size * 0.75 && rect.w >= size * 0.5,
  );
  if (glyphs.length !== expected || !shareTitleRow(glyphs, size)) return null;
  const ink = union(glyphs);
  const stops = components.filter((rect) =>
    isTerminalTitleDot(rect, ink, size),
  );
  const stop = stops.length === 1 ? stops[0] : undefined;
  const subtitle = stop ? union([ink, stop]) : ink;
  return expandRect(
    { ...subtitle, x: subtitle.x + x, y: subtitle.y + y },
    page.width,
    page.height,
    7,
  );
}

function shareTitleRow(glyphs: PixelRect[], size: number) {
  const top = Math.max(...glyphs.map((glyph) => glyph.y));
  return glyphs.every((glyph) => top - glyph.y < size * 0.45);
}

function isTerminalTitleDot(rect: PixelRect, ink: PixelRect, size: number) {
  const gap = rect.x - (ink.x + ink.w);
  return (
    gap >= 0 &&
    gap < size * 0.5 &&
    rect.y >= ink.y + ink.h * 0.45 &&
    rect.y + rect.h <= ink.y + ink.h + size * 0.18 &&
    rect.w >= size * 0.25 &&
    rect.w <= size * 0.66 &&
    rect.h >= rect.w * 0.75 &&
    rect.h <= rect.w * 1.3
  );
}

export function nearby(a: PixelRect, b: PixelRect) {
  const dx = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w);
  const dy = Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h);
  return Math.max(dx, dy) <= Math.min(a.w, a.h, b.w, b.h) * 0.5;
}

export function adjacentTitleRegions(a: PixelRect, b: PixelRect) {
  return (
    nearby(a, b) ||
    shareTitleAxis(a, b) ||
    shareTitleAxis(transpose(a), transpose(b))
  );
}

export function expandTitleBelow(
  rect: PixelRect,
  width: number,
  height: number,
) {
  const scale = Math.round(Math.min(rect.w, rect.h) * 0.75);
  const span = expandRect(rect, width, height, Math.round(scale * 0.55));
  const bottom = Math.min(height, rect.y + rect.h + scale);
  const y = Math.max(0, rect.y - Math.round(scale * 0.15));
  return { x: span.x, y, w: span.w, h: bottom - y };
}

function shareTitleAxis(a: PixelRect, b: PixelRect) {
  const overlap = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  const size = Math.min(a.h, b.h);
  const gap = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w);
  return overlap >= size * 0.45 && gap <= size * 3.8;
}

function transpose(rect: PixelRect): PixelRect {
  return { x: rect.y, y: rect.x, w: rect.h, h: rect.w };
}

export function overlapFraction(a: PixelRect, b: PixelRect) {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (w * h) / (a.w * a.h);
}

export function union(rects: PixelRect[]): PixelRect {
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  return {
    x,
    y,
    w: Math.max(...rects.map((rect) => rect.x + rect.w)) - x,
    h: Math.max(...rects.map((rect) => rect.y + rect.h)) - y,
  };
}
