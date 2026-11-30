import React from "react";
import { useTranslation } from "react-i18next";
import type { WorkShareBatchPreview } from "../../../shared/shareTypes";
import { Button } from "./ui/Button";
import { CheckboxField } from "./ui/CheckboxField";
import { InlineMessage } from "./ui/InlineMessage";
import styles from "./WorkShareBatchModal.module.css";
export function WorkShareBatchList({
  preview,
  busy,
  completed,
  selected,
  setSelected,
}: {
  preview: WorkShareBatchPreview;
  busy: boolean;
  completed: string[];
  selected: Set<string>;
  setSelected: React.Dispatch<React.SetStateAction<Set<string>>>;
}): React.JSX.Element {
  const { t } = useTranslation("components");
  const pending = preview.items.filter(
    (item) =>
      item.preview &&
      item.preview.chapterCount > 0 &&
      !completed.includes(item.itemId),
  );
  const selectedIds = pending
    .filter((item) => selected.has(item.itemId))
    .map((item) => item.itemId);
  const setAll = (enabled: boolean) =>
    setSelected(
      enabled ? new Set(pending.map((item) => item.itemId)) : new Set(),
    );
  return preview.items.length === 0 ? (
    <InlineMessage title={t("shareBatch.empty")} />
  ) : (
    <>
      <div className={styles.bulkBar}>
        <span role="status">
          {t("shareBatch.selected", {
            selected: selectedIds.length,
            total: pending.length,
          })}
        </span>
        <div className={styles.actions}>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy || selectedIds.length === pending.length}
            onClick={() => setAll(true)}
          >
            {t("common.selectAll")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy || selectedIds.length === 0}
            onClick={() => setAll(false)}
          >
            {t("common.clearAll")}
          </Button>
        </div>
      </div>
      <div className={styles.list}>
        {preview.items.map((item) => (
          <BatchItem
            key={item.itemId}
            item={item}
            busy={busy}
            done={completed.includes(item.itemId)}
            selected={selected.has(item.itemId)}
            setSelected={setSelected}
          />
        ))}
      </div>
    </>
  );
}

function BatchItem({
  item,
  busy,
  done,
  selected,
  setSelected,
}: {
  item: WorkShareBatchPreview["items"][number];
  busy: boolean;
  done: boolean;
  selected: boolean;
  setSelected: React.Dispatch<React.SetStateAction<Set<string>>>;
}): React.JSX.Element {
  const { t } = useTranslation("components");
  const valid = Boolean(item.preview?.chapterCount);
  return (
    <div className={styles.row}>
      <CheckboxField
        checked={valid && selected && !done}
        disabled={busy || !valid || done}
        label={item.preview?.workTitle ?? item.source}
        onCheckedChange={(checked) =>
          setSelected((current) => {
            const next = new Set(current);
            if (checked) next.add(item.itemId);
            else next.delete(item.itemId);
            return next;
          })
        }
      />
      <span className={styles.meta}>
        {done
          ? t("shareBatch.done")
          : valid
            ? t("shareBatch.chapterCount", {
                count: item.preview?.chapterCount,
              })
            : t("shareBatch.unavailable")}
      </span>
      <span className={styles.source}>{item.source}</span>
    </div>
  );
}
