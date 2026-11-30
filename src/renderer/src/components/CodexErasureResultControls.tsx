import React from "react";
import { useTranslation } from "react-i18next";
import {
  isMaskedCodexErasureVariant,
  type CodexErasureResultSummary,
  type CodexErasureResultVariant,
  type GetCodexErasureResultRequest,
} from "../../../shared/codexErasureResults";
import { findInitialErasureResult } from "../lib/codexErasureInitialResult";
import { Button } from "./ui/Button";
import { SegmentedControl } from "./ui/SegmentedControl";
import { Select } from "./ui/Select";
import styles from "./CodexErasureResultsModal.module.css";

type Entry = CodexErasureResultSummary;
type Variant = CodexErasureResultVariant;
export type ErasureSelection = {
  entry: Entry;
  variant: Variant;
} & Pick<GetCodexErasureResultRequest, "previewRedaction">;

export function CodexErasureResultControls({
  entries,
  selection,
  select,
  busy,
  recoveryFull,
  recoveryFirst,
}: {
  entries: Entry[];
  selection: ErasureSelection;
  select: (value: ErasureSelection) => void;
  busy: boolean;
  recoveryFull?: Entry;
  recoveryFirst?: Entry;
}) {
  const { t } = useTranslation("components");
  const { entry, variant } = selection;
  const masked = isMaskedCodexErasureVariant(variant);
  const maskEntry = recoveryFull ? entries[0] : entry;
  const fullEntry = recoveryFull ?? entry;
  return (
    <div className={recoveryFull ? styles.versions : styles.settings}>
      {!recoveryFull && (
        <ResultPicker
          entries={entries}
          selected={entry}
          busy={busy}
          onPick={(next) => select({ entry: next, variant: "returned" })}
        />
      )}
      <FirstRequestShortcut
        recoveryFirst={recoveryFirst}
        entries={entries}
        selection={selection}
        select={select}
        busy={busy}
      />
      {maskEntry?.hasMaskedRepair && (
        <SegmentedControl<"mask" | "full">
          singleRow
          ariaLabel={t("codexErasureResults.scope")}
          value={masked ? "mask" : "full"}
          disabled={busy}
          options={[
            { id: "mask", label: t("codexErasureResults.insideMask") },
            { id: "full", label: t("codexErasureResults.fullImage") },
          ]}
          onChange={(scope) =>
            select(
              scope === "mask"
                ? { entry: maskEntry, variant: "masked" }
                : { entry: fullEntry, variant: "returned" },
            )
          }
        />
      )}
      {!masked && recoveryFull && (
        <ReturnedAttemptPicker
          first={recoveryFull}
          split={maskEntry}
          selected={entry}
          busy={busy}
          onPick={(next) => select({ entry: next, variant: "returned" })}
        />
      )}
      <VersionPicker selection={selection} select={select} busy={busy} />
      <RedactionPicker selection={selection} select={select} busy={busy} />
      {!masked && entry.rect && (
        <span className={styles.extent}>
          {t("codexErasureResults.returnedArea", entry.rect)}
        </span>
      )}
    </div>
  );
}

function FirstRequestShortcut({
  recoveryFirst,
  entries,
  selection,
  select,
  busy,
}: {
  recoveryFirst?: Entry;
  entries: Entry[];
  selection: ErasureSelection;
  select: (value: ErasureSelection) => void;
  busy: boolean;
}) {
  const { t } = useTranslation("components");
  const first =
    recoveryFirst ?? findInitialErasureResult(entries, selection.entry);
  if (
    !first ||
    (first.id === selection.entry.id && selection.variant === "returned")
  )
    return null;
  return (
    <Button
      size="sm"
      disabled={busy}
      onClick={() => select({ entry: first, variant: "returned" })}
    >
      {t("codexErasureResults.viewFirst")}
    </Button>
  );
}

type PickerProps = {
  selection: ErasureSelection;
  select: (value: ErasureSelection) => void;
  busy: boolean;
};

function RedactionPicker({ selection, select, busy }: PickerProps) {
  const { t } = useTranslation("components");
  if (!selection.entry.hasUnrestoredPreview) return null;
  return (
    <SegmentedControl<"restored" | "unrestored">
      singleRow
      ariaLabel={t("codexErasureResults.redactionPreview")}
      value={selection.previewRedaction ?? "restored"}
      disabled={busy}
      options={[
        { id: "restored", label: t("codexErasureResults.restored") },
        { id: "unrestored", label: t("codexErasureResults.unrestored") },
      ]}
      onChange={(mode) =>
        select({
          ...selection,
          previewRedaction: mode === "unrestored" ? mode : undefined,
        })
      }
    />
  );
}

function VersionPicker({ selection, select, busy }: PickerProps) {
  const { t } = useTranslation("components");
  const { entry, variant } = selection;
  const masked = isMaskedCodexErasureVariant(variant);
  if (!masked && !entry.hasPreviousEdits) return null;
  return (
    <SegmentedControl<Variant>
      singleRow
      ariaLabel={t("codexErasureResults.version")}
      value={variant}
      disabled={busy}
      options={[
        {
          id: masked ? "masked-returned" : "returned",
          label: t("codexErasureResults.returned"),
        },
        masked
          ? { id: "masked", label: t("codexErasureResults.processed") }
          : { id: "with-edits", label: t("codexErasureResults.withEdits") },
      ]}
      onChange={(next) => select({ entry, variant: next })}
    />
  );
}

function ReturnedAttemptPicker({
  first,
  split,
  selected,
  busy,
  onPick,
}: {
  first: Entry;
  split?: Entry;
  selected: Entry;
  busy: boolean;
  onPick: (next: Entry) => void;
}) {
  const { t } = useTranslation("components");
  if (!split || first.id === split.id) return null;
  return (
    <Select
      ariaLabel={t("codexErasureResults.select")}
      value={selected.id}
      options={[
        {
          value: first.id,
          label: extentLabel(t("codexErasureResults.firstOutput"), first),
        },
        {
          value: split.id,
          label: extentLabel(t("codexErasureResults.splitOutput"), split),
        },
      ]}
      disabled={busy}
      onValueChange={(id) => onPick(id === split.id ? split : first)}
    />
  );
}

function extentLabel(label: string, entry: Entry) {
  return entry.rect ? `${label} · ${entry.rect.w} × ${entry.rect.h} px` : label;
}

function ResultPicker({
  entries,
  selected,
  busy,
  onPick,
}: {
  entries: Entry[];
  selected: Entry;
  busy: boolean;
  onPick: (entry: Entry) => void;
}) {
  const { t, i18n } = useTranslation("components");
  const dateFormat = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: "short",
    timeStyle: "medium",
  });
  const occurrences = new Map<string, number>();
  const options = [...entries]
    .reverse()
    .map((item) => {
      const name = item.attempt
        ? t(
            item.attempt === "initial"
              ? "codexErasureResults.firstOutput"
              : "codexErasureResults.splitOutput",
          )
        : undefined;
      const label = extentLabel(
        [item.pageName, name, dateFormat.format(new Date(item.createdAt))]
          .filter(Boolean)
          .join(" · "),
        item,
      );
      const count = (occurrences.get(label) ?? 0) + 1;
      occurrences.set(label, count);
      return {
        value: item.id,
        label: count > 1 ? `${label} (${count})` : label,
      };
    })
    .reverse();
  return (
    <Select
      ariaLabel={t("codexErasureResults.select")}
      value={selected.id}
      options={options}
      disabled={busy}
      onValueChange={(id) => {
        const next = entries.find((item) => item.id === id);
        if (next) onPick(next);
      }}
    />
  );
}
