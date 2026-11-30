import type {
  InpaintingMaskDetector,
  InpaintingModel,
} from "../../shared/inpaintingSettingsTypes";
import type { PixelRect } from "./maskGeometry";
import type { IllustratedTitleHint } from "./fluxWorkerTypes";
import type { CodexErasureTarget } from "../application/codexTypesettingContracts";
import type { CodexErasureResultSummary } from "../../shared/codexErasureResults";

export type InpaintingRuntimeProgress = {
  progressText: string;
  detail?: string;
  progressMode?: "determinate" | "indeterminate" | "log-only";
  progressPercent?: number;
  progressBytes?: number;
  progressTotalBytes?: number;
  installLogLine?: string;
};

export type InpaintingWindowMask = {
  bounds: PixelRect;
  data: Uint8Array;
  /** Ink straddling a freshly detected balloon on the original page. */
  outlinedReading?: { bounds: PixelRect; data: Uint8Array };
};

export type AutomaticTextMaskEvidence = {
  data: Uint8Array;
  recovered?: Uint8Array;
  regions?: PixelRect[];
};

export type CapturedCodexImage = {
  id: CodexErasureResultSummary["id"];
  saveRejectedPatch: (patch: {
    png: Buffer;
    writeMask: Uint8Array;
  }) => Promise<boolean>;
};

export type CodexCaptureAttempt = Pick<
  CodexErasureResultSummary,
  "attempt" | "initialResultId"
>;

/** Capture a native page crop before registration. Any rejected patch belongs to this return alone. */
export type CaptureCodexImage = (
  image: {
    png: Buffer;
    rect: PixelRect;
  } & CodexCaptureAttempt,
) => Promise<CapturedCodexImage | undefined>;

/** Native bitmap work owned by one Codex erasure invocation. */
export type CodexRepairRequest = {
  bitmap: Buffer;
  width: number;
  height: number;
  mask: Uint8Array;
  windows: PixelRect[];
  signal: AbortSignal;
  mode: "region" | "paint";
  paintedCore?: Uint8Array;
  feather: number;
  constraint?: Uint8Array;
  /** Hard final write boundary, distinct from the model's context mask. */
  writeMask?: Uint8Array;
  protectedMask?: Uint8Array;
  tileBounds?: PixelRect;
  onCodexImage?: CaptureCodexImage;
  targets?: CodexErasureTarget[];
};

export type InpaintRunOptions = {
  sourceImagePath?: string;
  /** Actual decoded asset; existing inpainting remains distinct from its reviewed original. */
  inputImagePath?: string;
  decodeFallback?: (filePath: string) => Promise<Buffer | null>;
  /** A region authorizes text discovery; a painted mask authorizes those pixels only. */
  codexMaskMode?: "region" | "paint";
  onCodexImage?: CaptureCodexImage;
  codexTargets?: CodexErasureTarget[];
  signal?: AbortSignal;
  featherPx?: number;
  contextPx?: number;
  maskPaddingPx?: number;
  maxPixels?: number;
  bubbleMask?: Uint8Array;
  windowMasks?: InpaintingWindowMask[];
  /** Job-local bubble detection, aligned with processing windows; not a write mask. */
  speechBubbleWindows?: boolean[];
  illustratedTitleWindows?: IllustratedTitleHint[];
  windowProcessingOrder?: readonly number[];
  /** Fully opaque output cores; windowMasks remain the broader model masks. */
  compositeMasks?: InpaintingWindowMask[];
  /** Per-window outward feather widths in source-page pixels. */
  compositeFeatherPx?: number[];
  /**
   * Optional per-window hard boundaries for the final composite. A null entry
   * keeps that window unconstrained.
   */
  compositeConstraints?: Array<InpaintingWindowMask | null>;
  /** Fail fast when an engine can prove that every processed pixel is unchanged. */
  requirePixelChange?: boolean;
};

export type InpaintingEngine = {
  model: InpaintingModel | "codex";
  runtimePath: string;
  modelPath?: string;
  backend: string;
  runRootDir: string;
  automaticMask?: {
    mode: Exclude<InpaintingMaskDetector, "carrot">;
    detect: (
      bitmap: Buffer,
      width: number,
      height: number,
      signal?: AbortSignal,
    ) => Promise<AutomaticTextMaskEvidence>;
  };
  isHealthy?: () => boolean;
  inpaint: (
    bitmap: Buffer,
    width: number,
    height: number,
    mask: Uint8Array,
    windows: PixelRect[],
    options?: InpaintRunOptions,
  ) => Promise<void>;
  dispose: () => Promise<void>;
};
