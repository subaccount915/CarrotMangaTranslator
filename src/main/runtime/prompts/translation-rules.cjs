// @ts-check
const {
  resolvePromptLanguageProfile,
} = require("../simple-page-language-profile.cjs");

/** Shared style defaults; response schemas remain owned by each request contract.
 * @param {{ sourceLanguage?: unknown; targetLanguage?: unknown }} [options]
 * @returns {string}
 */
function buildFaithfulTranslationRules(options = {}) {
  const profile = resolvePromptLanguageProfile(options);
  const rules = [
    `Translate into natural, idiomatic ${profile.targetName} rather than word-for-word calques, while preserving the source meaning, facts, relationships, speaker's voice, register, and emotional intensity.`,
    "Read neighboring dialogue as context for meaning, speaker and tone, but translate each fixed source block independently. Preserve supplied fixed block IDs and order; never merge, omit or move content between fixed blocks.",
    "Do not invent dialogue, sounds, embellishments or facts absent from the source. Avoid excessive localization of proper names; follow an explicit work glossary consistently.",
  ];
  if (profile.targetBaseCode === "ko") {
    rules.push(
      "For Japanese proper names in Korean translation, prefer established spellings familiar to readers of this genre or work over formal National Institute of Korean Language transcription conventions. If no established spelling is known, stay close to the actual Japanese pronunciation; do not invent a supposedly conventional spelling.",
      "For Chinese proper names that are not Japanese names, use Korean Hanja readings rather than Chinese pronunciation. Do not treat a Japanese name as Chinese merely because it uses kanji.",
    );
  }
  return rules.join("\n\n");
}

module.exports = { buildFaithfulTranslationRules };
