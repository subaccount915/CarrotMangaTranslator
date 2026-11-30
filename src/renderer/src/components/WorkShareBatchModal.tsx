import React from "react";
import { useTranslation } from "react-i18next";
import type { WorkShareBatchPreview } from "../../../shared/shareTypes";
import { Button } from "./ui/Button";
import { WorkShareBatchList } from "./WorkShareBatchList";
import { InlineMessage } from "./ui/InlineMessage";
import { Modal } from "./ui/Modal";
import { ModalActionBar } from "./ui/ModalActionBar";
import styles from "./WorkShareBatchModal.module.css";

type Props = {
  preview: WorkShareBatchPreview;
  busy: boolean;
  completed: string[];
  error: string | null;
  onClose: () => void;
  onSubmit: (ids: string[]) => void;
};
export function WorkShareBatchModal({
  preview,
  busy,
  completed,
  error,
  onClose,
  onSubmit,
}: Props): React.JSX.Element {
  const { t } = useTranslation("components");
  const [selected, setSelected] = React.useState(
    () =>
      new Set(
        preview.items
          .filter((item) => item.preview && item.preview.chapterCount > 0)
          .map((item) => item.itemId),
      ),
  );
  const pending = preview.items.filter(
    (item) =>
      item.preview &&
      item.preview.chapterCount > 0 &&
      !completed.includes(item.itemId),
  );
  const selectedIds = pending
    .filter((item) => selected.has(item.itemId))
    .map((item) => item.itemId);
  return (
    <Modal
      title={t("shareBatch.title")}
      size="lg"
      onClose={onClose}
      closeDisabled={busy}
      footer={
        <ModalActionBar
          actions={
            <>
              <Button variant="ghost" onClick={onClose} disabled={busy}>
                {t("common.cancel")}
              </Button>
              <Button
                variant="primary"
                onClick={() => onSubmit(selectedIds)}
                disabled={busy || selectedIds.length === 0}
              >
                {t("shareBatch.import")}
              </Button>
            </>
          }
        />
      }
    >
      <p className={styles.hint}>{t("shareBatch.hint")}</p>
      {error ? (
        <InlineMessage
          variant="danger"
          title={t("shareBatch.failed")}
          detail={error}
        />
      ) : null}
      <WorkShareBatchList
        preview={preview}
        busy={busy}
        completed={completed}
        selected={selected}
        setSelected={setSelected}
      />
    </Modal>
  );
}
