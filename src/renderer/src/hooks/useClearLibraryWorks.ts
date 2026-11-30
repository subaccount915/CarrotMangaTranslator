import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { libraryGateway } from "../api/libraryGateway";
import { formatErrorMessage } from "../lib/errorPresentation";
import type { UseLibraryActionsOptions } from "./libraryActionTypes";

export function useClearLibraryWorks(
  options: UseLibraryActionsOptions,
  clearCurrentChapter: () => void,
) {
  const { t } = useTranslation("components");
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const blocked = Boolean(
    busy ||
    options.libraryClearBlocked ||
    options.hasPendingInpaintingMask ||
    options.library.works.length === 0,
  );
  async function run() {
    if (inFlight.current || blocked) return;
    const ids = options.library.works.map(({ id }) => id);
    inFlight.current = true;
    setBusy(true);
    try {
      const confirmed = await options.askConfirm(
        t("sidebar.clearWorks"),
        t("sidebar.clearWorksMessage", { count: ids.length }),
        t("sidebar.clearWorksDetail"),
        { confirmLabel: t("sidebar.clearWorks"), destructive: true },
      );
      if (!confirmed) return;
      // Flush the current editor's persisted state before taking the recovery copy.
      await options.saveNow();
      const result = await libraryGateway.clearLibraryWorks(ids);
      clearCurrentChapter();
      options.setLibrary(result.library);
      options.pushStatus(
        t("sidebar.clearWorksDone", { path: result.archivePath }),
      );
    } catch (error) {
      options.pushStatus(
        formatErrorMessage(error, t("sidebar.clearWorksFailed")),
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return { run, blocked };
}
