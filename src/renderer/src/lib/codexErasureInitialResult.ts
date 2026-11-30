import type { CodexErasureResultSummary } from "../../../shared/codexErasureResults";

export function findInitialErasureResult(
  entries: CodexErasureResultSummary[],
  selected: CodexErasureResultSummary,
) {
  const current = entries.find(
    (entry) =>
      entry.id === selected.id &&
      entry.chapterId === selected.chapterId &&
      entry.pageId === selected.pageId,
  );
  if (current?.attempt === "initial") return current;
  if (!current?.initialResultId) return undefined;
  return entries.find(
    (entry) =>
      entry.id === current.initialResultId &&
      entry.attempt !== "retry" &&
      entry.chapterId === current.chapterId &&
      entry.pageId === current.pageId,
  );
}
