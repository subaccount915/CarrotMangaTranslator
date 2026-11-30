import React from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { CodexErasureResultSummary } from "../../../shared/codexErasureResults";
import { inpaintingGateway } from "../api/inpaintingGateway";
import { formatErrorMessage } from "../lib/errorPresentation";
import { Button } from "./ui/Button";
import { InlineMessage } from "./ui/InlineMessage";
import { Modal } from "./ui/Modal";

import {
  CodexErasureResultEditor,
  type ApplyCodexErasure,
} from "./CodexErasureResultEditor";
type Props = {
  chapterId: string;
  running: boolean;
  onApply: ApplyCodexErasure;
  onClose: () => void;
};

export function CodexErasureResultsModal({
  chapterId,
  running,
  onApply,
  onClose,
}: Props) {
  const { t } = useTranslation("components");
  const [entries, setEntries] = React.useState<
    CodexErasureResultSummary[] | null
  >(null);
  const [error, setError] = React.useState("");
  const [attempt, retry] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    let active = true;
    let timer: number | undefined;
    async function refresh() {
      try {
        const items = await inpaintingGateway.listCodexErasureResults({
          chapterId,
        });
        if (active) {
          setEntries(items);
          setError("");
        }
      } catch (reason) {
        if (active)
          setError(
            formatErrorMessage(reason, t("codexErasureResults.loadFailed")),
          );
      }
      if (active && running) timer = window.setTimeout(refresh, 3000);
    }
    void refresh();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [chapterId, attempt, running, t]);
  return createPortal(
    entries?.length ? (
      <CodexErasureResultEditor
        entries={entries}
        onApply={onApply}
        onClose={onClose}
      />
    ) : (
      <Modal
        title={t("codexErasureResults.open")}
        width="100%"
        fillHeight
        onClose={onClose}
      >
        {error ? (
          <InlineMessage title={error} variant="danger" />
        ) : (
          <p role="status">
            {entries
              ? t("codexErasureResults.empty")
              : t("codexErasureResults.loading")}
          </p>
        )}
        {(entries || error) && (
          <Button onClick={retry}>{t("codexErasureResults.reload")}</Button>
        )}
      </Modal>
    ),
    document.body,
  );
}
