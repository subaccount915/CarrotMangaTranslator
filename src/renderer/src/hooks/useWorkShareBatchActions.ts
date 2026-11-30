import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { WorkShareBatchPreview } from "../../../shared/shareTypes";
import { libraryGateway } from "../api/libraryGateway";
import { formatErrorMessage } from "../lib/errorPresentation";

type Options = {
  preview: WorkShareBatchPreview | null;
  setPreview: (preview: WorkShareBatchPreview | null) => void;
  dirty: boolean;
  saveNow: () => Promise<void>;
  refreshLibrary: () => Promise<void>;
  pushStatus: (message: string) => void;
};
export function useWorkShareBatchActions({
  preview,
  setPreview,
  dirty,
  saveNow,
  refreshLibrary,
  pushStatus,
}: Options) {
  const { t } = useTranslation("renderer");
  const [busy, setBusy] = useState(false);
  const [completed, setCompleted] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const active = useRef(false);
  const open = useCallback(async () => {
    if (active.current) return;
    active.current = true;
    try {
      if (dirty) await saveNow();
      const result = await libraryGateway.previewWorkShareFolder();
      if (result) {
        setCompleted([]);
        setError(null);
        setPreview(result);
      }
    } catch (reason) {
      pushStatus(formatErrorMessage(reason, t("share.batchFolderReadFailed")));
    } finally {
      active.current = false;
    }
  }, [dirty, saveNow, setPreview, pushStatus, t]);
  const close = useCallback(() => {
    if (!active.current) setPreview(null);
  }, [setPreview]);
  const submit = useCallback(
    async (ids: string[]) => {
      if (!preview || active.current || !ids.length) return;
      active.current = true;
      setBusy(true);
      setError(null);
      let succeeded = 0;
      try {
        if (dirty) await saveNow();
        for (const id of ids) {
          await libraryGateway.importWorkShareBatchItem(preview.batchId, id);
          setCompleted((previous) => [...previous, id]);
          succeeded += 1;
        }
        setPreview(null);
        pushStatus(t("share.batchImportSuccess", { count: succeeded }));
      } catch (reason) {
        setError(formatErrorMessage(reason, t("share.importFailed")));
      } finally {
        if (succeeded) {
          try {
            await refreshLibrary();
          } catch (reason) {
            pushStatus(
              formatErrorMessage(reason, t("library.refreshAfterJobFailed")),
            );
          }
        }
        active.current = false;
        setBusy(false);
      }
    },
    [preview, dirty, saveNow, setPreview, pushStatus, t, refreshLibrary],
  );
  return { open, close, submit, busy, completed, error };
}
