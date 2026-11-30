import type {
  InpaintingRetouchRequest,
  InpaintingRetouchResult,
} from "../../shared/inpaintingTypes";
import type { MangaPage } from "../../shared/libraryTypes";
import { createPageRevision } from "../../shared/pageRevision";
import { updatePagesAfterInpainting } from "../library";
import type { InpaintingRevisionStore } from "./inpaintingRevisionStore";

export async function publishInpaintingRetouch(
  revisionStore: InpaintingRevisionStore,
  request: Pick<
    InpaintingRetouchRequest,
    | "chapterId"
    | "pageId"
    | "expectedRevision"
    | "retainedInpaintedArtifactPaths"
  >,
  page: MangaPage,
  nextPage: MangaPage,
): Promise<InpaintingRetouchResult> {
  const transactionId = revisionStore.beginTransaction();
  const changeAdded = revisionStore.addChange(transactionId, {
    chapterId: request.chapterId,
    pageId: request.pageId,
    beforeRevision: createPageRevision(page),
    afterRevision: createPageRevision(nextPage),
    beforePath: page.inpaintedImagePath,
    afterPath: nextPage.inpaintedImagePath,
    beforeMaskPath: page.inpaintMaskPath,
    afterMaskPath: nextPage.inpaintMaskPath,
    beforeMaskProvenance: page.maskProvenance,
    afterMaskProvenance: nextPage.maskProvenance,
    beforeTranslationCompletion: page.translationCompletion,
    afterTranslationCompletion: nextPage.translationCompletion,
  });
  if (!changeAdded) {
    revisionStore.discardIfEmpty(transactionId);
  }
  let saved: Awaited<ReturnType<typeof updatePagesAfterInpainting>>;
  try {
    saved = await updatePagesAfterInpainting(request.chapterId, [nextPage], {
      expectedTargets: [
        {
          chapterId: request.chapterId,
          pageId: request.pageId,
          revision: request.expectedRevision,
        },
      ],
      retainedInpaintedArtifactPaths: revisionStore.getRetainedArtifactPaths(
        request.chapterId,
        request.retainedInpaintedArtifactPaths,
      ),
    });
  } catch (error) {
    if (changeAdded) {
      await revisionStore.releaseTransactions([transactionId]);
    }
    throw error;
  }
  return {
    chapter: saved,
    pageId: request.pageId,
    historyTransaction: changeAdded
      ? revisionStore.getReference(transactionId)
      : undefined,
  };
}
