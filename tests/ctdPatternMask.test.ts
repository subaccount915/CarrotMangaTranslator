import { expect, it, vi } from "vitest";
import { resolveCtdBlockMask } from "../src/main/inpainting/ctdPatternMask";

it("uses nearby Carrot strokes when CTD agrees and falls back on insufficient coverage", () => {
  const bounds = { x: 2, y: 1, w: 13, h: 2 };
  const size = { width: 18, height: 4, bitmap: Buffer.alloc(18 * 4 * 4, 250) };
  const data = new Uint8Array(size.width * size.height);
  const glyphs = new Uint8Array(bounds.w * bounds.h);
  glyphs.fill(1, 1, 10);
  glyphs[12] = 1;
  const carrot = vi.fn(() => ({ windowMask: { bounds, data: glyphs } }));
  data.fill(1, size.width + 3, size.width + 11);
  const ctd = resolveCtdBlockMask(
    { data, mode: "ballons-ctd" },
    size,
    bounds,
    carrot,
  );
  expect(ctd.data[9]).toBe(0);
  expect(carrot).not.toHaveBeenCalled();
  const hybrid = resolveCtdBlockMask(
    { data, mode: "hybrid" },
    size,
    bounds,
    carrot,
  );
  expect(hybrid.data[9]).toBe(1);
  expect(hybrid.data[12]).toBe(0);
  data.fill(0);
  data[size.width + 3] = 1;
  expect(
    resolveCtdBlockMask({ data, mode: "hybrid" }, size, bounds, carrot).data,
  ).toEqual(glyphs);
});

it("keeps the existing region fallback when there is insufficient detector evidence", () => {
  const bounds = { x: 0, y: 0, w: 10, h: 10 };
  const data = new Uint8Array(100);
  const size = { width: 10, height: 10, bitmap: Buffer.alloc(100 * 4, 250) };
  const fallback = () => ({
    windowMask: { bounds, data: new Uint8Array(100).fill(1) },
    filledFallback: true as const,
  });
  data[4] = 1;
  expect(
    resolveCtdBlockMask({ data, mode: "hybrid" }, size, bounds, fallback).data,
  ).toEqual(fallback().windowMask.data);
  data.fill(1, 4, 13);
  expect(
    resolveCtdBlockMask({ data, mode: "hybrid" }, size, bounds, fallback).data,
  ).toEqual(fallback().windowMask.data);
});

it.each(["refined", "recovered"] as const)(
  "uses %s glyphs and their light outline instead of clearing the illustrated rectangle",
  (method) => {
    const width = 90;
    const height = 90;
    const bounds = { x: 10, y: 10, w: 70, h: 70 };
    const bitmap = Buffer.alloc(width * height * 4, 60);
    const seed = new Uint8Array(width * height);
    const paint = (x: number, y: number, value: number) =>
      bitmap.fill(value, (y * width + x) * 4, (y * width + x) * 4 + 3);
    for (const [left, top] of [
      [16, 16],
      [60, 16],
      [16, 60],
      [60, 60],
    ]) {
      for (let y = top - 3; y < top + 15; y++) {
        for (let x = left - 3; x < left + 15; x++) {
          const glyph = x >= left && x < left + 12 && y >= top && y < top + 12;
          paint(x, y, glyph ? 10 : 235);
          if (glyph) seed[y * width + x] = 1;
        }
      }
    }
    seed[2 * width + 2] = 1;
    const fallback = () => ({
      windowMask: { bounds, data: new Uint8Array(bounds.w * bounds.h).fill(1) },
      filledFallback: true as const,
    });
    const evidence = {
      mode: "hybrid" as const,
      data: method === "refined" ? seed : new Uint8Array(seed.length),
      recovered: seed,
    };
    const result = resolveCtdBlockMask(
      evidence,
      { width, height, bitmap },
      bounds,
      fallback,
    );
    const at = (x: number, y: number) =>
      result.data[(y - bounds.y) * bounds.w + x - bounds.x];
    expect(result.bounds).toEqual(bounds);
    expect(at(16, 16)).toBe(1);
    expect(at(14, 14)).toBe(1);
    expect(at(45, 45)).toBe(0);

    const whiteBackground = Buffer.alloc(bitmap.length, 250);
    expect(
      resolveCtdBlockMask(
        evidence,
        { width, height, bitmap: whiteBackground },
        bounds,
        fallback,
      ).data,
    ).toEqual(fallback().windowMask.data);
  },
);

it("adds recovered pixels only to components that overlap selected ink", () => {
  const bounds = { x: 1, y: 1, w: 10, h: 3 };
  const size = { width: 12, height: 5, bitmap: Buffer.alloc(12 * 5 * 4, 250) };
  const data = new Uint8Array(size.width * size.height);
  data.fill(1, 14, 17);
  const recovered = data.slice();
  recovered[17] = 1;
  recovered[20] = 1;
  recovered[21] = 1;
  const glyphs = new Uint8Array(bounds.w * bounds.h);
  glyphs.fill(1, 1, 4);
  const fallback = () => ({ windowMask: { bounds, data: glyphs } });
  expect(
    resolveCtdBlockMask(
      { data, mode: "hybrid", recovered },
      size,
      bounds,
      fallback,
    ).data.slice(0, 10),
  ).toEqual(Uint8Array.of(0, 1, 1, 1, 1, 0, 0, 0, 0, 0));
  expect(
    resolveCtdBlockMask(
      { data, mode: "ballons-ctd", recovered },
      size,
      bounds,
      fallback,
    ).data,
  ).toEqual(glyphs);
});
