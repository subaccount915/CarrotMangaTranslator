import type { ChapterSnapshot } from "./libraryTypes";
import type { PageTimingSessionRef } from "./pageProcessingTiming";
import type { PageRevision } from "./pageRevisionTypes";
import type { PixelRect } from "./region";

export type AutoInpaintingChapterSelection =
  | {
      chapterId: string;
      mode: "all";
    }
  | {
      chapterId: string;
      mode: "page-set";
      pageIds: string[];
    };

export type BubbleLayoutPolicy = "safe" | "balanced" | "maximize";

export type InpaintingPostprocessOptions = {
  bubbleLayout?: {
    enabled: boolean;
    policy: BubbleLayoutPolicy;
    /**
     * Recompute automatic hard line breaks after the final balloon geometry
     * is known. This avoids preserving wrapping measured against the OCR bbox.
     */
    naturalTextLayout?: boolean;
  };
};

type StartInpaintingTargetRequest =
  | {
      chapterId: string;
      mode: "chapter-pattern-pending";
    }
  | {
      chapterId: string;
      mode: "page-pattern";
      engine?: "codex";
      pageId: string;
      blockId?: string;
    }
  | {
      chapterId: string;
      mode: "page-pattern-drawn";
      engine?: "codex";
      pageId: string;
      strokes: InpaintingMaskStroke[];
      featherPx?: number;
    }
  | {
      chapterId: string;
      mode: "page-bubble-layout";
      pageId: string;
      blockId?: string;
      blockIds?: string[];
      paddingRatio?: number;
      policy: BubbleLayoutPolicy;
    }
  | {
      mode: "selection-pattern";
      /** Override only this erasure run; keep normal translation and layout. */
      engine?: "codex";
      workId: string;
      selections: AutoInpaintingChapterSelection[];
    };

/** Both local thumbnails cover context. All rectangles use original-page pixels. */
export type CodexBoundaryPreview = {
  cachedResult?: import("./codexErasureResults").CodexErasureResultTarget;
  /** First return for this tile, before the failed split retry. */
  initialResult?: import("./codexErasureResults").CodexErasureResultTarget;
  sourceUrl: string;
  registeredUrl: string;
  workArea: PixelRect;
  focus: PixelRect;
  context: PixelRect;
  kind: "mask-cell" | "side" | "erase";
  pageWidth: number;
  pageHeight: number;
  pageName?: string;
};

export type StartInpaintingRequest = StartInpaintingTargetRequest & {
  postprocess?: InpaintingPostprocessOptions;
  /** Continue the renderer-owned translation timing session when present. */
  timingSession?: PageTimingSessionRef;
};

export type StartInpaintingResult = {
  status: "completed" | "partial" | "cancelled" | "failed";
  hasCodexBoundaryPreview?: boolean;
  chapter?: ChapterSnapshot;
  chapters?: ChapterSnapshot[];
  pagesChanged?: number;
  blocksErased?: number;
  pagesIncomplete?: number;
  blocksIncomplete?: number;
  historyTransaction?: InpaintingHistoryTransactionRef;
  error?: string;
};

export type InpaintingHistoryTransactionRef = {
  transactionId: string;
  targets?: Array<{ chapterId: string; pageId: string }>;
};

export type ApplyInpaintingHistoryTransactionRequest = {
  transactionId: string;
  direction: "undo" | "redo";
};

export type ApplyInpaintingHistoryTransactionResult = {
  transactionId: string;
  direction: "undo" | "redo";
  chapters: ChapterSnapshot[];
  pagesChanged: number;
  /**
   * True only when applying the revision and restoring its previous server
   * state both failed. The transaction is no longer replayable in this case;
   * `chapters` contains the best-effort reread of the authoritative state.
   */
  invalidated: boolean;
};

export type ReleaseInpaintingHistoryTransactionsRequest = {
  transactionIds: string[];
};

export type ReleaseInpaintingHistoryTransactionsResult = {
  released: number;
};

export type InpaintingPoint = {
  x: number;
  y: number;
};

export type InpaintingMaskRun = [y: number, x1: number, x2: number];
export type InpaintingMaskStroke =
  | {
      points: InpaintingPoint[];
      radiusPx: number;
      runs?: never;
      subtract?: boolean;
    }
  | {
      runs: InpaintingMaskRun[];
      points?: never;
      radiusPx?: never;
      subtract?: boolean;
    };

export type InpaintingTextMaskRequest = {
  imagePath: string;
  start: InpaintingPoint;
  end: InpaintingPoint;
};

type InpaintingRetouchStrokeGeometry = {
  kind: "stroke";
  points: InpaintingPoint[];
  radiusPx: number;
};

export type InpaintingRetouchShapeGeometry = {
  kind: "rectangle" | "ellipse";
  start: InpaintingPoint;
  end: InpaintingPoint;
};

export type InpaintingRetouchGeometry =
  InpaintingRetouchStrokeGeometry | InpaintingRetouchShapeGeometry;

export type InpaintingRetouchRequest = {
  chapterId: string;
  pageId: string;
  expectedRevision: PageRevision;
  mode: "paint" | "restore" | "clone" | "heal";
  geometry: InpaintingRetouchGeometry;
  color?: string;
  sampled?: import("./sampledRetouch").SampledRetouchSettings;
  requestId?: string;
  retainedInpaintedArtifactPaths?: string[];
};

export type InpaintingRetouchResult = {
  chapter: ChapterSnapshot;
  pageId: string;
  historyTransaction?: InpaintingHistoryTransactionRef;
};

export type InpaintingRevertRequest =
  | {
      chapterId: string;
      scope: "chapter";
    }
  | {
      chapterId: string;
      scope: "page";
      pageId: string;
    };

export type InpaintingRevertResult = {
  chapter: ChapterSnapshot;
  pagesChanged: number;
  historyTransaction?: InpaintingHistoryTransactionRef;
};

export type InpaintingColorSampleRequest = {
  imagePath: string;
  x: number;
  y: number;
};

export type InpaintingColorSampleResult = {
  color: string;
};

export type SetPageInpaintingResultRequest = {
  chapterId: string;
  pageId: string;
  expectedRevision: PageRevision;
  inpaintedImagePath?: string | null;
  retainedInpaintedArtifactPaths?: string[];
};

export type SetPageInpaintingResultResult = {
  chapter: ChapterSnapshot;
  pageId: string;
};
