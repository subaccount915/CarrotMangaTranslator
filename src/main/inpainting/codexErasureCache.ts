import { createHash, randomUUID } from "node:crypto";
import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { PNG } from "pngjs";
import { z } from "zod";
import type { AppPaths } from "../appPaths";
import type { MangaPage } from "../../shared/libraryTypes";
import type {
  CodexErasureResultSummary,
  CodexErasureResultPreview,
  GetCodexErasureResultRequest,
  ListCodexErasureResultsRequest,
} from "../../shared/codexErasureResults";
import { isMaskedCodexErasureVariant } from "../../shared/codexErasureResults";
import { createPageRevision } from "../../shared/pageRevision";
import { logWarn } from "../logger";
import { openChapter } from "../library";
import { fingerprintImageFile } from "../imageFingerprint";
import {
  externalImageMask,
  readApprovedImageSourceSnapshot,
} from "../imageRedactionContext";
import { loadPageImageSnapshot } from "./imageIO";
import type { ImageDecodeFallback } from "./inpaintingTypes";
import type { CaptureCodexImage } from "./inpaintingEngine";
import type { PixelRect } from "./maskGeometry";
import {
  composeCodexErasureVariants,
  applyCodexErasureCrop,
} from "./codexErasureVariants";
import {
  hasCodexRejectedPatch,
  maskedCodexFilename,
  saveCodexRejectedPatch,
} from "./codexErasureMaskedPatch";
import { requiresNativeSampledDecode } from "./sampledRetouchDecode";
import {
  overlayCodexRedactionPreview,
  writeCodexRedactionPreview,
} from "./codexErasureRedactionPreview";

type Paths = Pick<AppPaths, "dataRoot">;
type CacheReceipt = CodexErasureResultSummary & {
  originalHash: string;
  rect: PixelRect;
};

async function writeCapturedCrops(
  directory: string,
  images: ReturnType<typeof composeCodexErasureVariants>,
) {
  await writeFile(
    join(directory, "returned.png"),
    PNG.sync.write(images.returned),
    { mode: 0o600 },
  );
  if (images.withEdits)
    await writeFile(
      join(directory, "with-edits.png"),
      PNG.sync.write(images.withEdits),
      { mode: 0o600 },
    );
  if (images.unrestored)
    await writeCodexRedactionPreview(directory, images.unrestored);
}

const resultId =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function chapterDirectory(paths: Paths, chapterId: string) {
  const key = createHash("sha256").update(chapterId).digest("hex");
  return join(paths.dataRoot, "cache", "codex-erasure-results", key);
}

// Preserve decoded RGBA in untagged PNGs, including RGB under transparent pixels.
export async function readCodexErasureRaster(
  path: string,
  decode?: ImageDecodeFallback,
  snapshot?: Buffer,
) {
  const bytes = snapshot ?? (await readFile(path));
  const png = requiresNativeSampledDecode(bytes)
    ? (await loadPageImageSnapshot(path, bytes, decode)).toPNG()
    : bytes;
  return PNG.sync.read(png);
}

async function capturePage(page: MangaPage, decode?: ImageDecodeFallback) {
  const bytes =
    (await readApprovedImageSourceSnapshot(page.imagePath)) ??
    (await readFile(page.imagePath));
  const original = await readCodexErasureRaster(page.imagePath, decode, bytes);
  const before = page.inpaintedImagePath
    ? await readCodexErasureRaster(page.inpaintedImagePath, decode)
    : original;
  if (
    original.width !== page.width ||
    original.height !== page.height ||
    before.width !== page.width ||
    before.height !== page.height
  )
    throw new Error("Codex 결과와 작업 전 페이지의 크기가 다릅니다.");
  return {
    original,
    before,
    hidden: externalImageMask(page.imagePath, page.width, page.height),
    originalHash: createHash("sha256").update(bytes).digest("hex"),
  };
}

/** Bind every returned crop, including rejected ones, to the job's immutable input page. */
export function captureCodexErasureResults(
  paths: Paths,
  chapterId: string,
  page: MangaPage,
  decode?: ImageDecodeFallback,
  onError?: (error: unknown) => void,
): CaptureCodexImage {
  let snapshot: Awaited<ReturnType<typeof capturePage>> | undefined;
  const capture: CaptureCodexImage = async ({ png, rect, ...generation }) => {
    const input = (snapshot ??= await capturePage(page, decode));
    const images = composeCodexErasureVariants(input, PNG.sync.read(png), rect);
    const id = randomUUID();
    const receipt: CacheReceipt = {
      ...generation,
      id,
      chapterId,
      pageId: page.id,
      pageName: page.name,
      createdAt: new Date().toISOString(),
      width: page.width,
      height: page.height,
      originalHash: input.originalHash,
      rect,
      hasPreviousEdits: !!images.withEdits,
      hasUnrestoredPreview: images.unrestored ? true : undefined,
    };
    const root = chapterDirectory(paths, chapterId);
    await mkdir(root, { recursive: true, mode: 0o700 });
    const staging = join(root, ".pending-" + id);
    await mkdir(staging, { mode: 0o700 });
    try {
      await writeCapturedCrops(staging, images);
      await writeFile(join(staging, "result.json"), JSON.stringify(receipt), {
        mode: 0o600,
      });
      await rename(staging, join(root, id));
      return {
        id,
        saveRejectedPatch: async (patch) => {
          try {
            return await saveCodexRejectedPatch(
              join(root, id),
              rect,
              input,
              patch,
            );
          } catch (error) {
            if (onError) onError(error);
            else
              logWarn("Could not save masked Codex erasure result", {
                id,
                error,
              });
            return false;
          }
        },
      };
    } catch (error) {
      await rm(staging, { recursive: true, force: true });
      throw error;
    }
  };
  if (!onError) return capture;
  return (image) =>
    capture(image).catch((error: unknown) => {
      onError(error);
      return undefined;
    });
}

const receiptSchema = z.object({
  id: z.uuid(),
  chapterId: z.string(),
  pageId: z.string(),
  pageName: z.string(),
  createdAt: z.iso.datetime(),
  originalHash: z.string().regex(/^[a-f0-9]{64}$/),
  width: z.int().positive(),
  height: z.int().positive(),
  hasPreviousEdits: z.boolean(),
  hasUnrestoredPreview: z.boolean().optional(),
  attempt: z.enum(["initial", "retry"]).optional(),
  initialResultId: z.uuid().optional(),
  rect: z.object({
    x: z.int().nonnegative(),
    y: z.int().nonnegative(),
    w: z.int().positive(),
    h: z.int().positive(),
  }),
});

async function readReceipt(
  root: string,
  id: string,
  chapterId: string,
): Promise<CacheReceipt> {
  if (!resultId.test(id)) throw new Error("잘못된 Codex 결과 ID입니다.");
  const value = receiptSchema.parse(
    JSON.parse(await readFile(join(root, id, "result.json"), "utf8")),
  );
  if (value.id !== id || value.chapterId !== chapterId)
    throw new Error("저장된 Codex 결과의 식별자가 다릅니다.");
  return value;
}

export async function listCodexErasureResults(
  paths: Paths,
  request: ListCodexErasureResultsRequest,
): Promise<CodexErasureResultSummary[]> {
  const root = chapterDirectory(paths, request.chapterId);
  const entries = await readdir(root, { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  const results: CodexErasureResultSummary[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !resultId.test(entry.name)) continue;
    let receipt: CacheReceipt;
    try {
      receipt = await readReceipt(root, entry.name, request.chapterId);
      if (request.pageId && receipt.pageId !== request.pageId) continue;
      if (await hasCodexRejectedPatch(join(root, receipt.id)))
        receipt.hasMaskedRepair = true;
    } catch (error) {
      logWarn("Could not read Codex erasure cache receipt", {
        id: entry.name,
        error,
      });
      continue;
    }
    const { originalHash: _hash, ...summary } = receipt;
    results.push(summary);
  }
  return results.sort(
    (a, b) =>
      b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
  );
}

async function readCachedCrop(
  directory: string,
  receipt: CacheReceipt,
  variant: GetCodexErasureResultRequest["variant"],
) {
  const readCrop = async (name: string) =>
    PNG.sync.read(await readFile(join(directory, name)));
  if (isMaskedCodexErasureVariant(variant)) {
    if (!(await hasCodexRejectedPatch(directory)))
      throw new Error(
        "이 Codex 결과에는 강제 적용할 마스크 합성본이 없습니다.",
      );
    const support = await readCrop(maskedCodexFilename);
    const crop =
      variant === "masked" ? support : await readCrop("returned.png");
    return { crop, support };
  }
  const filename =
    variant === "with-edits" && receipt.hasPreviousEdits
      ? "with-edits.png"
      : "returned.png";
  return { crop: await readCrop(filename), support: undefined };
}

export async function readCodexErasureCandidate(
  paths: Paths,
  request: GetCodexErasureResultRequest,
  decode?: ImageDecodeFallback,
  previewRedaction?: GetCodexErasureResultRequest["previewRedaction"],
) {
  const root = chapterDirectory(paths, request.chapterId);
  const receipt = await readReceipt(root, request.id, request.chapterId);
  const chapter = await openChapter(request.chapterId);
  const page = chapter.pages.find(
    (candidate) => candidate.id === request.pageId,
  );
  if (
    !page ||
    receipt.pageId !== page.id ||
    receipt.width !== page.width ||
    receipt.height !== page.height ||
    receipt.originalHash !== (await fingerprintImageFile(page.imagePath))
  )
    throw new Error("Codex 결과가 현재 원본 페이지와 일치하지 않습니다.");
  const { crop, support } = await readCachedCrop(
    join(root, receipt.id),
    receipt,
    request.variant,
  );
  const working = await readCodexErasureRaster(
    page.inpaintedImagePath ?? page.imagePath,
    decode,
  );
  if (working.width !== page.width || working.height !== page.height)
    throw new Error("현재 작업 이미지의 크기가 다릅니다.");
  applyCodexErasureCrop(working, crop, receipt.rect, support);
  if (previewRedaction === "unrestored") {
    if (!receipt.hasUnrestoredPreview)
      throw new Error(
        "이 결과에는 전송 가리기 복구 전 픽셀이 저장되어 있지 않습니다.",
      );
    await overlayCodexRedactionPreview(
      join(root, receipt.id),
      working,
      receipt.rect,
    );
  }
  return { page, png: PNG.sync.write(working) };
}

export async function getCodexErasureResult(
  paths: Paths,
  request: GetCodexErasureResultRequest,
  decode?: ImageDecodeFallback,
): Promise<CodexErasureResultPreview> {
  const { page, png } = await readCodexErasureCandidate(
    paths,
    request,
    decode,
    request.previewRedaction,
  );
  return {
    url: "data:image/png;base64," + png.toString("base64"),
    width: page.width,
    height: page.height,
    revision: createPageRevision(page),
  };
}
