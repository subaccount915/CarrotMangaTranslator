import { describe, expect, it } from "vitest";
import type { TranslationOptions } from "../src/main/appSettings";
import { EXTRA_OCR_PIPELINES } from "../src/shared/ocrEngines";
import {
  buildOcrCacheConfiguration,
  matchesOcrCacheConfiguration,
} from "../src/main/pipeline/ocrHintsCacheConfiguration";

describe("region geometry cache compatibility", () => {
  it.each(["hayai", "hunyuan", "chatgpt", ...EXTRA_OCR_PIPELINES] as const)(
    "invalidates old %s OCR regions while accepting current geometry",
    (ocrPipeline) => {
      const options = { ocrPipeline } as TranslationOptions;
      const current = buildOcrCacheConfiguration(options);
      expect(matchesOcrCacheConfiguration(current, options)).toBe(true);
      const { regionGeometryVersion: _version, ...old } = current;
      expect(matchesOcrCacheConfiguration(old, options)).toBe(false);
      expect(
        matchesOcrCacheConfiguration(
          {
            ...current,
            regionGeometryVersion: "obsolete",
          },
          options,
        ),
      ).toBe(false);
    },
  );
  it("invalidates ChatGPT results after model or reasoning changes", () => {
    const options = {
      ocrPipeline: "chatgpt",
      codexModel: "configured-model",
      codexReasoningEffort: "low",
    } as TranslationOptions;
    const cached = buildOcrCacheConfiguration(options);
    expect(matchesOcrCacheConfiguration(cached, options)).toBe(true);
    expect(
      matchesOcrCacheConfiguration(cached, {
        ...options,
        codexModel: "another-model",
      }),
    ).toBe(false);
    expect(
      matchesOcrCacheConfiguration(cached, {
        ...options,
        codexReasoningEffort: "high",
      }),
    ).toBe(false);
    expect(
      matchesOcrCacheConfiguration(
        {
          ...cached,
          regionGeometryVersion: "title-regrouping-v1",
        },
        options,
      ),
    ).toBe(false);
  });
  it("preserves the unrelated legacy Paddle cache contract", () => {
    const options = { ocrPipeline: "paddle-legacy" } as TranslationOptions;
    const configuration = buildOcrCacheConfiguration(options);
    expect(configuration).not.toHaveProperty("regionGeometryVersion");
    expect(matchesOcrCacheConfiguration(configuration, options)).toBe(true);
  });
});
