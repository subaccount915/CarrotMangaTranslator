import type { ExtraOcrPipeline, OcrPipeline } from "./settingsTypes";

export const EXTRA_OCR_PIPELINES = [
  "manga_ocr_nar_small",
  "baberu_ocr",
  "manga_ocr",
  "mit48px",
  "mit48px_ctc",
  "hayai_ocr_v2",
  "paddleocr_vl_manga",
  "ppv6_onnx",
  "google_screen_ai_ocr",
  "macos_ocr",
] as const satisfies readonly ExtraOcrPipeline[];
export const OCR_PIPELINES = [
  "hayai",
  "hunyuan",
  "chatgpt",
  "paddle-legacy",
  ...EXTRA_OCR_PIPELINES,
] as const;

function extraOcrProfile(displayName: string) {
  return {
    displayName,
    bboxProvider: "extra-regions",
    rendererKeyPrefix: "ocr",
  } as const;
}

const OCR_ENGINE_PROFILES = {
  chatgpt: extraOcrProfile("ChatGPT OCR"),
  manga_ocr_nar_small: extraOcrProfile("Manga OCR NAR-Small"),
  baberu_ocr: extraOcrProfile("Baberu OCR 1.2"),
  manga_ocr: extraOcrProfile("Manga OCR"),
  mit48px: extraOcrProfile("MIT 48px"),
  mit48px_ctc: extraOcrProfile("MIT 48px CTC"),
  hayai_ocr_v2: extraOcrProfile("Hayai OCR v2 (beam 4)"),
  paddleocr_vl_manga: extraOcrProfile("PaddleOCR-VL Manga"),
  ppv6_onnx: extraOcrProfile("PP-OCRv6 ONNX"),
  google_screen_ai_ocr: extraOcrProfile("Google Screen AI OCR"),
  macos_ocr: extraOcrProfile("macOS OCR"),
  hunyuan: {
    displayName: "HunyuanOCR 1.5",
    bboxProvider: "hunyuan-regions",
    rendererKeyPrefix: "hunyuanOcr",
  },
  hayai: {
    displayName: "HayaiOCR",
    bboxProvider: "hayai-regions",
    rendererKeyPrefix: "hayaiOcr",
  },
  "paddle-legacy": {
    displayName: "PaddleOCR(레거시)",
    bboxProvider: "paddleocr",
    rendererKeyPrefix: "ocr",
  },
} as const satisfies Record<
  OcrPipeline,
  {
    displayName: string;
    bboxProvider:
      "hayai-regions" | "paddleocr" | "hunyuan-regions" | "extra-regions";
    rendererKeyPrefix: string;
  }
>;

export function isHayaiOcrPipeline(
  pipeline: OcrPipeline | null | undefined,
): pipeline is "hayai" {
  return pipeline === "hayai";
}

export function isExtraOcrPipeline(
  pipeline: unknown,
): pipeline is ExtraOcrPipeline {
  return EXTRA_OCR_PIPELINES.some((candidate) => candidate === pipeline);
}

export function isRegionOcrPipeline(
  pipeline: OcrPipeline | null | undefined,
): pipeline is "hayai" | "hunyuan" | "chatgpt" | ExtraOcrPipeline {
  return (
    pipeline === "hayai" ||
    pipeline === "hunyuan" ||
    pipeline === "chatgpt" ||
    isExtraOcrPipeline(pipeline)
  );
}

export function resolveOcrPipeline(
  pipeline: OcrPipeline | null | undefined,
): OcrPipeline {
  return pipeline ?? "paddle-legacy";
}

export function resolveOcrEngineDisplayName(
  pipeline: OcrPipeline | null | undefined,
): string {
  return OCR_ENGINE_PROFILES[resolveOcrPipeline(pipeline)].displayName;
}

export function resolveOcrBboxProvider(
  pipeline: OcrPipeline | null | undefined,
): "hayai-regions" | "paddleocr" | "hunyuan-regions" | "extra-regions" {
  return OCR_ENGINE_PROFILES[resolveOcrPipeline(pipeline)].bboxProvider;
}

export function resolveOcrRendererKeyPrefix(
  pipeline: OcrPipeline | null | undefined,
): "hayaiOcr" | "ocr" | "hunyuanOcr" {
  return OCR_ENGINE_PROFILES[resolveOcrPipeline(pipeline)].rendererKeyPrefix;
}
