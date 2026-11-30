import React from "react";
import { useTranslation } from "react-i18next";
import {
  isMaskedCodexErasureVariant,
  type CodexErasureResultSummary,
  type ApplyCodexErasureResultRequest,
  type CodexErasureResultPreview,
} from "../../../shared/codexErasureResults";
import { inpaintingGateway } from "../api/inpaintingGateway";
import { isPageSaveConflictError } from "../lib/pageSaveConflictError";
import { formatErrorMessage } from "../lib/errorPresentation";
import { CodexPreviewViewer } from "./CodexPreviewViewer";
import { Button } from "./ui/Button";
import { InlineMessage } from "./ui/InlineMessage";
import { Modal } from "./ui/Modal";
import { ModalActionBar, ModalActionButtons } from "./ui/ModalActionBar";
import {
  CodexErasureResultControls,
  type ErasureSelection as Selection,
} from "./CodexErasureResultControls";
import styles from "./CodexErasureResultsModal.module.css";

export type ApplyCodexErasure = (
  request: ApplyCodexErasureResultRequest,
) => Promise<void>;
type Preview = CodexErasureResultPreview;
type Props = {
  onApply: ApplyCodexErasure;
  onClose: () => void;
};

export function CodexErasureResultEditor({
  entries,
  onApply,
  onClose,
  recovery,
}: Props & {
  recovery?: {
    blocked: boolean;
    onApplied: () => void;
    fullResult: CodexErasureResultSummary;
    firstResult?: CodexErasureResultSummary;
    startWithFirst?: boolean;
  };
  entries: CodexErasureResultSummary[];
}) {
  const { t } = useTranslation("components");
  const editor = useResultEditor(
    initialSelection(entries, recovery?.fullResult, recovery?.startWithFirst),
    onApply,
    recovery?.onApplied ?? onClose,
  );
  const { current, display } = editor.preview;
  return (
    <Modal
      title={t(
        recovery
          ? "codexErasureResults.failedPreview"
          : "codexErasureResults.open",
      )}
      width="100%"
      fillHeight
      bodyLayout="bare"
      onClose={onClose}
      closeDisabled={editor.busy}
      footer={
        <ResultFooter recovery={recovery} editor={editor} onClose={onClose} />
      }
    >
      <CodexErasureResultControls
        entries={entries}
        selection={editor.selection}
        select={editor.select}
        busy={editor.busy}
        recoveryFull={recovery?.fullResult}
        recoveryFirst={recovery?.firstResult}
      />
      <PreviewFeedback
        error={editor.error}
        loading={!current}
        reload={editor.reload}
      />
      {display && (
        <div
          className={styles.viewer}
          style={{
            visibility: current && !editor.imgFailed ? "visible" : "hidden",
          }}
        >
          <CodexPreviewViewer
            imageKey={editor.preview.displayKey}
            preview={{
              ...display,
              name: editor.selection.entry.pageName,
              stage: "background",
              regions: [],
            }}
            url={display.url}
            onLoad={() => editor.setLoaded(editor.preview.resourceKey)}
            onError={() => editor.setFailed(editor.preview.displayKey)}
          />
        </div>
      )}
    </Modal>
  );
}

function initialSelection(
  entries: CodexErasureResultSummary[],
  full?: CodexErasureResultSummary,
  startWithFirst?: boolean,
): Selection {
  const first = entries[0];
  if (full && !startWithFirst && first?.hasMaskedRepair)
    return { entry: first, variant: "masked" };
  return { entry: full ?? first, variant: "returned" };
}

function ResultFooter({
  recovery,
  editor,
  onClose,
}: {
  recovery?: { blocked: boolean };
  editor: ReturnType<typeof useResultEditor>;
  onClose: () => void;
}) {
  const { t } = useTranslation("components");
  const confirm = isMaskedCodexErasureVariant(editor.selection.variant)
    ? "codexErasureResults.forceConfirm"
    : "codexErasureResults.applyFull";
  return (
    <ModalActionBar
      leading={
        editor.selection.previewRedaction
          ? t("codexErasureResults.restoreToApply")
          : recovery?.blocked && t("codexErasureResults.busy")
      }
      actions={
        <ModalActionButtons
          cancel={{
            label: t("codexErasureResults.cancel"),
            onClick: onClose,
            disabled: editor.busy,
          }}
          confirm={{
            label: t(recovery ? confirm : "codexErasureResults.confirm"),
            onClick: () => void editor.apply(),
            disabled: !editor.selectedReady || recovery?.blocked,
          }}
        />
      }
    />
  );
}

function PreviewFeedback({
  error,
  loading,
  reload,
}: {
  error: string;
  loading: boolean;
  reload: () => void;
}) {
  const { t } = useTranslation("components");
  if (error)
    return (
      <div className={styles.feedback}>
        <InlineMessage title={error} variant="danger" />
        <Button size="sm" onClick={reload}>
          {t("codexErasureResults.reload")}
        </Button>
      </div>
    );
  return loading ? (
    <p className={styles.feedback} role="status">
      {t("codexErasureResults.loading")}
    </p>
  ) : null;
}
function useSelectedPreview(
  { entry, variant, previewRedaction }: Selection,
  attempt: number,
) {
  const { t } = useTranslation("components");
  const { chapterId, pageId, id } = entry;
  const key = JSON.stringify([
    chapterId,
    pageId,
    id,
    variant,
    previewRedaction,
    attempt,
  ]);
  const [image, setImage] = React.useState<{
    key: string;
    resourceKey: string;
    value: Preview;
  } | null>(null);
  const [failure, setFailure] = React.useState<{
    key: string;
    message: string;
  } | null>(null);
  React.useEffect(() => {
    let active = true;
    setFailure(null);
    void inpaintingGateway
      .getCodexErasureResult({
        id,
        chapterId,
        pageId,
        variant,
        previewRedaction,
      })
      .then(
        (value) => {
          if (active)
            setImage({
              key,
              resourceKey: JSON.stringify([
                chapterId,
                pageId,
                id,
                variant,
                previewRedaction,
                value.revision,
              ]),
              value,
            });
        },
        (reason: unknown) => {
          if (active)
            setFailure({
              key,
              message: formatErrorMessage(
                reason,
                t("codexErasureResults.loadFailed"),
              ),
            });
        },
      );
    return () => {
      active = false;
    };
  }, [chapterId, pageId, id, variant, previewRedaction, key, t]);
  return {
    current: image?.key === key ? image.value : null,
    resourceKey: image?.resourceKey ?? "",
    displayKey: image ? JSON.stringify([image.key, image.value.revision]) : "",
    display: image?.value ?? null,
    error: failure?.key === key ? failure.message : "",
  };
}

function useResultEditor(
  initialSelection: Selection,
  onApply: ApplyCodexErasure,
  onClose: () => void,
) {
  const { t } = useTranslation("components");
  const { t: rendererT } = useTranslation("renderer");
  const [selection, setSelection] = React.useState<Selection>(initialSelection);
  const [busy, setBusy] = React.useState(false);
  const [applyError, setApplyError] = React.useState("");
  const [attempt, retry] = React.useReducer((n: number) => n + 1, 0);
  const preview = useSelectedPreview(selection, attempt);
  const [loadedKey, setLoaded] = React.useState("");
  const [failedKey, setFailed] = React.useState("");
  const { entry, variant } = selection;
  const current = preview.current;
  const imgFailed = Boolean(current && failedKey === preview.displayKey);
  const error =
    applyError ||
    preview.error ||
    (imgFailed ? t("codexFonts.imageFailed") : "");
  const selectedReady =
    !selection.previewRedaction &&
    !busy &&
    !!current &&
    loadedKey === preview.resourceKey &&
    !error;
  function select(next: Selection) {
    if (
      next.entry.id === entry.id &&
      next.variant === variant &&
      next.previewRedaction === selection.previewRedaction
    )
      return;
    setSelection(next);
    retry();
    setApplyError("");
  }
  async function apply() {
    if (!current || !selectedReady) return;
    setBusy(true);
    setApplyError("");
    try {
      await onApply({
        chapterId: entry.chapterId,
        pageId: entry.pageId,
        id: entry.id,
        variant,
        expectedRevision: current.revision,
      });
      onClose();
    } catch (reason) {
      setApplyError(
        formatErrorMessage(
          reason,
          isPageSaveConflictError(reason)
            ? rendererT("chapter.saveConflict")
            : t("codexErasureResults.applyFailed"),
        ),
      );
      setBusy(false);
    }
  }
  return {
    selection,
    busy,
    selectedReady,
    select,
    apply,
    preview,
    setLoaded,
    setFailed,
    error,
    reload: () => {
      setApplyError("");
      retry();
    },
    imgFailed,
  };
}
