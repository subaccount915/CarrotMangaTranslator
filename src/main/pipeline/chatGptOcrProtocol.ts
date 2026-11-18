import { z } from "zod";
import type {
  CodexAppServerTurnInput,
  CodexAppServerTurnResult,
} from "../codexAppServerProtocol";
import { pixelsToBbox } from "../../shared/bboxNormalization";
import type { readHunyuanRegions } from "./hunyuanRegions";
import type { OcrBboxResult } from "./types";

type Source = Awaited<ReturnType<typeof readHunyuanRegions>>;
const responseSchema = z
  .object({
    items: z.array(z.object({ id: z.string(), text: z.string() }).strict()),
  })
  .strict();
export const CHATGPT_OCR_OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: { id: { type: "string" }, text: { type: "string" } },
        required: ["id", "text"],
      },
    },
  },
  required: ["items"],
};
export function prepareChatGptOcrPage(source: Source) {
  for (const group of [
    source.manifest.dialogueRegions,
    source.manifest.effectRegions,
  ])
    if (new Set(group.map((region) => region.id)).size !== group.length)
      throw new Error("ChatGPT OCR requires unique region IDs.");
  const regions = [
    ...source.manifest.dialogueRegions,
    ...source.manifest.effectRegions,
  ];
  const input: CodexAppServerTurnInput[] = [];
  const slots = regions.map((region, index) =>
    (region.recognitionBboxes ?? [region.bbox]).map((box, part) => {
      if (
        box[0] < region.bbox[0] ||
        box[1] < region.bbox[1] ||
        box[2] > region.bbox[2] ||
        box[3] > region.bbox[3]
      )
        throw new Error("ChatGPT OCR child crop is outside its parent region.");
      const id = `${index}:${part}`;
      input.push(
        { type: "text", text: `Image ID: ${id}` },
        { type: "image", url: source.crop(box), detail: "original" },
      );
      return id;
    }),
  );
  return { input, slots };
}
export function parseChatGptOcrItems(raw: string, expectedIds: string[]) {
  const parsed = responseSchema.parse(JSON.parse(raw));
  if (
    parsed.items.length !== expectedIds.length ||
    parsed.items.some((item, index) => item.id !== expectedIds[index])
  )
    throw new Error(
      "ChatGPT OCR returned missing, duplicate, reordered or unexpected region IDs.",
    );
  return parsed.items;
}
export function buildChatGptOcrResult(
  source: Source,
  slots: string[][],
  result: CodexAppServerTurnResult | null,
  model: string,
  effort: string,
): OcrBboxResult {
  const items = result ? parseChatGptOcrItems(result.text, slots.flat()) : [];
  const texts = new Map(items.map((item) => [item.id, item.text]));
  const regionTexts = slots.map((ids) =>
    ids.map((id) => texts.get(id) ?? "").join("\n"),
  );
  const { manifest } = source;
  return {
    hints: manifest.dialogueRegions.map((region, index) => ({
      id: region.id,
      label: "text",
      score: region.detectorConfidence,
      x1: region.bbox[0],
      y1: region.bbox[1],
      x2: region.bbox[2],
      y2: region.bbox[3],
      ocrText: regionTexts[index],
      geometryLocked: true,
    })),
    effectReviewRegions: manifest.effectRegions.map((region, index) => ({
      id: region.regionId,
      bbox: pixelsToBbox(
        {
          x: region.bbox[0],
          y: region.bbox[1],
          w: region.bbox[2] - region.bbox[0],
          h: region.bbox[3] - region.bbox[1],
        },
        manifest.width,
        manifest.height,
      ),
      detectorConfidence: region.detectorConfidence,
      sourceDetectionIds: region.sourceDetectionIds,
      recognizedText: regionTexts[manifest.dialogueRegions.length + index],
    })),
    diagnostics: [
      {
        provider: "extra-regions",
        engine: "chatgpt",
        model,
        effort,
        routedModel: result?.routedModel,
        tokenUsage: result?.tokenUsage,
      },
    ],
    noTextDetected: manifest.dialogueRegions.length === 0,
    textEvidenceCount: regionTexts
      .slice(0, manifest.dialogueRegions.length)
      .filter(Boolean).length,
  };
}
