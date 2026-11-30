// @ts-check
/** @typedef {{ ocrPipeline?: unknown }} OcrEngineOptions */

const EXTRA_OCR_ENGINES = Object.freeze({
  manga_ocr_nar_small: "Manga OCR NAR-Small",
  baberu_ocr: "Baberu OCR 1.2",
  manga_ocr: "Manga OCR",
  mit48px: "MIT 48px",
  mit48px_ctc: "MIT 48px CTC",
  hayai_ocr_v2: "Hayai OCR v2 (beam 4)",
  paddleocr_vl_manga: "PaddleOCR-VL Manga",
  ppv6_onnx: "PP-OCRv6 ONNX",
  google_screen_ai_ocr: "Google Screen AI OCR",
  macos_ocr: "macOS OCR",
});
const HAYAI_OCR_PIPELINE = "hayai";
const PADDLE_LEGACY_OCR_PIPELINE = "paddle-legacy";
const MANAGED_OCR_BBOX_PROVIDERS = new Set([
  "hayai-regions",
  "paddleocr",
  "hunyuan-regions",
  "extra-regions",
]);

/** @type {Readonly<Record<string, {id: string; displayName: string; provider: string}>>} */
const OCR_ENGINE_PROFILES = Object.freeze({
  chatgpt: Object.freeze({
    id: "chatgpt",
    displayName: "ChatGPT OCR",
    provider: "extra-regions",
  }),
  ...Object.fromEntries(
    Object.entries(EXTRA_OCR_ENGINES).map(([id, displayName]) => [
      id,
      { id, displayName, provider: "extra-regions" },
    ]),
  ),
  hunyuan: Object.freeze({
    id: "hunyuan",
    displayName: "HunyuanOCR 1.5",
    provider: "hunyuan-regions",
  }),
  [HAYAI_OCR_PIPELINE]: Object.freeze({
    id: HAYAI_OCR_PIPELINE,
    displayName: "HayaiOCR",
    provider: "hayai-regions",
  }),
  [PADDLE_LEGACY_OCR_PIPELINE]: Object.freeze({
    id: PADDLE_LEGACY_OCR_PIPELINE,
    displayName: "PaddleOCR(레거시)",
    provider: "paddleocr",
  }),
});

/** @param {OcrEngineOptions} [options] @returns {string | null} */
function readConfiguredOcrEngineId(options = {}) {
  const value = String(options.ocrPipeline ?? "").trim();
  return value === HAYAI_OCR_PIPELINE ||
    value === PADDLE_LEGACY_OCR_PIPELINE ||
    value === "hunyuan" ||
    value === "chatgpt" ||
    Object.hasOwn(EXTRA_OCR_ENGINES, value)
    ? value
    : null;
}

/** @param {OcrEngineOptions} [options] @returns {string} */
function resolveOcrEngineId(options = {}) {
  return readConfiguredOcrEngineId(options) ?? PADDLE_LEGACY_OCR_PIPELINE;
}

/** @param {OcrEngineOptions} [options] */
function resolveOcrEngineProfile(options = {}) {
  return OCR_ENGINE_PROFILES[resolveOcrEngineId(options)];
}

/** @param {OcrEngineOptions} [options] @returns {boolean} */
function isHayaiOcrPipeline(options = {}) {
  return resolveOcrEngineId(options) === HAYAI_OCR_PIPELINE;
}

/** @param {OcrEngineOptions} [options] @param {string} [operation] @returns {void} */
function assertPaddleLegacyOcrPipeline(
  options = {},
  operation = "Paddle OCR operation",
) {
  if (resolveOcrEngineId(options) !== PADDLE_LEGACY_OCR_PIPELINE) {
    throw new TypeError(
      `${operation} is unavailable for the ${resolveOcrEngineLabel(options)} pipeline.`,
    );
  }
}

/** @param {OcrEngineOptions} [options] @returns {string} */
function resolveOcrEngineLabel(options = {}) {
  return resolveOcrEngineProfile(options).displayName;
}

/** @param {OcrEngineOptions} [options] @returns {string} */
function resolveOcrBboxProviderForEngine(options = {}) {
  return resolveOcrEngineProfile(options).provider;
}

/**
 * The selected pipeline owns its managed provider. Delivery-only providers
 * such as a JSON file or an external command remain valid, while a stale
 * Paddle/Hayai provider value cannot cross the engine boundary.
 *
 * @param {OcrEngineOptions} [options]
 * @param {unknown} [requestedProvider]
 * @returns {string}
 */
function resolveOcrBboxProviderForRequest(options = {}, requestedProvider) {
  const requested = normalizeOcrBboxProvider(requestedProvider);
  const hasManagedPipeline = readConfiguredOcrEngineId(options) !== null;
  if (requested && !MANAGED_OCR_BBOX_PROVIDERS.has(requested)) {
    return requested;
  }
  if (hasManagedPipeline) {
    return resolveOcrBboxProviderForEngine(options);
  }
  return requested || resolveOcrBboxProviderForEngine(options);
}

/** @param {unknown} provider @returns {string} */
function normalizeOcrBboxProvider(provider) {
  const normalized = String(provider ?? "").trim();
  return normalized === "paddleocr-vl" ? "paddleocr" : normalized;
}

/** @param {unknown} provider @returns {boolean} */
function isManagedOcrBboxProvider(provider) {
  return MANAGED_OCR_BBOX_PROVIDERS.has(normalizeOcrBboxProvider(provider));
}

/** @param {OcrEngineOptions} [options] */
function isRegionOcrPipeline(options = {}) {
  return (
    isHayaiOcrPipeline(options) ||
    resolveOcrEngineId(options) === "hunyuan" ||
    resolveOcrEngineId(options) === "chatgpt" ||
    Object.hasOwn(EXTRA_OCR_ENGINES, resolveOcrEngineId(options))
  );
}

/** @param {OcrEngineOptions} options */
function assertPythonOcrPipeline(options) {
  if (options.ocrPipeline === "chatgpt")
    throw new TypeError(
      "ChatGPT OCR uses the authenticated fixed-region runtime.",
    );
  if (options.ocrPipeline === "hunyuan")
    throw new TypeError(
      "HunyuanOCR uses the native fixed-region runtime, not a Python OCR runtime.",
    );
  if (Object.hasOwn(EXTRA_OCR_ENGINES, String(options.ocrPipeline)))
    throw new TypeError(
      "Additional OCR engines use the isolated fixed-region runtime.",
    );
}

module.exports = {
  assertPythonOcrPipeline,
  isRegionOcrPipeline,
  HAYAI_OCR_PIPELINE,
  PADDLE_LEGACY_OCR_PIPELINE,
  assertPaddleLegacyOcrPipeline,
  isHayaiOcrPipeline,
  isManagedOcrBboxProvider,
  readConfiguredOcrEngineId,
  resolveOcrBboxProviderForEngine,
  resolveOcrBboxProviderForRequest,
  resolveOcrEngineId,
  resolveOcrEngineLabel,
};
