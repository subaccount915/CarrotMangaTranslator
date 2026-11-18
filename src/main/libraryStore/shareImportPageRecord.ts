import { resolvePageBlockOrder } from "../../shared/blockReadingOrder";
import type { LibraryPageRecord } from "../../shared/libraryTypes";
import type { TranslationBlock } from "../../shared/textTypes";
import {
  assertUniqueTranslationBlockIds,
  remapTranslationCompletionReferences,
} from "../translationCompletionReferences";
import { tMain } from "./localization";
import { stripInternalPageArtifacts } from "./translationCheckpointStore";

export function remapSharedPageBlocks(
  pageId: string,
  sourceBlocks: readonly TranslationBlock[],
): {
  blocks: TranslationBlock[];
  blockIdMap: ReadonlyMap<string, string>;
} {
  assertUniqueTranslationBlockIds(
    sourceBlocks,
    tMain("share.errors.duplicateBlockId"),
  );

  const blockIdMap = new Map<string, string>();
  const blocks = sourceBlocks.map((block, index) => {
    const destinationId = `${pageId}-block-${index + 1}`;
    blockIdMap.set(block.id, destinationId);
    return {
      ...block,
      id: destinationId,
    };
  });

  return {
    blocks,
    blockIdMap,
  };
}

export function buildMaterializedSharedPage({
  packagePage,
  pageId,
  imagePath,
  inpaintedImagePath,
  inpaintMaskPath,
  width,
  height,
  now,
}: {
  packagePage: LibraryPageRecord;
  pageId: string;
  imagePath: string;
  inpaintedImagePath?: string;
  inpaintMaskPath?: string;
  width: number;
  height: number;
  now: string;
}): LibraryPageRecord {
  const { blocks, blockIdMap } = remapSharedPageBlocks(
    pageId,
    packagePage.blocks,
  );
  const translationCompletion = remapTranslationCompletionReferences(
    packagePage.translationCompletion,
    blockIdMap,
  );
  const sharedPage = stripInternalPageArtifacts(packagePage);

  return {
    ...sharedPage,
    id: pageId,
    imagePath,
    inpaintedImagePath,
    inpaintMaskPath,
    maskProvenance: inpaintMaskPath ? packagePage.maskProvenance : undefined,
    width,
    height,
    blocks,
    blockOrder:
      packagePage.blockOrder === undefined
        ? undefined
        : // The canonical resolver returns only source block IDs, all mapped above.
          resolvePageBlockOrder(packagePage).map(
            (id) => blockIdMap.get(id) as string,
          ),
    translationCompletion,
    soundEffectReview: packagePage.soundEffectReview
      ? {
          ...packagePage.soundEffectReview,
          resolvedRegions: packagePage.soundEffectReview.resolvedRegions.map(
            (region) => ({
              ...region,
              blockId: blockIdMap.get(region.blockId) ?? region.blockId,
            }),
          ),
        }
      : undefined,
    createdAt: now,
    updatedAt: now,
  };
}
