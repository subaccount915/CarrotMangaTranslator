import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { TranslationOptions } from "../appSettings";
import type { OcrBboxResult } from "./types";
import {
  isExtraOcrPipeline,
  resolveOcrEngineDisplayName,
} from "../../shared/ocrEngines";
import { pixelsToBbox } from "../../shared/bboxNormalization";
import { prepareExtraOcrRuntime } from "../runtimeSupport/extraOcrRuntime";
import { JsonLinesWorkerClient } from "../runtimeSupport/jsonLinesWorkerClient";
import { logPipelineWarning } from "./pipelineLogger";

type Reply = { id: string; ok: boolean; error?: string };
const box = z.tuple([
  z.number().finite(),
  z.number().finite(),
  z.number().finite(),
  z.number().finite(),
]);
const payloadSchema = z.object({
  schemaVersion: z.literal("extra-ocr-regions-v1"),
  engine: z.string(),
  identity: z.record(z.string(), z.unknown()).optional(),
  width: z.number().positive(),
  height: z.number().positive(),
  items: z.array(
    z
      .object({
        id: z.number().int().positive(),
        ocrText: z.string(),
        x1: z.number(),
        y1: z.number(),
        x2: z.number(),
        y2: z.number(),
        geometryLocked: z.literal(true),
      })
      .passthrough(),
  ),
  effectRegions: z.array(
    z.object({
      regionId: z.string(),
      bbox: box,
      detectorConfidence: z.number(),
      sourceDetectionIds: z.array(z.string()),
      recognizedText: z.string(),
    }),
  ),
});

export async function startExtraOcrRecognitionSession(
  initial: TranslationOptions,
) {
  if (!isExtraOcrPipeline(initial.ocrPipeline))
    throw new Error("Additional OCR engine required.");
  const engine = initial.ocrPipeline;
  const layout = await prepareExtraOcrRuntime(initial);
  initial.abortSignal?.throwIfAborted();
  const label = resolveOcrEngineDisplayName(engine);
  const worker = new JsonLinesWorkerClient<
    { image: string; regions: string; output: string },
    Reply
  >({
    executable: layout.python,
    args: [
      "-u",
      layout.script,
      "--worker",
      "--engine",
      engine,
      "--device",
      initial.ocrDevice ?? "cpu",
      "--cache-dir",
      layout.cache,
      "--source-language",
      initial.sourceLanguage ?? "auto",
    ],
    env: layout.env,
    workerName: label,
    requestTimeoutMs: 30 * 60 * 1000,
    buildExitError: (code, stderr) =>
      new Error(`${label} 종료 (${code}): ${stderr}`),
    buildNotRunningError: (stderr) =>
      new Error(`${label} 실행 불가: ${stderr}`),
    sanitizeStderr: (text) => text,
    onStderr: (text) =>
      initial.onProgress?.({
        phase: "ocr_running",
        progressText: label,
        detail: text.slice(-1600),
        progressMode: "log-only",
      }),
    onTerminationError: (error) =>
      logPipelineWarning("OCR cleanup failed", { error }),
  });
  return {
    dispose: () => worker.dispose(),
    async collect(page: TranslationOptions): Promise<OcrBboxResult> {
      if (page.ocrPipeline !== engine)
        throw new Error("OCR session engine cannot change.");
      if (!page.ocrBboxRegionsPath)
        throw new Error("OCR 고정 영역 입력이 필요합니다.");
      const output = join(page.outputDir, `ocr-${engine}.json`);
      const { response } = worker.startRequest(
        { image: page.imagePath, regions: page.ocrBboxRegionsPath, output },
        page.abortSignal,
      );
      const reply = await response;
      if (!reply.ok) throw new Error(reply.error ?? `${label} 판독 실패`);
      page.abortSignal?.throwIfAborted();
      const payload = payloadSchema.parse(
        JSON.parse(await readFile(output, "utf8")),
      );
      if (payload.engine !== engine)
        throw new Error("OCR output engine mismatch.");
      return buildExtraResult(payload, engine, output);
    },
  };
}

function buildExtraResult(
  payload: z.infer<typeof payloadSchema>,
  engine: string,
  output: string,
): OcrBboxResult {
  return {
    hints: payload.items,
    effectReviewRegions: payload.effectRegions.map((region) => ({
      id: region.regionId,
      bbox: pixelsToBbox(
        {
          x: region.bbox[0],
          y: region.bbox[1],
          w: region.bbox[2] - region.bbox[0],
          h: region.bbox[3] - region.bbox[1],
        },
        payload.width,
        payload.height,
      ),
      detectorConfidence: region.detectorConfidence,
      sourceDetectionIds: region.sourceDetectionIds,
      recognizedText: region.recognizedText,
    })),
    diagnostics: [
      {
        provider: "extra-regions",
        engine,
        runtimeVersion: "extra-ocr-v1",
        identity: payload.identity,
        outputPath: output,
      },
    ],
    noTextDetected: payload.items.length === 0,
    textEvidenceCount: payload.items.filter((item) => item.ocrText).length,
  };
}

export async function collectExtraOcrHints(options: TranslationOptions) {
  const session = await startExtraOcrRecognitionSession(options);
  try {
    return await session.collect(options);
  } finally {
    await session.dispose();
  }
}
