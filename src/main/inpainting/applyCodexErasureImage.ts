import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { PNG } from "pngjs";
import type { ApplyCodexErasureResultRequest } from "../../shared/codexErasureResults";
import type { InpaintingRetouchResult } from "../../shared/inpaintingTypes";
import { createPageRevision } from "../../shared/pageRevision";
import type { AppPaths } from "../appPaths";
import { removeArtifactAfterFailure } from "../artifactCleanup";
import {
  readCodexErasureCandidate,
  readCodexErasureRaster,
} from "./codexErasureCache";
import { resolveInpaintedImagePath } from "./imageIO";
import { persistRetouchDifferenceMask } from "./inpaintMaskArtifact";
import type { InpaintingRevisionStore } from "./inpaintingRevisionStore";
import type { ImageDecodeFallback } from "./inpaintingTypes";
import { publishInpaintingRetouch } from "./publishInpaintingRetouch";

export async function applyCodexErasureResult(
  paths: Pick<AppPaths, "dataRoot">,
  store: InpaintingRevisionStore,
  request: ApplyCodexErasureResultRequest,
  decodeFallback?: ImageDecodeFallback,
): Promise<InpaintingRetouchResult> {
  const { page, png } = await readCodexErasureCandidate(
    paths,
    request,
    decodeFallback,
  );
  if (createPageRevision(page) !== request.expectedRevision)
    throw new Error(
      "[PAGE_SAVE_CONFLICT] 미리보기 이후 페이지가 변경되었습니다. 결과를 다시 확인해 주세요.",
    );
  const original = await readCodexErasureRaster(page.imagePath, decodeFallback);
  const result = PNG.sync.read(png);
  if (
    [original, result].some(
      (image) => image.width !== page.width || image.height !== page.height,
    )
  )
    throw new Error("Codex 반환 이미지와 현재 페이지 크기가 다릅니다.");
  const path = resolveInpaintedImagePath(page.imagePath, "codex-result");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, png, { flag: "wx" });
  const mask = await persistRetouchDifferenceMask({
    page,
    originalBitmap: original.data,
    outputBitmap: result.data,
    width: page.width,
    height: page.height,
  }).catch((error: unknown) => removeArtifactAfterFailure(path, error));
  return publishInpaintingRetouch(store, request, page, {
    ...page,
    inpaintedImagePath: path,
    inpaintMaskPath: mask.path,
    maskProvenance: mask.provenance,
    updatedAt: new Date().toISOString(),
  });
}
