import React from "react";
import { useTranslation } from "react-i18next";
import type { WorkStyleGuide } from "../../../../shared/workContextTypes";
import { stripRichTextMarkup } from "../../../../shared/richTextMarkup";
import { libraryGateway } from "../../api/libraryGateway";
import { Button } from "../ui/Button";
import { CheckboxField } from "../ui/CheckboxField";
import { TextField } from "../ui/Field";
import { Modal } from "../ui/Modal";
import { ModalActionBar, ModalActionButtons } from "../ui/ModalActionBar";
import { Select } from "../ui/Select";
import styles from "./GlossaryApplyModal.module.css";
import {
  applyGlossaryPlan,
  defaultGlossarySelection,
  glossaryResultKey,
  previewGlossaryApply,
  type GlossaryApplyPlan,
} from "./glossaryApplyModel";

type GlossaryApplyProps = {
  guide: WorkStyleGuide;
  onClose: () => void;
  beforeScan: () => Promise<void>;
  beforeChapter: () => void;
  afterChapter: (chapterId: string) => Promise<void>;
};

// eslint-disable-next-line max-lines-per-function -- The modal binds its production controls to one review state.
export function GlossaryApplyModal({
  guide,
  onClose,
  beforeScan,
  beforeChapter,
  afterChapter,
}: GlossaryApplyProps): React.JSX.Element {
  const { t } = useTranslation("components");
  const {
    entries,
    entryId,
    setEntryId,
    before,
    setBefore,
    plan,
    selected,
    setSelected,
    busy,
    message,
    entry,
    invalidate,
    scan,
    apply,
  } = useGlossaryApply({ guide, beforeScan, beforeChapter, afterChapter });
  return (
    <Modal
      title={t("styleGuide.applyExisting.title")}
      size="xl"
      onClose={onClose}
      closeDisabled={busy}
      footer={
        <ModalActionBar
          actions={
            <ModalActionButtons
              cancel={{
                label: t("common.close"),
                onClick: onClose,
                disabled: busy,
              }}
              confirm={{
                label: t("styleGuide.applyExisting.apply", {
                  count: selected.size,
                }),
                onClick: () => void apply(),
                disabled: busy || !plan || !selected.size,
              }}
            />
          }
        />
      }
    >
      <p>{t("styleGuide.applyExisting.description")}</p>
      <Select
        ariaLabel={t("styleGuide.applyExisting.entry")}
        disabled={busy}
        value={entryId}
        options={entries.map((item) => ({
          value: item.id,
          label: `${item.source} → ${item.target}`,
        }))}
        onValueChange={(value) => {
          setEntryId(value);
          invalidate();
        }}
        placeholder={t("styleGuide.applyExisting.entry")}
        searchable
      />
      <TextField
        label={t("styleGuide.applyExisting.old")}
        disabled={busy}
        hint={t("styleGuide.applyExisting.oldHint")}
        value={before}
        onChange={(event) => {
          setBefore(event.target.value);
          invalidate();
        }}
      />
      <Button
        onClick={() => void scan()}
        disabled={busy || !entry || !before.trim() || before === entry.target}
      >
        {t(
          busy
            ? "styleGuide.applyExisting.working"
            : "styleGuide.applyExisting.scan",
        )}
      </Button>
      {message ? <p role="status">{message}</p> : null}
      {plan ? (
        <GlossaryApplyResults
          plan={plan}
          disabled={busy}
          selected={selected}
          setSelected={setSelected}
        />
      ) : null}
    </Modal>
  );
}

// eslint-disable-next-line max-lines-per-function -- Search and commit share the same invalidated preview state.
function useGlossaryApply({
  guide,
  beforeScan,
  beforeChapter,
  afterChapter,
}: Pick<
  GlossaryApplyProps,
  "guide" | "beforeScan" | "beforeChapter" | "afterChapter"
>) {
  const { t } = useTranslation("components");
  const entries = guide.glossary.filter(
    (entry) => entry.enabled && entry.source.trim() && entry.target.trim(),
  );
  const [entryId, setEntryId] = React.useState("");
  const [before, setBefore] = React.useState("");
  const [plan, setPlan] = React.useState<GlossaryApplyPlan | null>(null);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const entry = entries.find((item) => item.id === entryId);
  const invalidate = () => {
    setPlan(null);
    setSelected(new Set());
    setMessage("");
  };
  const scan = async () => {
    if (!entry) return;
    setBusy(true);
    setMessage("");
    setPlan(null);
    try {
      await beforeScan();
      const next = await previewGlossaryApply(
        libraryGateway,
        guide.workId,
        before,
        entry.target,
      );
      setPlan(next);
      setSelected(defaultGlossarySelection(next, entry));
    } catch (error) {
      setMessage(
        t("styleGuide.applyExisting.scanError", {
          detail: error instanceof Error ? error.message : "",
        }),
      );
    } finally {
      setBusy(false);
    }
  };
  const apply = async () => {
    if (!plan) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await applyGlossaryPlan(
        libraryGateway,
        plan,
        selected,
        beforeChapter,
        afterChapter,
      );
      setPlan(null);
      setSelected(new Set());
      setMessage(
        result.failedChapter
          ? t("styleGuide.applyExisting.partial", {
              count: result.applied,
              conflicts: result.conflicts,
              chapter: result.failedChapter,
            })
          : t("styleGuide.applyExisting.done", {
              count: result.applied,
              conflicts: result.conflicts,
            }),
      );
    } finally {
      setBusy(false);
    }
  };
  return {
    entries,
    entryId,
    setEntryId,
    before,
    setBefore,
    plan,
    selected,
    setSelected,
    busy,
    message,
    entry,
    invalidate,
    scan,
    apply,
  };
}

export function GlossaryApplyResults({
  plan,
  disabled = false,
  selected,
  setSelected,
}: {
  plan: GlossaryApplyPlan;
  disabled?: boolean;
  selected: Set<string>;
  setSelected: React.Dispatch<React.SetStateAction<Set<string>>>;
}): React.JSX.Element {
  const { t } = useTranslation("components");
  return (
    <section
      className={styles.results}
      aria-label={t("styleGuide.applyExisting.results")}
    >
      <p>{t("styleGuide.applyExisting.review", { count: selected.size })}</p>
      <div className={styles.actions}>
        <Button
          disabled={disabled}
          onClick={() =>
            setSelected(
              new Set(
                plan.chapters.flatMap((chapter) =>
                  chapter.preview.results.map((result) =>
                    glossaryResultKey(chapter.chapterId, result.key),
                  ),
                ),
              ),
            )
          }
        >
          {t("batchEditorCopy.includeAll")}
        </Button>
        <Button disabled={disabled} onClick={() => setSelected(new Set())}>
          {t("batchEditorCopy.excludeAll")}
        </Button>
      </div>
      {plan.chapters.flatMap((chapter) =>
        chapter.preview.results.map((result) => {
          const key = glossaryResultKey(chapter.chapterId, result.key);
          return (
            <div key={key}>
              <CheckboxField
                disabled={disabled}
                checked={selected.has(key)}
                onCheckedChange={(checked) =>
                  setSelected((previous) => {
                    const next = new Set(previous);
                    if (checked) next.add(key);
                    else next.delete(key);
                    return next;
                  })
                }
                label={`${chapter.title} · ${result.pageName}`}
              />
              <p>
                {t("styleGuide.applyExisting.source")}:{" "}
                {result.before.sourceText}
              </p>
              <p>
                {stripRichTextMarkup(result.before.translatedText)} →{" "}
                {stripRichTextMarkup(result.after.translatedText)}
              </p>
            </div>
          );
        }),
      )}
      {!plan.chapters.length ? (
        <p>{t("styleGuide.applyExisting.none")}</p>
      ) : null}
    </section>
  );
}
