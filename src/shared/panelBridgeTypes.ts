import type { TextEffect, TranslationBlock } from "./textTypes";
import {
  BLOCK_FORMAT_FIELD_KEYS,
  type BlockFormatGroupId,
} from "./blockFormat";
import type {
  BlockStylePresetSummary,
  CreateBlockStylePresetInput,
} from "./blockStylePresets";
import type { BlockLibraryEntryV1 } from "./blockLibrary";
import { resolveTextBackgroundOpacity } from "./textBackground";

/**
 * Panels that can be popped out into their own OS window. Kept as a closed
 * union so both the main process registry and the renderer route agree on the
 * set. Extend as more panels gain pop-out support.
 */
export type PanelId = "editor";

/** Canvas modes surfaced by the compact transform editor. */
export type TransformEditorMode = "select" | "perspective" | "curve" | "warp";

/** Mirrors the renderer's FormatApplyScope without importing renderer code. */
type PanelFormatScope = "selection" | "page" | "chapter";

export const PANEL_FORMAT_FIELD_KEYS = [
  ...BLOCK_FORMAT_FIELD_KEYS,
  "backgroundColor",
  "opacity",
  // Block settings outside text styles; style presets never copy them.
  "inpaintExcluded",
  "bubbleLayoutPaddingRatio",
  "sourceFontSizeLimitEnabled",
] as const satisfies readonly (keyof TranslationBlock)[];

export type PanelFormatFieldKey = (typeof PANEL_FORMAT_FIELD_KEYS)[number];
export type PanelFormatPatch = Partial<
  Pick<TranslationBlock, PanelFormatFieldKey>
> & {
  /** Transient edit intent, never stored on a block. Preserves mixed effect fields. */
  textEffectFields?: readonly (keyof TextEffect)[];
};
export type PanelFormatSelection = {
  common: PanelFormatPatch;
  mixedFields: PanelFormatFieldKey[];
};

/**
 * Serializable snapshot the main window broadcasts to popped-out panel windows.
 * This is the subset of the panel session that must cross the window boundary;
 * action functions and in-app-only layout flags stay in the main window.
 */
export type PanelSyncState = {
  editPage?: { chapterId: string; pageId: string } | null;
  editHandoff?: { requestId: string; chapterId: string; pageId: string };
  aiUnavailable?: boolean;
  letteringTool?: import("./generatedLetteringMaskTypes").LetteringTool;
  selectedBlock: TranslationBlock | null;
  selectedBlockCount: number;
  selectionKey: string;
  formatSelection: PanelFormatSelection;
  /**
   * Effective bubble padding of the selection: a block's own value, else the
   * global setting. `null` when the selected blocks differ.
   */
  bubblePaddingRatio?: number | null;
  editorTextTabRequestToken: number;
  editorTextResetToken?: number;
  editorDisabled: boolean;
  disableChapterApply: boolean;
  areaTranslateAvailable: boolean;
  areaTranslateSelecting: boolean;
  transformMode: TransformEditorMode;
  selectedPageSize: { width: number; height: number } | null;
  /** Page-peer OCR face fallback used to reproduce the canvas font-size cap. */
  selectedBlockSourceFontFaceFallbackPx?: number | null;
  /** Peers needed for the same automatic dialogue size in detached inspectors. */
  selectedPageBlocks?: readonly TranslationBlock[];
  blockStylePresets: BlockStylePresetSummary[];
};

/**
 * A command sent from a popped-out panel window back to the main window, which
 * applies it through the existing session action handlers.
 */
export type PanelTextSelection = {
  blockId: string;
  translatedText: string;
  start: number;
  end: number;
};

export type PanelCommand =
  | {
      type: "previewTextSelection";
      selectionKey: string;
      selection: PanelTextSelection;
    }
  | { type: "finishPageEdits"; requestId: string; error?: string }
  | {
      type: "updateBlock";
      blockId: string;
      patch: Partial<TranslationBlock>;
    }
  | { type: "adjustFontSize"; blockId: string; adjustment: -1 | 1 }
  | {
      type: "updateSelectionFormat";
      selectionKey: string;
      patch: PanelFormatPatch;
    }
  | {
      type: "adjustSelectionFontSize";
      selectionKey: string;
      adjustment: -1 | 1;
    }
  | { type: "deleteBlock"; blockId: string }
  | { type: "duplicateBlock"; blockId: string }
  | { type: "openBlockLibrary" }
  | { type: "suggestConsistentEdit"; find: string; replace: string }
  | { type: "insertBlockLibraryEntry"; entry: BlockLibraryEntryV1 }
  | { type: "eraseBlockOriginal"; blockId: string }
  | { type: "fitBlockBubble"; blockId: string }
  | {
      /** Re-detects every selected block's bubble with this padding. */
      type: "applySelectionBubblePadding";
      selectionKey: string;
      paddingRatio: number;
    }
  | { type: "removeBubbleLayout"; blockId: string }
  | {
      type: "setLetteringTool";
      tool: import("./generatedLetteringMaskTypes").LetteringTool;
    }
  | { type: "selectTransformMode"; mode: TransformEditorMode }
  | {
      type: "applyFormat";
      scope: PanelFormatScope;
      groupIds: BlockFormatGroupId[];
    }
  | { type: "applyStylePreset"; selectionKey: string; presetId: string }
  | { type: "deleteStylePreset"; presetId: string }
  | { type: "openStylePresetManager" }
  | { type: "openFontManager" }
  | {
      type: "createStylePreset";
      selectionKey: string;
      input: CreateBlockStylePresetInput;
    }
  | {
      type: "overwriteStylePreset";
      selectionKey: string;
      presetId: string;
    }
  | {
      type: "renameStylePreset";
      presetId: string;
      name: string;
    }
  | {
      type: "applyBlockBackgroundOpacity";
      scope: Exclude<PanelFormatScope, "selection">;
    }
  | { type: "startAreaTranslate" };

export function createPanelSelectionKey(ids: readonly string[]): string {
  return JSON.stringify([...new Set(ids)].sort());
}

export function pickPanelFormatPatch(
  patch: Partial<TranslationBlock>,
): PanelFormatPatch {
  const safe: Partial<Record<PanelFormatFieldKey, unknown>> = {};
  for (const key of PANEL_FORMAT_FIELD_KEYS) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) {
      safe[key] = patch[key];
    }
  }
  const effectFields = (patch as PanelFormatPatch).textEffectFields;
  return {
    ...safe,
    ...(effectFields ? { textEffectFields: [...effectFields] } : {}),
  } as PanelFormatPatch;
}

export function buildPanelFormatSelection(
  blocks: readonly TranslationBlock[],
): PanelFormatSelection {
  const common: Partial<Record<PanelFormatFieldKey, unknown>> = {};
  const mixedFields: PanelFormatFieldKey[] = [];
  const first = blocks[0];
  if (!first) return { common: {}, mixedFields };
  for (const key of PANEL_FORMAT_FIELD_KEYS) {
    const value = readPanelFormatValue(first, key);
    if (
      blocks
        .slice(1)
        .some(
          (block) =>
            !panelFormatValuesEqual(value, readPanelFormatValue(block, key)),
        )
    ) {
      mixedFields.push(key);
    } else if (value !== undefined) {
      common[key] = value;
    }
  }
  return { common: common as PanelFormatPatch, mixedFields };
}

function panelFormatValuesEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (
    !left ||
    !right ||
    typeof left !== "object" ||
    typeof right !== "object"
  ) {
    return false;
  }
  return JSON.stringify(left) === JSON.stringify(right);
}

function readPanelFormatValue(
  block: TranslationBlock,
  key: PanelFormatFieldKey,
): unknown {
  // Absent values keep their legacy meaning, so they never read as mixed.
  if (key === "inpaintExcluded") return Boolean(block[key]);
  if (key === "sourceFontSizeLimitEnabled") return block[key] !== false;
  if (key === "textBackgroundOpacity")
    return resolveTextBackgroundOpacity(block);
  return block[key];
}
