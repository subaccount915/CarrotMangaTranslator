import React from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { CodexBoundaryPreview } from "../../../shared/inpaintingTypes";
import type { CodexErasureResultSummary } from "../../../shared/codexErasureResults";
import { inpaintingGateway } from "../api/inpaintingGateway";
import { findInitialErasureResult } from "../lib/codexErasureInitialResult";
import { Button } from "./ui/Button";
import { subscribeCodexBoundaryDialog } from "../lib/codexBoundaryDialog";
import { CodexBoundaryDialog } from "./CodexBoundaryDialog";
import {
  CodexErasureResultEditor,
  type ApplyCodexErasure,
} from "./CodexErasureResultEditor";
import { ModalActionBar, ModalActionButtons } from "./ui/ModalActionBar";

type Props = {
  currentChapterId?: string;
  jobActive?: boolean;
  lockedPageIds?: ReadonlySet<string>;
  onOpenChapter?: (id: string) => void;
  onApply?: ApplyCodexErasure;
  onSelectPage?: (id: string) => void;
};
export function CodexBoundaryDialogHost(props: Props) {
  const [preview, setPreview] = React.useState<CodexBoundaryPreview | null>(
    null,
  );
  React.useEffect(() => subscribeCodexBoundaryDialog(setPreview), []);
  if (!preview) return null;
  return createPortal(
    <BoundaryResultReview
      key={preview.cachedResult?.id ?? preview.initialResult?.id}
      {...props}
      preview={preview}
      onClose={() => setPreview(null)}
    />,
    document.body,
  );
}

function BoundaryResultReview({
  preview,
  onClose,
  currentChapterId,
  jobActive,
  lockedPageIds,
  onOpenChapter,
  onApply,
  onSelectPage,
}: Props & { preview: CodexBoundaryPreview; onClose: () => void }) {
  const results = useMatchingResults(preview);
  const [review, setReview] = React.useState<"mask" | "first" | null>(null);
  const inChapter = results?.full.chapterId === currentChapterId;
  if (review && results && inChapter && onApply) {
    return (
      <CodexErasureResultEditor
        entries={results.entries}
        onApply={onApply}
        onClose={() => setReview(null)}
        recovery={{
          fullResult: results.full,
          firstResult: results.first,
          startWithFirst: review === "first",
          blocked: Boolean(
            jobActive || lockedPageIds?.has(results.full.pageId),
          ),
          onApplied: () => {
            onSelectPage?.(results.full.pageId);
            onClose();
          },
        }}
      />
    );
  }
  return (
    <CodexBoundaryDialog
      preview={preview}
      onClose={onClose}
      footer={
        results && onApply ? (
          <ReviewAction
            inChapter={inChapter}
            chapterId={results.full.chapterId}
            onOpenChapter={onOpenChapter}
            onReview={() => setReview("mask")}
            onReviewFirst={results.first ? () => setReview("first") : undefined}
          />
        ) : undefined
      }
    />
  );
}

function ReviewAction({
  inChapter,
  chapterId,
  onOpenChapter,
  onReview,
  onReviewFirst,
}: {
  inChapter: boolean;
  chapterId: string;
  onOpenChapter?: Props["onOpenChapter"];
  onReview: () => void;
  onReviewFirst?: () => void;
}) {
  const { t } = useTranslation("components");
  if (!inChapter && !onOpenChapter) return null;
  return (
    <ModalActionBar
      leading={
        inChapter &&
        onReviewFirst && (
          <Button variant="secondary" onClick={onReviewFirst}>
            {t("codexErasureResults.viewFirst")}
          </Button>
        )
      }
      actions={
        <ModalActionButtons
          confirm={{
            label: t(
              inChapter
                ? "codexErasureResults.forceReview"
                : "codexErasureResults.openTargetChapter",
            ),
            onClick: inChapter ? onReview : () => onOpenChapter?.(chapterId),
          }}
        />
      }
    />
  );
}

function useMatchingResults({
  cachedResult,
  initialResult,
}: CodexBoundaryPreview) {
  const id = cachedResult?.id;
  const reference = cachedResult ?? initialResult;
  const chapterId = reference?.chapterId;
  const pageId = reference?.pageId;
  const initialId =
    initialResult?.chapterId === chapterId && initialResult?.pageId === pageId
      ? initialResult?.id
      : undefined;
  const [items, setItems] = React.useState<CodexErasureResultSummary[]>([]);
  React.useEffect(() => {
    if (!chapterId || !pageId) return;
    let active = true;
    void inpaintingGateway.listCodexErasureResults({ chapterId, pageId }).then(
      (value) => {
        if (active) setItems(value);
      },
      (error: unknown) => {
        if (active) {
          console.error(error);
          setItems([]);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [chapterId, pageId, id, initialId]);
  const targets = items.filter(
    (item) => item.chapterId === chapterId && item.pageId === pageId,
  );
  return matchCachedAttempts(targets, id, initialId);
}

function matchCachedAttempts(
  targets: CodexErasureResultSummary[],
  id?: string,
  initialId?: string,
) {
  const entries = targets.filter((item) => item.id === id);
  const first =
    targets.find((item) => item.id === initialId) ??
    (entries[0] && findInitialErasureResult(targets, entries[0]));
  const full = first ?? entries[0];
  return full ? { entries, full, first } : null;
}
