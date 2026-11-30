import type { PageRevision } from "./pageRevisionTypes";
import type { PixelRect } from "./region";

export type CodexErasureResultVariant =
  "returned" | "with-edits" | "masked" | "masked-returned";

export function isMaskedCodexErasureVariant(
  variant: CodexErasureResultVariant,
) {
  return variant === "masked" || variant === "masked-returned";
}

export type CodexErasureResultTarget = {
  id: string;
  chapterId: string;
  pageId: string;
};

export type ListCodexErasureResultsRequest = {
  chapterId: string;
  pageId?: string;
};

export type CodexErasureResultSummary = {
  id: string;
  chapterId: string;
  pageId: string;
  pageName: string;
  createdAt: string;
  width: number;
  height: number;
  /** Native page bounds of the entire returned image. */
  rect?: PixelRect;
  /** Generation within the same native tile before or after a split retry. */
  attempt?: "initial" | "retry";
  /** First cached return for this retry's tile, when available. */
  initialResultId?: string;
  hasPreviousEdits: boolean;
  hasMaskedRepair?: boolean;
  /** The exact provider pixels under the transmission redactions are available. */
  hasUnrestoredPreview?: boolean;
};

type ErasureSelection = CodexErasureResultTarget & {
  variant: CodexErasureResultVariant;
};

export type GetCodexErasureResultRequest = ErasureSelection & {
  previewRedaction?: "unrestored";
};

export type CodexErasureResultPreview = {
  url: string;
  width: number;
  height: number;
  revision: PageRevision;
};

export type ApplyCodexErasureResultRequest = ErasureSelection & {
  expectedRevision: PageRevision;
};
