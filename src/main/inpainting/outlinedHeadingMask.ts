import { fillEnclosedMaskHoles } from "../bubbleLayout/bubbleMaskComponents";
import { projectWindowMask } from "./bubbleLayoutConstraintMask";
import type { InpaintingWindowMask } from "./inpaintingEngine";
import { expandRect, mergeMaskIntoPage, type PixelRect } from "./maskGeometry";
import { dilateBinaryMaskDisk } from "./patternMaskMorphology";
import { maskComponents } from "./rasterMasks";

type Raster = { width: number; height: number; bitmap: Buffer };
type Component = ReturnType<typeof maskComponents>[number];

/** Numbered captions can be too large or ornate for CTD to cover all their ink. */
export function resolveOutlinedHeadingMask(
  sourceText: string,
  source: PixelRect,
  page: Raster,
): InpaintingWindowMask | undefined {
  const heading = sourceText.normalize("NFKC").replace(/\s/g, "");
  const scale = Math.min(source.w, source.h);
  if (scale < 48 || !/^第\d{1,4}[話话].{1,32}$/u.test(heading)) return;
  const radius = Math.min(16, Math.max(4, Math.round(scale * 0.04)));
  const bounds = expandRect(source, page.width, page.height, radius + 3);
  const rgb = sampleHeadingColors(page, bounds);
  const inkKey = dominantDarkInk(rgb.darkBins, bounds.w * bounds.h);
  if (inkKey === undefined) return;
  const ink = matchingInk(rgb.pixels, inkKey);
  const mask = new Uint8Array(ink.length);
  const minArea = Math.max(12, Math.round(scale * scale * 0.0001));
  const expectedStop = heading.endsWith("。");
  const result = addOutlinedGlyphs({
    mask,
    ink,
    pale: rgb.pale,
    bounds,
    minArea,
    radius,
    expectedStop,
  });
  if (result.glyphs < 4 || result.area < source.w * source.h * 0.014) return;
  if (expectedStop && !result.closedStop) return;
  return { bounds, data: mask };
}

function sampleHeadingColors(page: Raster, bounds: PixelRect) {
  const darkBins = new Uint32Array(32 ** 3);
  const count = bounds.w * bounds.h;
  const pixels = new Uint8Array(count * 3);
  const pale = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const offset =
      ((bounds.y + Math.floor(i / bounds.w)) * page.width +
        bounds.x +
        (i % bounds.w)) *
      4;
    const b = page.bitmap[offset];
    const g = page.bitmap[offset + 1];
    const r = page.bitmap[offset + 2];
    pixels[i * 3] = b;
    pixels[i * 3 + 1] = g;
    pixels[i * 3 + 2] = r;
    const low = Math.min(b, g, r);
    const high = Math.max(b, g, r);
    if (high < 96 && high - low <= 33) {
      darkBins[(b >> 2) + (g >> 2) * 32 + (r >> 2) * 1024]++;
    }
    if (low >= 217 && high - low <= 27) pale[i] = 1;
  }
  return { pixels, pale, darkBins };
}

function dominantDarkInk(darkBins: Uint32Array, pixels: number) {
  let key = 0;
  let total = 0;
  for (let i = 0; i < darkBins.length; i++) {
    total += darkBins[i];
    if (darkBins[i] > darkBins[key]) key = i;
  }
  return darkBins[key] >= Math.max(pixels * 0.008, total * 0.1)
    ? key
    : undefined;
}

function matchingInk(pixels: Uint8Array, key: number) {
  const b = (key % 32) * 4 + 1;
  const g = (Math.floor(key / 32) % 32) * 4 + 1;
  const r = Math.floor(key / 1024) * 4 + 1;
  return Uint8Array.from({ length: pixels.length / 3 }, (_, i) =>
    Math.max(
      Math.abs(pixels[i * 3] - b),
      Math.abs(pixels[i * 3 + 1] - g),
      Math.abs(pixels[i * 3 + 2] - r),
    ) <= 14
      ? 1
      : 0,
  );
}

function addOutlinedGlyphs({
  mask,
  ink,
  pale,
  bounds,
  minArea,
  radius,
  expectedStop,
}: {
  mask: Uint8Array;
  ink: Uint8Array;
  pale: Uint8Array;
  bounds: PixelRect;
  minArea: number;
  radius: number;
  expectedStop: boolean;
}) {
  const local = { x: 0, y: 0, w: bounds.w, h: bounds.h };
  const light = { bounds: local, data: pale };
  let area = 0;
  let glyphs = 0;
  let closedStop = false;
  for (const component of maskComponents(ink, bounds.w, bounds.h, minArea)) {
    const { w, h } = component.rect;
    if (
      Math.max(w, h) > Math.min(w, h) * 8 ||
      component.area > mask.length * 0.22
    )
      continue;
    const around = resolveGlyphWithOutline(
      component,
      radius,
      light,
      expectedStop,
    );
    if (!around) continue;
    mergeMaskIntoPage(mask, bounds.w, around.bounds, around.data);
    closedStop ||= around.closedStop;
    area += component.area;
    glyphs++;
  }
  return { area, glyphs, closedStop };
}

function resolveGlyphWithOutline(
  component: Component,
  radius: number,
  light: InpaintingWindowMask,
  expectedStop: boolean,
) {
  const outer = expandRect(
    component.rect,
    light.bounds.w,
    light.bounds.h,
    radius + 2,
  );
  const seed = projectWindowMask(
    { bounds: component.rect, data: component.data },
    outer,
  );
  const pale = projectWindowMask(light, outer);
  const edgeRadius = Math.min(7, radius);
  const edge = dilateBinaryMaskDisk(seed, outer.w, outer.h, edgeRadius);
  if (!hasPaleFringe(seed, edge, pale)) return;

  const enclosure = expectedStop && recognizeRoundStop(component);
  const ink = enclosure
    ? projectWindowMask({ bounds: component.rect, data: enclosure }, outer)
    : seed;
  const near = dilateBinaryMaskDisk(ink, outer.w, outer.h, radius);
  const halo = near.map((pixel, i) => (pixel && pale[i] ? 1 : ink[i]));
  return {
    bounds: outer,
    data: dilateBinaryMaskDisk(halo, outer.w, outer.h, 2),
    closedStop: Boolean(enclosure),
  };
}

function hasPaleFringe(seed: Uint8Array, edge: Uint8Array, pale: Uint8Array) {
  let total = 0;
  let qualified = 0;
  for (let i = 0; i < seed.length; i++) {
    if (!edge[i] || seed[i]) continue;
    total++;
    qualified += pale[i];
  }
  return total >= 24 && qualified >= total * 0.44;
}

function recognizeRoundStop(component: Component): Uint8Array | undefined {
  const { w, h } = component.rect;
  const length = w * h;
  if (
    Math.min(w, h) < 8 ||
    Math.max(w, h) > Math.min(w, h) * 1.23 ||
    component.area > length * 0.59 ||
    component.area < length * 0.17
  )
    return;
  const filled = fillEnclosedMaskHoles(component.data, w, h);
  const enclosed = filled.reduce((sum, pixel) => sum + pixel, 0);
  if (
    enclosed >= length * 0.64 &&
    enclosed <= length * 0.92 &&
    enclosed - component.area >= length * 0.15
  ) {
    return filled;
  }
}
