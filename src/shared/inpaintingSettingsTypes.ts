export type FluxMode = "normal" | "light";

export type FluxBackend =
  | "cuda-native"
  | "cuda-sm75-experimental"
  | "rocm-native"
  | "vulkan-native"
  | "zluda-native"
  | "metal-native"
  | "cpu-native";

export const DEFAULT_INPAINTING_MODEL = "qwen-image-2.1" as const;

export type KoharuInpaintingModel = "lama-manga" | "aot-inpainting";

export const BALLONS_INPAINTING_MODELS = [
  "lama_large_512px",
  "lama_mpe",
  "patchmatch",
] as const;

export type BallonsInpaintingModel = (typeof BALLONS_INPAINTING_MODELS)[number];

export const QWEN_INPAINTING_MODEL = "qwen-image-edit-2511";
export const QWEN_ABLITERATED_INPAINTING_MODEL =
  "qwen-image-edit-2511-abliterated";
export function isQwenInpaintingModel(model: InpaintingModel): boolean {
  return (
    model === QWEN_INPAINTING_MODEL ||
    model === QWEN_ABLITERATED_INPAINTING_MODEL
  );
}

export const LOCAL_EXTRA_INPAINTING_MODELS = [
  "mi-gan",
  "zits",
  "flux3-image-klein",
] as const;

export type LocalExtraInpaintingModel =
  (typeof LOCAL_EXTRA_INPAINTING_MODELS)[number];

export function isLocalExtraInpaintingModel(
  model: InpaintingModel,
): model is LocalExtraInpaintingModel {
  return LOCAL_EXTRA_INPAINTING_MODELS.some((candidate) => candidate === model);
}

export const INPAINTING_MODELS = [
  "flux-klein",
  "lama-manga",
  "aot-inpainting",
  "qwen-image-2.1",
  QWEN_INPAINTING_MODEL,
  QWEN_ABLITERATED_INPAINTING_MODEL,
  ...LOCAL_EXTRA_INPAINTING_MODELS,
  ...BALLONS_INPAINTING_MODELS,
] as const;

export type InpaintingModel = (typeof INPAINTING_MODELS)[number];

export const INPAINTING_MASK_DETECTORS = [
  "carrot",
  "ballons-ctd",
  "hybrid",
] as const;

export type InpaintingMaskDetector = (typeof INPAINTING_MASK_DETECTORS)[number];

export function normalizeInpaintingMaskDetector(
  value: unknown,
): InpaintingMaskDetector {
  return INPAINTING_MASK_DETECTORS.find((mode) => value === mode) ?? "carrot";
}

export function resolveInpaintingMaskDetector(
  model: InpaintingModel,
  detector?: InpaintingMaskDetector,
): InpaintingMaskDetector {
  if (model === "qwen-image-2.1") return "carrot";
  return isQwenInpaintingModel(model) ? "hybrid" : (detector ?? "carrot");
}

export function usesRegionInpainting(
  model: InpaintingModel | "codex" | undefined,
): boolean {
  return model === "flux-klein" || model === "qwen-image-2.1";
}

export type KoharuInpaintingBackend =
  | "auto"
  | "cuda-native"
  | "rocm-native"
  | "zluda-native"
  | "metal-native"
  | "cpu";
