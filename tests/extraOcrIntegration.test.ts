import { pageWorkflowNeedsExclusiveModel } from "../src/shared/pageWorkflowPolicy";
import { createPageWorkflowPlan } from "../src/shared/pageWorkflowTypes";
import {
  emitOcrPreparation,
  emitNoTextPage,
} from "../src/main/pipeline/progressEvents";
import { makePage } from "./helpers/workspacePointerFixtures";
import { describe, expect, it, vi } from "vitest";
import {
  EXTRA_OCR_PIPELINES,
  resolveOcrEngineDisplayName,
} from "../src/shared/ocrEngines";
import {
  buildOcrCacheConfiguration,
  matchesOcrCacheConfiguration,
} from "../src/main/pipeline/ocrHintsCacheConfiguration";
import { assertUniformOcrBatchProfile } from "../src/main/pipeline/ocrBatchProfile";
import type { TranslationOptions } from "../src/main/appSettings";

const profile = require("../src/main/runtime/ocr/engine-profile.cjs");
const fixed = require("../src/main/runtime/semantic-ocr/fixed-block-translation.cjs");
const prompts = require("../src/main/runtime/prompts/ocr-bbox-section.cjs");
const variants = [
  {
    role: "original",
    width: 1000,
    height: 1000,
    originalWidth: 1000,
    originalHeight: 1000,
  },
];

function options(
  pipeline: TranslationOptions["ocrPipeline"],
): TranslationOptions {
  return {
    imagePath: "/fixture/page.png",
    outputDir: "/fixture/output",
    ocrPipeline: pipeline,
    ocrBboxProvider: "extra-regions",
    ocrDevice: "cpu",
    sourceLanguage: "ja",
    targetLanguage: "ko",
    imageWidth: 1000,
    imageHeight: 1000,
    ocrBboxHints: [
      {
        id: 1,
        label: "text",
        x1: 10,
        y1: 20,
        x2: 60,
        y2: 90,
        score: 0.9,
        ocrText: "こんにちは",
        geometryLocked: true,
      },
      {
        id: 2,
        label: "text",
        x1: 65,
        y1: 20,
        x2: 115,
        y2: 90,
        score: 0.9,
        ocrText: "世界",
        geometryLocked: true,
      },
    ],
  } as TranslationOptions;
}

describe("additional OCR integration policy", () => {
  it.each(EXTRA_OCR_PIPELINES)(
    "keeps %s identity and immutable translation slots",
    (pipeline) => {
      expect(
        pageWorkflowNeedsExclusiveModel(
          { plan: createPageWorkflowPlan(["ocr"]) },
          { modelProvider: "openai-api", ocr: { pipeline } },
        ),
      ).toBe(true);
      expect(
        pageWorkflowNeedsExclusiveModel(
          { plan: createPageWorkflowPlan(["review"]) },
          { modelProvider: "openai-api", ocr: { pipeline } },
        ),
      ).toBe(false);
      const emit = vi.fn();
      const context = {
        jobId: "extra-test",
        emit,
        progressTotal: 1,
        pageTotal: 1,
        ocrPipeline: pipeline,
      };
      emitOcrPreparation(context, false);
      expect(emit.mock.calls[0][0].progressText).toContain(
        resolveOcrEngineDisplayName(pipeline),
      );
      emitNoTextPage(context, makePage(), 0);
      expect(emit.mock.calls[1][0].detail).toContain(
        resolveOcrEngineDisplayName(pipeline),
      );
      const config = options(pipeline);
      expect(profile.resolveOcrEngineId(config)).toBe(pipeline);
      expect(profile.resolveOcrEngineLabel(config)).toBe(
        resolveOcrEngineDisplayName(pipeline),
      );
      expect(profile.isRegionOcrPipeline(config)).toBe(true);
      for (const stale of [
        "paddleocr",
        "hayai-regions",
        "hunyuan-regions",
        "extra-regions",
      ]) {
        expect(profile.resolveOcrBboxProviderForRequest(config, stale)).toBe(
          "extra-regions",
        );
      }
      expect(() => profile.assertPaddleLegacyOcrPipeline(config)).toThrow();
      expect(fixed.shouldUseFixedBlockTranslation(config)).toBe(true);
      expect(fixed.isGroupOnlyReviewEligible(config)).toBe(false);
      const plan = fixed.buildFixedBlockPlan(config, variants);
      expect(plan.blocks).toHaveLength(2);
      expect(
        plan.blocks.map(
          (block: { candidateIds: number[] }) => block.candidateIds,
        ),
      ).toEqual([[1], [2]]);
      expect(plan.blocks[0].bbox).toEqual({ x1: 10, y1: 20, x2: 60, y2: 90 });
      const prompt = prompts
        .buildOcrBboxHintSection(config, variants)
        .join("\n");
      expect(prompt).toContain(
        `Locked ordinary-text regions (${resolveOcrEngineDisplayName(pipeline)})`,
      );
      expect(prompt).toContain("Never merge candidates");
      const cache = buildOcrCacheConfiguration(config);
      expect(matchesOcrCacheConfiguration(cache, config)).toBe(true);
      expect(matchesOcrCacheConfiguration(cache, options("hayai"))).toBe(false);
      const other = options(pipeline === "manga_ocr" ? "mit48px" : "manga_ocr");
      expect(matchesOcrCacheConfiguration(cache, other)).toBe(false);
      expect(() => assertUniformOcrBatchProfile([config, other])).toThrow(
        "different runtime profile",
      );
    },
  );
});
