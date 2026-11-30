import { randomUUID } from "node:crypto";
import type { compositeCodexRepair } from "./codexRepairComposite";
import type { PixelRect } from "./maskGeometry";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  CapturedCodexImage,
  CodexRepairRequest,
} from "./inpaintingEngine";
import { saveRejectedCodexPatch } from "./codexRepairPaste";
import type { ContextTile } from "./maskGeometry";
import { planCodexRegistrationRetry } from "./codexRepairTiles";
import { CodexRegistrationError } from "./codexRegistrationError";
import { createCodexBoundaryPreview } from "./codexBoundaryPreview";
export { CodexRegistrationError } from "./codexRegistrationError";

export async function retryCodexRegistration(
  directory: string,
  id: string,
  request: CodexRepairRequest,
  tile: ContextTile,
  generate: (
    tile: ContextTile,
    retryIndex: number | null,
    initialResultId?: string,
  ) => Promise<void>,
): Promise<void> {
  try {
    await generate(tile, null);
  } catch (error) {
    if (!(error instanceof CodexRegistrationError) || request.mode !== "paint")
      throw error;
    const retries = planCodexRegistrationRetry(
      tile,
      request.width,
      request.height,
      request.mask,
    );
    if (!retries.length) throw error;
    await writeFile(
      join(directory, `retry-tiles-${id}.json`),
      JSON.stringify({ tiles: retries }),
    );
    try {
      for (const [index, retry] of retries.entries()) {
        request.signal.throwIfAborted();
        await generate(retry, index, error.cachedResultId);
      }
    } catch (retryError) {
      if (retryError instanceof CodexRegistrationError && error.cachedResultId)
        retryError.setInitialResult(error.cachedResultId);
      throw retryError;
    }
  }
}

export async function recordCodexRepair(
  directory: string,
  index: string,
  geometry: {
    rect: PixelRect;
    erase: PixelRect;
    mode: CodexRepairRequest["mode"];
    generatedSize: { width: number; height: number };
    aspectMismatch: boolean;
    canvasFit: string;
  },
  repair: ReturnType<typeof compositeCodexRepair>,
  request: CodexRepairRequest,
  captured?: CapturedCodexImage,
) {
  await writeFile(
    join(directory, `splice-${index}-${randomUUID()}.json`),
    JSON.stringify({
      ...geometry,
      registration: repair.registration,
      thresholds: repair.difference.thresholds,
      tone: repair.tone,
      framing: repair.framing,
      cropBounds: repair.cropBounds,
      changedPixels: repair.difference.changedPixels,
    }),
  );
  if (!repair.registration.accepted) {
    const { generatedSize: generated, rect } = geometry;
    if (captured) await saveRejectedCodexPatch(captured, request, rect, repair);
    throw new CodexRegistrationError(
      `생성된 배경(${generated.width}×${generated.height})의 구도·경계가 작업 영역(${rect.w}×${rect.h})의 원본 경계와 맞지 않아 적용하지 않았습니다. 마스크를 작은 영역으로 나누어 다시 실행해 주세요.`,
      repair.mismatch
        ? createCodexBoundaryPreview(
            repair.mismatch,
            repair.registration,
            geometry.erase,
            rect,
            request,
          )
        : undefined,
      captured?.id,
    );
  }
}
