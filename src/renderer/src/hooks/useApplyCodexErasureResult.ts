import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { inpaintingGateway } from "../api/inpaintingGateway";
import {
  saveDirtyChanges,
  type UseInpaintingActionsOptions,
} from "./inpaintingActionTypes";

export function useApplyCodexErasureResult(
  options: UseInpaintingActionsOptions,
) {
  const { t } = useTranslation("components");
  return useCallback(
    async (
      request: Parameters<typeof inpaintingGateway.applyCodexErasureResult>[0],
    ) => {
      if (options.currentChapter?.id !== request.chapterId || options.jobActive)
        throw new Error(t("codexErasureResults.busy"));
      if (options.savePageNow)
        await options.savePageNow(request.chapterId, request.pageId);
      else await saveDirtyChanges(options.dirty, options.saveNow);
      const result = await inpaintingGateway.applyCodexErasureResult(request);
      options.clearPageImageCache();
      options.clearRetouchHistory();
      options.setPeekOriginal(false);
      options.mergeLiveChapter(result.chapter);
      if (result.historyTransaction) {
        options.workspaceHistory.recordImageEdit({
          label: t("codexErasureResults.applied"),
          transactionId: result.historyTransaction.transactionId,
          targets: result.historyTransaction.targets,
        });
      }
      options.pushStatus(t("codexErasureResults.applied"));
    },
    [options, t],
  );
}
