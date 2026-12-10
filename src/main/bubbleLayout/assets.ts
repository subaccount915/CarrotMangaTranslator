import { join } from "node:path";
import { stat } from "node:fs/promises";
import { isUsableRemoteFile } from "../runtimeSupport/fileProbe";
import {
  ensureRemoteFile,
  hfResolveUrl,
  type RuntimeAssetProgress,
} from "../runtimeSupport/modelDownloads";
import {
  KOHARU_LAYOUT_ONNX_BYTES,
  KOHARU_LAYOUT_ONNX_FILE,
  KOHARU_LAYOUT_ONNX_REPO,
  KOHARU_LAYOUT_ONNX_REVISION,
  KOHARU_LAYOUT_ONNX_SHA256,
  KOHARU_LAYOUT_FAST_MODEL_BYTES,
  KOHARU_LAYOUT_FAST_MODEL_SHA256,
} from "./constants";

export const KOHARU_LAYOUT_ONNX_URL = hfResolveUrl(
  KOHARU_LAYOUT_ONNX_REPO,
  KOHARU_LAYOUT_ONNX_FILE,
  KOHARU_LAYOUT_ONNX_REVISION,
);

export type KoharuLayoutAssets = {
  modelPath: string;
};

export async function ensureKoharuLayoutAssets(options: {
  dataRoot: string;
  resolution?: 1152 | 1920;
  signal?: AbortSignal;
  onProgress?: (progress: RuntimeAssetProgress) => void;
}): Promise<KoharuLayoutAssets> {
  throwIfAborted(options.signal);
  if (options.resolution === 1152) {
    const modelPath = join(
      options.dataRoot,
      "models",
      "bubble-layout",
      "koharu-layout-highres-1152",
      KOHARU_LAYOUT_ONNX_FILE,
    );
    const info = await stat(modelPath).catch(() => null);
    const valid =
      info?.size === KOHARU_LAYOUT_FAST_MODEL_BYTES &&
      (await isUsableRemoteFile(modelPath, "local:koharu-highres-1152-v1", {
        expectedSha256: KOHARU_LAYOUT_FAST_MODEL_SHA256,
        minimumBytes: KOHARU_LAYOUT_FAST_MODEL_BYTES,
      }));
    throwIfAborted(options.signal);
    if (!valid)
      throw new Error(`1152 검출 모델이 없거나 손상되었습니다: ${modelPath}`);
    return { modelPath };
  }
  const modelPath = await ensureRemoteFile({
    modelDir: join(
      options.dataRoot,
      "models",
      "bubble-layout",
      "koharu-layout-rfdetr-highres-1920",
    ),
    url: KOHARU_LAYOUT_ONNX_URL,
    fileName: KOHARU_LAYOUT_ONNX_FILE,
    label: "KoharuLayout RF-DETR segmentation",
    expectedSha256: KOHARU_LAYOUT_ONNX_SHA256,
    minimumBytes: KOHARU_LAYOUT_ONNX_BYTES,
    expectedTotalBytes: KOHARU_LAYOUT_ONNX_BYTES,
    maximumBytes: KOHARU_LAYOUT_ONNX_BYTES,
    progressPhase: "bubble_layout_preparing",
    signal: options.signal,
    onProgress: options.onProgress,
  });
  throwIfAborted(options.signal);
  return { modelPath };
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
}
