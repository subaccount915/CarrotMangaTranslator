// @ts-check

const {
  buildFixedBlockPlan,
  buildFixedBlockOverlayPayload,
} = require("../semantic-ocr/fixed-block-translation.cjs");
const { readOcrCandidateText } = require("../prompts/ocr-text.cjs");
const { buildRequestSummary } = require("../simple-page-request-summary.cjs");

/**
 * DLX translates OCR text, not pictures. Geometry and slot ownership remain
 * with the existing fixed-block plan; the remote service only receives text.
 * @param {{baseUrl:string}} server
 * @param {Record<string, any>} options
 */
async function requestDlxTranslation(server, options) {
  const plan = prepareDlxPlan(options);
  const translated = await translateDlxTexts(
    server,
    plan.blocks.map((block) => block.jp),
    options,
  );
  const items = plan.blocks.map((block, index) => ({
    blockId: block.blockId,
    ko: translated[index].trim(),
  }));
  const requestBody = buildRequestSummary(server, options, [], "", "");
  Object.assign(requestBody, {
    endpoint: `${server.baseUrl.replace(/\/+$/, "")}/translate`,
    provider: "DLX",
    fixedBlockCount: plan.blocks.length,
    fixedBlockIds: plan.blocks.map((block) => block.blockId),
    fixedBlockCandidateIds: plan.blocks.map((block) => block.candidateIds),
  });
  const overlay = buildFixedBlockOverlayPayload(plan, { items });
  return {
    requestBody,
    rawResponse: { provider: "DLX", translatedCount: items.length },
    outputText: JSON.stringify(
      options.regionCropMode ? { item: overlay.items[0] } : overlay,
    ),
  };
}

/** @param {{baseUrl:string}} server @param {string[]} texts @param {Record<string, any>} options */
async function translateDlxTexts(server, texts, options) {
  const response = await fetch(
    `${server.baseUrl.replace(/\/+$/, "")}/translate`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: texts,
        source_lang: resolveDlxLanguage(options.sourceLanguage, true),
        target_lang: resolveDlxLanguage(options.targetLanguage, false),
      }),
      signal: options.abortSignal ?? undefined,
      redirect: "error",
    },
  );
  if (!response.ok)
    throw new Error(`DLX 번역 요청 실패 (HTTP ${response.status}).`);
  return validateDlxResponse(await response.json(), texts.length);
}

/** @param {Record<string, any>} options */
function prepareDlxPlan(options) {
  if (options.soundEffectTranslationMode) {
    throw new Error("DLX는 이미지 기반 효과음 판독을 지원하지 않습니다.");
  }
  const hints = Array.isArray(options.ocrBboxHints) ? options.ocrBboxHints : [];
  if (!hints.length || hints.some((hint) => !readOcrCandidateText(hint))) {
    throw new Error(
      "DLX 번역에는 각 영역의 OCR 원문이 필요합니다. OCR 설정을 확인해 주세요.",
    );
  }
  const plan = buildFixedBlockPlan(options);
  if (!plan.blocks.length || plan.blocks.some((block) => !block.jp.trim())) {
    throw new Error("DLX로 번역할 OCR 원문을 만들지 못했습니다.");
  }
  if (options.regionCropMode && plan.blocks.length !== 1) {
    throw new Error(
      "DLX 영역 번역은 OCR 원문이 하나의 영역으로 인식되어야 합니다.",
    );
  }
  return plan;
}

/** @param {any} result @param {number} count @returns {string[]} */
function validateDlxResponse(result, count) {
  const translated = result && typeof result === "object" ? result.data : null;
  if (
    result?.code !== 200 ||
    !Array.isArray(translated) ||
    translated.length !== count ||
    translated.some((text) => typeof text !== "string" || !text.trim())
  ) {
    throw new Error(
      "DLX 응답이 OCR 영역과 일치하지 않아 번역을 적용하지 않았습니다.",
    );
  }
  return translated;
}

/** @param {unknown} value @param {boolean} source */
function resolveDlxLanguage(value, source) {
  const input = String(value ?? "").trim();
  if (source && (!input || input.toLowerCase() === "auto")) return "AUTO";
  if (/^zh-(hans|cn|sg)$/i.test(input)) return "ZH";
  if (/^zh-(hant|tw|hk|mo)$/i.test(input)) return "ZH-HANT";
  if (/^[a-z]{2,3}(?:-[a-z]{2})?$/i.test(input)) return input.toUpperCase();
  throw new Error("DLX 번역에 사용할 언어 설정을 확인해 주세요.");
}

module.exports = {
  requestDlxTranslation,
  resolveDlxLanguage,
  translateDlxTexts,
};
