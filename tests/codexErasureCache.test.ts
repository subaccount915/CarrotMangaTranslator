import { ok } from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { PNG } from "pngjs";
import { afterEach, expect, it, vi } from "vitest";
import { makeChapter, makePage } from "./unifiedInpaintingUiFixtures";
import { openChapter } from "../src/main/library";
import { configureBatchAppPaths } from "../src/main/appPaths";
import {
  getCodexErasureResult,
  listCodexErasureResults,
  captureCodexErasureResults,
} from "../src/main/inpainting/codexErasureCache";
import { applyCodexErasureResult } from "../src/main/inpainting/applyCodexErasureImage";
import {
  withApprovedImageRedactions,
  imageFingerprint,
} from "../src/main/imageRedactionContext";
import { InpaintingRevisionStore } from "../src/main/inpainting/inpaintingRevisionStore";
import type { GetCodexErasureResultRequest } from "../src/shared/codexErasureResults";
import { retouchIpcContracts } from "../src/shared/ipcRetouchContracts";
import {
  applyCodexErasureCrop,
  composeCodexErasureVariants,
} from "../src/main/inpainting/codexErasureVariants";

import {
  saveCodexRejectedPatch,
  maskedCodexFilename,
} from "../src/main/inpainting/codexErasureMaskedPatch";

vi.mock("electron", () => ({
  app: { getVersion: () => "test", getPath: () => tmpdir() },
  nativeImage: {
    createFromPath: (path: string) => ({
      toPNG: () => readFileSync(path),
      isEmpty: () => false,
    }),
    createFromBuffer: (bytes: Buffer) => ({
      toPNG: () => bytes,
      isEmpty: () => false,
    }),
  },
}));

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
  vi.unstubAllEnvs();
});
function line(values: number[]) {
  const png = new PNG({ width: values.length, height: 1 });
  for (const [x, v] of values.entries()) png.data.set([v, v, v, 255], x * 4);
  return png;
}
function reds(png: Buffer) {
  return [...PNG.sync.read(png).data].filter((_, i) => i % 4 === 0);
}
function previewPixels(url: string) {
  return reds(Buffer.from(url.split(",")[1], "base64"));
}

it("replays both immutable pre-job variants over the current working page, verifies preview revisions and publishes with undo", async () => {
  const root = await mkdtemp(join(tmpdir(), "codex-cache-"));
  roots.push(root);
  const paths = { dataRoot: root };
  vi.stubEnv("MANGA_TRANSLATOR_DATA_ROOT", root);
  const { libraryDir } = configureBatchAppPaths(root);
  expect(libraryDir).toEqual(join(root, "library"));
  const workId = randomUUID(),
    chapterId = randomUUID();
  const workDir = join(libraryDir, "works", workId);
  const chapterDir = join(workDir, "chapters", chapterId);
  const originalPath = join(chapterDir, "pages", "001.png");
  const retouchPath = join(chapterDir, "inpainted", "retouch.png");
  await mkdir(dirname(originalPath), { recursive: true });
  await mkdir(dirname(retouchPath), { recursive: true });
  await writeFile(originalPath, PNG.sync.write(line([10, 20, 30, 40, 50, 60])));
  await writeFile(retouchPath, PNG.sync.write(line([10, 21, 30, 90, 50, 60])));
  const { dataUrl: _url, ...diskPage } = makePage();
  const seeded = {
    ...diskPage,
    id: randomUUID(),
    width: 6,
    height: 1,
    imagePath: originalPath,
    inpaintedImagePath: retouchPath,
  };
  await writeFile(
    join(libraryDir, "index.json"),
    JSON.stringify({ workOrder: [workId] }),
  );
  await writeFile(
    join(workDir, "work.json"),
    JSON.stringify({
      id: workId,
      title: "work",
      chapterOrder: [chapterId],
      updatedAt: seeded.updatedAt,
      createdAt: seeded.createdAt,
    }),
  );
  await writeFile(
    join(chapterDir, "chapter.json"),
    JSON.stringify({
      ...makeChapter(),
      id: chapterId,
      workId,
      pages: [seeded],
      pageOrder: [seeded.id],
    }),
  );
  const page = (await openChapter(chapterId)).pages[0];
  const capture = captureCodexErasureResults(paths, chapterId, page);
  const generated = line([77, 51, 33, 44]);
  generated.data[3] = 0;
  const first = {
    png: PNG.sync.write(generated),
    rect: { x: 0, y: 0, w: 4, h: 1 },
  };
  await withApprovedImageRedactions(
    [
      {
        ...page,
        fingerprint: await imageFingerprint(originalPath),
        strokes: [
          {
            shape: "rectangle",
            size: 1,
            points: [
              { x: 0, y: 0 },
              { x: 2, y: 1 },
            ],
          },
        ],
      },
    ],
    async () => {
      const handle = await capture({ ...first, attempt: "initial" });
      ok(handle);
      const patch = line([81, 82, 83, 84]);
      patch.data[11] = 128;
      // First two pixels are protected. The last pixel is a hole in the brush.
      expect(
        await handle.saveRejectedPatch({
          png: PNG.sync.write(patch),
          writeMask: Uint8Array.of(1, 1, 1, 0),
        }),
      ).toBe(true);
      await capture({
        png: PNG.sync.write(line([111, 112])),
        rect: { x: 4, y: 0, w: 2, h: 1 },
        attempt: "retry",
        initialResultId: handle.id,
      });
    },
  );
  const results = await listCodexErasureResults(paths, { chapterId });
  expect(
    retouchIpcContracts.listCodexErasureResults.result.parse(results),
  ).toEqual(results);
  expect(results).toHaveLength(2);
  const firstId = results.find((r) => r.hasPreviousEdits)?.id;
  const secondId = results.find((r) => !r.hasPreviousEdits)?.id;
  ok(firstId && secondId);
  const pick: GetCodexErasureResultRequest = {
    id: firstId,
    chapterId,
    pageId: page.id,
    variant: "returned",
  };
  expect(results.find((r) => r.id === firstId)).toMatchObject({
    attempt: "initial",
    rect: first.rect,
    hasMaskedRepair: true,
    hasUnrestoredPreview: true,
  });
  expect(results.find((r) => r.id === secondId)).toMatchObject({
    attempt: "retry",
    initialResultId: firstId,
  });
  expect(
    results.find((r) => r.id === secondId)?.hasMaskedRepair,
  ).toBeUndefined();
  expect(
    results.find((r) => r.id === secondId)?.hasUnrestoredPreview,
  ).toBeUndefined();
  await expect(
    getCodexErasureResult(paths, {
      ...pick,
      id: secondId,
      previewRedaction: "unrestored",
    }),
  ).rejects.toThrow(/복구 전/);
  await expect(
    getCodexErasureResult(paths, { ...pick, id: secondId, variant: "masked" }),
  ).rejects.toThrow(/마스크 합성본/);
  await expect(
    getCodexErasureResult(paths, {
      ...pick,
      id: secondId,
      variant: "masked-returned",
    }),
  ).rejects.toThrow(/마스크 합성본/);
  const a = await getCodexErasureResult(paths, pick);
  for (const variant of [
    "returned",
    "with-edits",
    "masked",
    "masked-returned",
  ] as const) {
    const restored = await getCodexErasureResult(paths, { ...pick, variant });
    const inspect = {
      ...pick,
      variant,
      previewRedaction: "unrestored" as const,
    };
    const preview = await getCodexErasureResult(paths, inspect);
    const pixels = PNG.sync.read(
      Buffer.from(preview.url.split(",")[1], "base64"),
    ).data;
    const restoredPixels = PNG.sync.read(
      Buffer.from(restored.url.split(",")[1], "base64"),
    ).data;
    expect(pixels.subarray(0, 8)).toEqual(generated.data.subarray(0, 8));
    expect(pixels.subarray(8)).toEqual(restoredPixels.subarray(8));
    expect(
      retouchIpcContracts.getCodexErasureResult.args.parse([inspect]),
    ).toEqual([inspect]);
    expect(
      retouchIpcContracts.applyCodexErasureResult.args.safeParse([
        { ...inspect, expectedRevision: preview.revision },
      ]).success,
    ).toBe(false);
  }
  expect(previewPixels(a.url)).toEqual([10, 20, 33, 44, 50, 60]);
  expect(
    previewPixels(
      (await getCodexErasureResult(paths, { ...pick, variant: "with-edits" }))
        .url,
    ),
  ).toEqual([10, 21, 33, 90, 50, 60]);
  const store = new InpaintingRevisionStore();
  const second = await applyCodexErasureResult(paths, store, {
    ...pick,
    id: secondId,
    expectedRevision: a.revision,
  });
  expect(second.historyTransaction?.targets).toEqual([
    { chapterId, pageId: page.id },
  ]);
  ok(second.chapter.pages[0].inpaintedImagePath);
  expect(
    reds(await readFile(second.chapter.pages[0].inpaintedImagePath)),
  ).toEqual([10, 21, 30, 90, 111, 112]);
  await expect(
    applyCodexErasureResult(paths, store, {
      ...pick,
      expectedRevision: a.revision,
    }),
  ).rejects.toThrow(/PAGE_SAVE_CONFLICT/);
  const sparse = await getCodexErasureResult(paths, {
    ...pick,
    variant: "masked",
  });
  expect(previewPixels(sparse.url)).toEqual([10, 21, 83, 90, 111, 112]);
  expect(
    PNG.sync.read(Buffer.from(sparse.url.split(",")[1], "base64")).data[11],
  ).toBe(255);
  const forced = await applyCodexErasureResult(paths, store, {
    ...pick,
    variant: "masked",
    expectedRevision: sparse.revision,
  });
  ok(forced.chapter.pages[0].inpaintedImagePath && forced.historyTransaction);
  expect(await readFile(forced.chapter.pages[0].inpaintedImagePath)).toEqual(
    Buffer.from(sparse.url.split(",")[1], "base64"),
  );
  await store.applyTransaction({
    transactionId: forced.historyTransaction.transactionId,
    direction: "undo",
  });
  expect((await openChapter(chapterId)).pages[0].inpaintedImagePath).toEqual(
    second.chapter.pages[0].inpaintedImagePath,
  );
  const rawRequest = { ...pick, variant: "masked-returned" as const };
  const raw = await getCodexErasureResult(paths, rawRequest);
  expect(previewPixels(raw.url)).toEqual([10, 21, 33, 90, 111, 112]);
  const selected = await applyCodexErasureResult(paths, store, {
    ...rawRequest,
    expectedRevision: raw.revision,
  });
  ok(
    selected.chapter.pages[0].inpaintedImagePath && selected.historyTransaction,
  );
  expect(await readFile(selected.chapter.pages[0].inpaintedImagePath)).toEqual(
    Buffer.from(raw.url.split(",")[1], "base64"),
  );
  await store.applyTransaction({
    transactionId: selected.historyTransaction.transactionId,
    direction: "undo",
  });
  const refreshed = await getCodexErasureResult(paths, pick);
  expect(previewPixels(refreshed.url)).toEqual([10, 20, 33, 44, 111, 112]);
  const applied = await applyCodexErasureResult(paths, store, {
    ...pick,
    expectedRevision: refreshed.revision,
  });
  ok(applied.chapter.pages[0].inpaintedImagePath);
  expect(await readFile(applied.chapter.pages[0].inpaintedImagePath)).toEqual(
    Buffer.from(refreshed.url.split(",")[1], "base64"),
  );
  ok(applied.historyTransaction);
  const transactionId = applied.historyTransaction.transactionId;
  await store.applyTransaction({ transactionId, direction: "undo" });
  expect((await openChapter(chapterId)).pages[0].inpaintedImagePath).toEqual(
    second.chapter.pages[0].inpaintedImagePath,
  );
  await store.applyTransaction({ transactionId, direction: "redo" });
  expect((await openChapter(chapterId)).pages[0].inpaintedImagePath).toEqual(
    applied.chapter.pages[0].inpaintedImagePath,
  );
  const chapterCache = join(
    root,
    "cache",
    "codex-erasure-results",
    createHash("sha256").update(chapterId).digest("hex"),
  );
  const broken = join(chapterCache, randomUUID());
  await mkdir(broken);
  expect(await listCodexErasureResults(paths, { chapterId })).toEqual(results);
  await writeFile(join(broken, "result.json"), "{corrupt");
  expect(await listCodexErasureResults(paths, { chapterId })).toEqual(results);
  await expect(
    getCodexErasureResult(paths, { ...pick, pageId: "other" }),
  ).rejects.toThrow();
  await writeFile(originalPath, PNG.sync.write(line([0, 1, 2, 3, 4, 5])));
  await expect(getCodexErasureResult(paths, pick)).rejects.toThrow(
    /원본 페이지/,
  );
});

it("validates unpadded crop size, integer geometry and exact RGBA edits", () => {
  const original = line([91, 92, 93, 94]),
    before = line([91, 92, 93, 94]);
  before.data[7] = 215;
  const page = { original, before, hidden: Uint8Array.from([0, 1, 0, 0]) };
  const crop = line([30, 255]),
    rect = { x: 1, y: 0, w: 2, h: 1 };
  const variants = composeCodexErasureVariants(page, crop, rect);
  expect([...variants.returned.data]).toEqual([
    92, 92, 92, 255, 255, 255, 255, 255,
  ]);
  ok(variants.withEdits);
  expect([...variants.withEdits.data]).toEqual([
    92, 92, 92, 215, 255, 255, 255, 255,
  ]);
  expect(() =>
    composeCodexErasureVariants(page, crop, { ...rect, x: 1.2 }),
  ).toThrow();
  expect(() =>
    composeCodexErasureVariants(page, crop, { ...rect, w: 4 }),
  ).toThrow();
});

it("writes only eligible pixels and keeps transparent current pixels byte-for-byte", async () => {
  const root = await mkdtemp(join(tmpdir(), "codex-mask-sidecar-"));
  roots.push(root);
  const original = line([10, 20, 30, 40, 50, 60, 70]);
  original.data[3] = 0;
  const before = line([11, 21, 31, 41, 51, 61, 71]);
  before.data[7] = 0;
  const hidden = Uint8Array.of(0, 0, 1, 0, 0, 0, 0);
  const source = { original, before, hidden },
    rect = { x: 0, y: 0, w: 7, h: 1 };
  const patch = line([100, 101, 102, 103, 104, 105, 106]);
  patch.data[15] = 0;
  patch.data[23] = 113;
  const png = PNG.sync.write(patch);
  expect(
    await saveCodexRejectedPatch(root, rect, source, {
      png,
      writeMask: new Uint8Array(7),
    }),
  ).toBe(false);
  await expect(readFile(join(root, maskedCodexFilename))).rejects.toMatchObject(
    { code: "ENOENT" },
  );
  expect(
    await saveCodexRejectedPatch(root, rect, source, {
      png,
      writeMask: Uint8Array.of(1, 1, 1, 1, 0, 1, 1),
    }),
  ).toBe(true);
  const sparse = PNG.sync.read(await readFile(join(root, maskedCodexFilename)));
  expect([...sparse.data.subarray(0, 20)]).toEqual([...Buffer.alloc(20)]);
  const current = line([110, 111, 112, 113, 114, 115, 116]);
  current.data[23] = 97;
  current.data[27] = 0;
  applyCodexErasureCrop(current, sparse, rect, sparse);
  expect(reds(PNG.sync.write(current))).toEqual([
    110, 111, 112, 113, 114, 105, 116,
  ]);
  expect(current.data[23]).toBe(97);
  expect(current.data[27]).toBe(0);
});

it("uses unregistered RGB at the same native position without changing alpha, holes, or crop surroundings", () => {
  const current = line([70, 71, 72, 73, 74, 75, 76]);
  current.data[15] = 111;
  current.data[19] = 0;
  const raw = line([100, 101, 102, 103, 104]),
    support = line([20, 21, 22, 23, 24]);
  raw.data[19] = 0;
  support.data[7] = 0;
  const rect = { x: 1, y: 0, w: 5, h: 1 };
  const corrected = PNG.sync.read(PNG.sync.write(current));
  applyCodexErasureCrop(corrected, support, rect, support);
  applyCodexErasureCrop(current, raw, rect, support);
  expect(reds(PNG.sync.write(current))).toEqual([70, 100, 72, 102, 74, 75, 76]);
  expect(reds(PNG.sync.write(corrected))).toEqual([70, 20, 72, 22, 74, 24, 76]);
  expect(current.data[15]).toBe(111);
  expect(current.data[19]).toBe(0);
  expect(() => applyCodexErasureCrop(current, raw, rect, line([1, 1]))).toThrow(
    /픽셀 좌표/,
  );
});
