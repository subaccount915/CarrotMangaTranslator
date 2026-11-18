import { describe, expect, it } from "vitest";

const { buildSystemPrompt } =
  require("../src/main/runtime/prompts/system-prompt.cjs") as {
    buildSystemPrompt: (options: Record<string, unknown>) => string;
  };
const { buildFixedBlockTranslationSystemPrompt } =
  require("../src/main/runtime/semantic-ocr/fixed-block-translation.cjs") as {
    buildFixedBlockTranslationSystemPrompt: (
      options: Record<string, unknown>,
    ) => string;
  };
const { buildSoundEffectTranslationSystemPrompt } =
  require("../src/main/runtime/semantic-ocr/sound-effect-translation.cjs") as {
    buildSoundEffectTranslationSystemPrompt: (
      options: Record<string, unknown>,
    ) => string;
  };
const { buildFaithfulTranslationRules } =
  require("../src/main/runtime/prompts/translation-rules.cjs") as {
    buildFaithfulTranslationRules: (options: Record<string, unknown>) => string;
  };

const pair = { sourceLanguage: "ja", targetLanguage: "ko" };

describe("faithful translation defaults across production contracts", () => {
  it.each([
    ["general", buildSystemPrompt, {}],
    ["crop", buildSystemPrompt, { regionCropMode: true }],
    ["fixed", buildFixedBlockTranslationSystemPrompt, {}],
    [
      "keep source",
      buildFixedBlockTranslationSystemPrompt,
      { keepBlocksMode: true },
    ],
    ["sound effect", buildSoundEffectTranslationSystemPrompt, {}],
  ] as const)(
    "preserves schema and applies faithful rules in %s",
    (_, build, mode) => {
      const prompt = build({ ...pair, ...mode });
      expect(prompt).toContain("natural, idiomatic Korean");
      expect(prompt).toContain("Preserve supplied fixed block IDs and order");
      expect(prompt).toContain("Do not invent dialogue, sounds");
      expect(prompt).toContain("established spellings familiar to readers");
      expect(prompt).toContain("Korean Hanja readings");
      expect(prompt).not.toContain("<main");
      expect(prompt).not.toContain("</main>");
    },
  );

  it("keeps JSON envelope and fixed identity contract alongside defaults", () => {
    const prompt = buildFixedBlockTranslationSystemPrompt(pair);
    expect(prompt).toContain('shaped {"items":[...]}');
    expect(prompt).toContain("geometry, and grouping are immutable");
    expect(buildSystemPrompt({ ...pair, regionCropMode: true })).toContain(
      "single JSON object",
    );
  });

  it("does not localize Japanese name rules into unrelated languages", () => {
    for (const build of [
      buildSystemPrompt,
      buildFixedBlockTranslationSystemPrompt,
    ]) {
      const english = build({ sourceLanguage: "zh", targetLanguage: "en" });
      expect(english).toContain("natural, idiomatic English");
      expect(english).not.toContain("Hanja");
      expect(english).not.toContain("Japanese proper names");
      const chineseToKorean = build({
        sourceLanguage: "zh",
        targetLanguage: "ko",
      });
      expect(chineseToKorean).toContain(
        "For Japanese proper names in Korean translation",
      );
      expect(chineseToKorean).toContain(
        "Chinese proper names that are not Japanese names",
      );
    }
  });

  it("uses faithful shared rules for automatic source detection too", () => {
    const prompt = buildFaithfulTranslationRules({ targetLanguage: "ko" });
    expect(prompt).toContain("actual Japanese pronunciation");
    expect(prompt).toContain("Do not treat a Japanese name as Chinese");
    expect(prompt).toContain("follow an explicit work glossary consistently");
  });
});
