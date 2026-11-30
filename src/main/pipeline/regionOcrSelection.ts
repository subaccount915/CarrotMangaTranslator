import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { MangaPage } from "../../shared/libraryTypes";
import type { TranslationOptions } from "../appSettings";
import type { ChapterRunPaths } from "../library";
import type { TranslationRuntimePort } from "./translationRuntimePort";

/** Read exactly the user's selected crop, not a larger cached page block. */
export async function recognizeSelectedRegion({
  runtime,
  baseOptions,
  page,
  runPaths,
  signal,
}: {
  runtime: Pick<TranslationRuntimePort, "collectPreparedHayaiHints">;
  baseOptions: TranslationOptions;
  page: MangaPage;
  runPaths: ChapterRunPaths;
  signal: AbortSignal;
}) {
  if (!runtime.collectPreparedHayaiHints)
    throw new Error("선택 영역의 OCR 판독을 사용할 수 없습니다.");
  signal.throwIfAborted();
  const directory = join(runPaths.runDir, "selected-region-ocr");
  await mkdir(directory, { recursive: true });
  const path = join(directory, "regions.json");
  const manifest = {
    schemaVersion: "hayai-dialogue-effect-separated-v1",
    width: page.width,
    height: page.height,
    dialogueRegions: [
      {
        id: 1,
        regionId: "D001",
        kind: "dialogue",
        bbox: [0, 0, page.width, page.height],
        detectorConfidence: 1,
        sourceDetectionIds: [],
      },
    ],
    effectRegions: [],
    diagnostics: {
      dialogueFragmentMerges: 0,
      dialogueOverlapMerges: 0,
      dialogueOverlapCuts: 0,
      dialogueOwnershipSkips: 0,
      rejectedDialogueCount: 0,
      effectOverlapMerges: 0,
      effectOverlapCuts: 0,
      rejectedEffectCount: 0,
    },
  };
  await writeFile(path, JSON.stringify(manifest), { signal });
  signal.throwIfAborted();
  return runtime.collectPreparedHayaiHints({
    ...baseOptions,
    imagePath: page.imagePath,
    imageWidth: page.width,
    imageHeight: page.height,
    outputDir: directory,
    ocrBboxRegionsPath: path,
    abortSignal: signal,
  });
}
