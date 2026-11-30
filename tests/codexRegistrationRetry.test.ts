import { afterEach, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { createCodexInpaintingEngine } from "../src/main/inpainting/codexInpaintingEngine";
import {
  pasteCodexRepair,
  saveRejectedCodexPatch,
} from "../src/main/inpainting/codexRepairPaste";
import { CodexRegistrationError } from "../src/main/inpainting/codexRegistrationError";
import { createCodexBoundaryPreview } from "../src/main/inpainting/codexBoundaryPreview";
import { registerTypesettingPatch } from "../src/main/pipeline/codexTypesettingRegistration";
import type {
  CaptureCodexImage,
  CapturedCodexImage,
} from "../src/main/inpainting/inpaintingEngine";
import type { CodexAppServerClient } from "../src/main/codexAppServerClient";
vi.mock("electron", () => ({
  app: { getVersion: () => "fixture" },
  nativeImage: {
    createFromBitmap: (data: Buffer, size: { width: number; height: number }) =>
      new Raster(data, size.width, size.height),
    createFromBuffer: (bytes: Buffer) => {
      const png = PNG.sync.read(bytes);
      return new Raster(png.data, png.width, png.height);
    },
  },
}));
const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0))
    await rm(dir, { recursive: true, force: true });
});
it.each(["complete", "retry-fails", "retry-cache-write-fails"] as const)(
  "retries a rejected large painted area with independently checked smaller regions (%s)",
  async (outcome) => {
    const directory = await mkdtemp(
      join(tmpdir(), "codex-registration-retry-"),
    );
    dirs.push(directory);
    const width = 800,
      height = 600;
    const { bitmap, mask } = makeRetryPage(width, height);
    const original = Buffer.from(bitmap);
    const turn = vi.fn<CodexAppServerClient["runEphemeralTurn"]>(
      async (request) => {
        const images = request.input.filter((item) => item.type === "image");
        expect(images).toHaveLength(3);
        const source = PNG.sync.read(
          Buffer.from(images[2].url.split(",")[1], "base64"),
        );
        const permission = PNG.sync.read(
          Buffer.from(images[1].url.split(",")[1], "base64"),
        );
        const invalid =
          turn.mock.calls.length === 1 ||
          (outcome !== "complete" && turn.mock.calls.length === 3);
        for (let i = 0; i < source.width * source.height; i++) {
          if (invalid) source.data.fill(12, i * 4, i * 4 + 3);
          else if (permission.data[i * 4])
            source.data.fill(255, i * 4, i * 4 + 3);
        }
        return {
          threadId: "fixture",
          turnId: "fixture",
          itemId: "fixture",
          text: JSON.stringify({
            result: PNG.sync.write(source).toString("base64"),
          }),
        };
      },
    );
    const engine = createCodexInpaintingEngine(
      { runEphemeralTurn: turn },
      directory,
      new AbortController().signal,
      async () => {},
    );
    const captures = Array.from({ length: 3 }, (_, i) => ({
      id: randomUUID(),
      saveRejectedPatch: vi.fn<CapturedCodexImage["saveRejectedPatch"]>(
        async () => outcome !== "retry-cache-write-fails" || i !== 2,
      ),
    }));
    let captureIndex = 0;
    const onCodexImage = vi.fn<CaptureCodexImage>(async ({ png, rect }) => {
      const returned = PNG.sync.read(png);
      expect([returned.width, returned.height]).toEqual([rect.w, rect.h]);
      // The first frame fails registration and must remain available for local review.
      if (captureIndex === 0) {
        expect(rect).toEqual({ x: 0, y: 0, w: width, h: height });
        expect(returned.data[0]).toBe(12);
      }
      return captures[captureIndex++];
    });
    const operation = engine.inpaint(
      bitmap,
      width,
      height,
      mask,
      [{ x: 100, y: 100, w: 600, h: 400 }],
      { featherPx: 0, onCodexImage },
    );
    if (outcome !== "complete") {
      const error: unknown = await operation.catch((cause: unknown) => cause);
      expect(error).toBeInstanceOf(CodexRegistrationError);
      if (!(error instanceof CodexRegistrationError)) throw error;
      expect(error.cachedResultId).toBe(captures[2].id);
      expect(error.initialResultId).toBe(captures[0].id);
      expect(error.message).toContain("구도·경계");
      expect(Object.getOwnPropertyNames(error)).not.toContain(
        "boundaryPreview",
      );
      expect(JSON.stringify(error)).not.toContain("base64");
      const preview = error.boundaryPreview;
      if (!preview) throw new Error("Expected a local mismatch preview");
      expect(preview).toMatchObject({
        kind: "mask-cell",
        pageWidth: width,
        pageHeight: height,
      });
      const { focus, context } = preview;
      // The terminal retry owns the lower-right mask, away from original crop origin.
      expect(preview.workArea).toEqual(onCodexImage.mock.calls[2][0].rect);
      expect(focus.x).toBeGreaterThanOrEqual(579 - 15);
      expect(focus.y).toBeGreaterThanOrEqual(379 - 15);
      expect((focus.x - preview.workArea.x) % 16).toBe(0);
      expect((focus.y - preview.workArea.y) % 16).toBe(0);
      expect([focus.w, focus.h]).toEqual([16, 16]);
      const source = PNG.sync.read(
        Buffer.from(preview.sourceUrl.split(",")[1], "base64"),
      );
      const returned = PNG.sync.read(
        Buffer.from(preview.registeredUrl.split(",")[1], "base64"),
      );
      expect([source.width, source.height]).toEqual([context.w, context.h]);
      expect([returned.width, returned.height]).toEqual([
        source.width,
        source.height,
      ]);
      const sample =
        ((focus.y - context.y) * source.width + focus.x - context.x) * 4;
      expect(source.data[sample]).toBe(
        original[(focus.y * width + focus.x) * 4],
      );
      expect(returned.data[sample]).toBe(12);
      expect(bitmap).toEqual(original);
    } else {
      await operation;
      expect(bitmap[(180 * width + 160) * 4]).toBe(255);
      expect(bitmap[(390 * width + 590) * 4]).toBe(255);
      let changedOutsideMask = 0;
      for (let i = 0; i < mask.length; i++)
        if (
          !mask[i] &&
          !bitmap
            .subarray(i * 4, i * 4 + 4)
            .equals(original.subarray(i * 4, i * 4 + 4))
        )
          changedOutsideMask++;
      expect(changedOutsideMask).toBe(0);
    }
    expect(turn).toHaveBeenCalledTimes(3);
    expect(onCodexImage).toHaveBeenCalledTimes(3);
    expect(
      onCodexImage.mock.calls.map(([image]) => [
        image.attempt,
        image.initialResultId,
      ]),
    ).toEqual([
      ["initial", undefined],
      ["retry", captures[0].id],
      ["retry", captures[0].id],
    ]);
    expect(captures[0].saveRejectedPatch).toHaveBeenCalledTimes(1);
    expect(captures[1].saveRejectedPatch).not.toHaveBeenCalled();
    expect(captures[2].saveRejectedPatch).toHaveBeenCalledTimes(
      outcome === "complete" ? 0 : 1,
    );
  },
);

function makeRetryPage(width: number, height: number) {
  const bitmap = Buffer.alloc(width * height * 4, 255);
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const selected =
        (x >= 150 && x < 200 && y >= 170 && y < 220) ||
        (x >= 580 && x < 630 && y >= 380 && y < 430);
      if (selected) mask[y * width + x] = 1;
      const value = selected ? 0 : x % 31 === 0 || y % 37 === 0 ? 96 : 255;
      bitmap.fill(value, (y * width + x) * 4, (y * width + x) * 4 + 3);
    }
  return { mask, bitmap };
}

it("caches only effective native paste pixels and keeps partly transparent pixels at their original alpha", async () => {
  const page = Buffer.alloc(8 * 4, 255);
  page.set([11, 22, 33, 0], 4 * 4);
  page.set([10, 20, 30, 128], 5 * 4);
  const original = Buffer.from(page);
  const rect = { x: 1, y: 0, w: 6, h: 1 };
  const output = new PNG({ width: 6, height: 1 });
  output.data.fill(42);
  for (let local = 0; local < 6; local++)
    output.data[local * 4 + 3] = page[(local + 1) * 4 + 3];
  output.data.fill(255, 5 * 4, 6 * 4); // This writable pixel is already identical.
  const repair = {
    output,
    difference: { opacity: Float64Array.from([1, 0, 1, 1, 0.5, 1]) },
  };
  const request = {
    bitmap: page,
    width: 8,
    height: 1,
    mask: new Uint8Array(8).fill(1),
    windows: [rect],
    signal: new AbortController().signal,
    mode: "paint" as const,
    feather: 0,
    protectedMask: Uint8Array.from([0, 0, 0, 1, 0, 0, 0, 0]),
  };
  const saveRejectedPatch = vi.fn<CapturedCodexImage["saveRejectedPatch"]>(
    async () => true,
  );
  const id = randomUUID();
  expect(
    await saveRejectedCodexPatch(
      { id, saveRejectedPatch },
      request,
      rect,
      repair,
    ),
  ).toBe(id);
  expect(page).toEqual(original);
  const [{ png, writeMask }] = saveRejectedPatch.mock.calls[0];
  expect([...writeMask]).toEqual([1, 0, 0, 0, 1, 0]);
  const patch = PNG.sync.read(png);
  pasteCodexRepair(request, rect, repair);
  for (let local = 0; local < 6; local++) {
    const bytes = patch.data.subarray(local * 4, (local + 1) * 4);
    expect(bytes).toEqual(
      writeMask[local]
        ? page.subarray((local + 1) * 4, (local + 2) * 4)
        : Buffer.alloc(4),
    );
  }
  expect(patch.data[4 * 4 + 3]).toBe(128);
  expect(
    await saveRejectedCodexPatch(
      { id, saveRejectedPatch },
      request,
      rect,
      repair,
    ),
  ).toBeUndefined();
  expect(saveRejectedPatch).toHaveBeenCalledTimes(1);
});

it("reports the sampled failing side or actual paint bounds when a mask cell did not fail", () => {
  const source = new PNG({ width: 320, height: 50 });
  source.data.fill(255);
  // Distinct stationary texture keeps global registration anchored outside the damaged side.
  for (let at = 0; at < source.width * source.height; at++) {
    const tone = 90 + ((Math.imul(at, 2654435761) >>> 21) % 166);
    source.data.fill(tone, at * 4, at * 4 + 3);
  }
  const generated = PNG.sync.read(PNG.sync.write(source));
  const mask = new Uint8Array(320 * 50);
  mask.fill(1, 26 * 320 + 13, 26 * 320 + 291);
  const erase = { x: 5, y: 20, w: 310, h: 12 };
  const crop = { x: 30, y: 80, w: 320, h: 50 };
  const page = { width: 400, height: 200 };
  const rasters = { source, registered: generated, paintedMask: mask };
  const aligned = registerTypesettingPatch(source, generated, erase, mask);
  const fallback = createCodexBoundaryPreview(
    rasters,
    aligned,
    erase,
    crop,
    page,
  );
  expect(fallback.kind).toBe("erase");
  expect(fallback.focus).toEqual({ x: 43, y: 106, w: 278, h: 1 });
  expect(fallback.context).toEqual(crop);
  const image = PNG.sync.read(
    Buffer.from(fallback.sourceUrl.split(",")[1], "base64"),
  );
  expect(image.width).toBe(192);
  for (let y = 15; y < 20; y++)
    for (let x = 5; x < 315; x++)
      generated.data.fill(0, (y * 320 + x) * 4, (y * 320 + x) * 4 + 3);
  const rejected = registerTypesettingPatch(source, generated, erase);
  expect(rejected.accepted).toBe(false);
  const side = createCodexBoundaryPreview(rasters, rejected, erase, crop, page);
  expect(side).toMatchObject({
    kind: "side",
    focus: { x: 35, y: 95, w: 310, h: 5 },
  });
});
/** Native-image boundary double; the real Electron decoder is also exercised by the local smoke. */
class Raster {
  constructor(
    readonly data: Buffer,
    readonly width: number,
    readonly height: number,
  ) {}
  isEmpty() {
    return false;
  }
  toBitmap() {
    return Buffer.from(this.data);
  }
  toPNG() {
    const png = new PNG({ width: this.width, height: this.height });
    png.data = this.data;
    return PNG.sync.write(png);
  }
  toDataURL() {
    return `data:image/png;base64,${this.toPNG().toString("base64")}`;
  }
  getSize() {
    return { width: this.width, height: this.height };
  }
  resize(size: { width: number; height: number }) {
    const data = Buffer.alloc(size.width * size.height * 4);
    for (let y = 0; y < size.height; y++)
      for (let x = 0; x < size.width; x++) {
        const offset =
          (Math.floor((y * this.height) / size.height) * this.width +
            Math.floor((x * this.width) / size.width)) *
          4;
        this.data.copy(data, (y * size.width + x) * 4, offset, offset + 4);
      }
    return new Raster(data, size.width, size.height);
  }
  crop(rect: { x: number; y: number; width: number; height: number }) {
    expect(rect.x + rect.width).toBeLessThanOrEqual(this.width);
    expect(rect.y + rect.height).toBeLessThanOrEqual(this.height);
    const data = Buffer.alloc(rect.width * rect.height * 4);
    for (let y = 0; y < rect.height; y++) {
      const start = ((y + rect.y) * this.width + rect.x) * 4;
      this.data.copy(data, y * rect.width * 4, start, start + rect.width * 4);
    }
    return new Raster(data, rect.width, rect.height);
  }
}
