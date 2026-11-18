import type { TranslationOptions } from "../appSettings";
import { isExtraOcrPipeline } from "../../shared/ocrEngines";
import { startExtraOcrRecognitionSession } from "./extraOcrRecognitionSession";
import { startHunyuanRecognitionSession } from "./hunyuanRecognitionSession";
import { startChatGptOcrRecognitionSession } from "./chatGptOcrRecognitionSession";

export function usesDirectRegionOcrSession(options: TranslationOptions) {
  return (
    options.ocrPipeline === "chatgpt" ||
    options.ocrPipeline === "hunyuan" ||
    isExtraOcrPipeline(options.ocrPipeline)
  );
}
export async function startDirectRegionOcrSession(options: TranslationOptions) {
  if (options.ocrPipeline === "chatgpt")
    return startChatGptOcrRecognitionSession(options);
  if (options.ocrPipeline === "hunyuan")
    return startHunyuanRecognitionSession(options);
  return startExtraOcrRecognitionSession(options);
}
export async function collectDirectRegionOcrHints(options: TranslationOptions) {
  const session = await startDirectRegionOcrSession(options);
  try {
    return await session.collect(options);
  } finally {
    await session.dispose();
  }
}
