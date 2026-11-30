import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { prepareRegionContextOcrHints } from "../src/main/pipeline/regionOcrContext";
import type { TranslationOptions } from "../src/main/appSettings";
import type { MangaPage } from "../src/shared/libraryTypes";
import type { ChapterRunPaths } from "../src/main/library";

it("recognizes the selected crop directly for DLX rather than reusing a large page OCR block", async () => {
  const dir = await mkdtemp(join(tmpdir(), "selected-region-ocr-"));
  try {
    const crop = {
      id: "crop",
      imagePath: "/crop.png",
      width: 149,
      height: 88,
    } as MangaPage;
    const source = {
      id: "source",
      imagePath: "/source.png",
      width: 1125,
      height: 1600,
    } as MangaPage;
    const collect = vi.fn(async (options: TranslationOptions) => {
      if (!options.ocrBboxRegionsPath) throw new Error("missing manifest");
      const manifest = JSON.parse(
        await readFile(options.ocrBboxRegionsPath, "utf8"),
      );
      expect(manifest.dialogueRegions).toMatchObject([
        { id: 1, bbox: [0, 0, 149, 88], kind: "dialogue" },
      ]);
      expect(options.imagePath).toBe(crop.imagePath);
      return {
        hints: [
          {
            id: 1,
            x1: 0,
            y1: 0,
            x2: 149,
            y2: 88,
            ocrText: "19歳",
            geometryLocked: true,
          },
        ],
        diagnostics: [],
        noTextDetected: false,
        textEvidenceCount: 1,
      };
    });
    const runtime = {
      collectPreparedHayaiHints: collect,
      collectOcrHintsBatch: vi.fn(),
      annotateOcrGroupingEvidenceBatch: vi.fn(),
    };
    const result = await prepareRegionContextOcrHints({
      runtime,
      baseOptions: {
        modelProvider: "openai-api",
        apiProviderKind: "dlx",
        ocrPipeline: "hayai",
      } as TranslationOptions,
      emit: vi.fn(),
      jobId: "job",
      pages: [crop],
      regionContext: {
        sourcePage: source,
        sourcePageIndex: 0,
        cropRect: { x: 367, y: 115, w: 149, h: 88 },
      },
      runPaths: { runDir: dir } as ChapterRunPaths,
      signal: new AbortController().signal,
    });
    expect(collect).toHaveBeenCalledOnce();
    expect(runtime.collectOcrHintsBatch).not.toHaveBeenCalled();
    expect(result.get("crop")?.hints).toMatchObject([{ ocrText: "19歳" }]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
