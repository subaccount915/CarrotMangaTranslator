import type { InpaintingWindowMask } from "./inpaintingEngine";
import type { PixelRect } from "./maskGeometry";
import type { SourceGlyphEvidence } from "./sourceGlyphResidual";

export type PatternMaskContext = {
  pageMask: Uint8Array;
  inpaintWindows: PixelRect[];
  inpaintWindowMasks: InpaintingWindowMask[];
  inpaintCompositeMasks: InpaintingWindowMask[];
  inpaintCompositeFeatherPx: number[];
  inpaintWindowConstraints: Array<InpaintingWindowMask | null>;
  inpaintWindowGroupIds: string[][];
  inpaintSpeechBubbleWindows: boolean[];
  usesKoharuTypographyComposite: boolean;
  validationWindowMasks: InpaintingWindowMask[];
  validationBlockIds: string[];
  sourceGlyphEvidence: SourceGlyphEvidence[];
  validationBindingsByBlockId: Map<
    string,
    {
      blockId: string;
      firstPassCore: InpaintingWindowMask;
      sourceGlyphEvidence: SourceGlyphEvidence;
    }
  >;
  blocksErased: number;
  otsuBlocks: number;
};

export function createEmptyPatternMaskContext(
  width: number,
  height: number,
): PatternMaskContext {
  return {
    pageMask: new Uint8Array(width * height),
    inpaintWindows: [],
    inpaintWindowMasks: [],
    inpaintCompositeMasks: [],
    inpaintCompositeFeatherPx: [],
    inpaintWindowConstraints: [],
    inpaintWindowGroupIds: [],
    inpaintSpeechBubbleWindows: [],
    usesKoharuTypographyComposite: false,
    validationWindowMasks: [],
    validationBlockIds: [],
    sourceGlyphEvidence: [],
    validationBindingsByBlockId: new Map(),
    blocksErased: 0,
    otsuBlocks: 0,
  };
}

export function appendPatternValidationBinding(
  context: PatternMaskContext,
  blockId: string,
  firstPassCore: InpaintingWindowMask,
  sourceGlyphEvidence: SourceGlyphEvidence | undefined,
): void {
  if (context.validationBlockIds.includes(blockId)) {
    throw new Error(`Duplicate pattern validation block binding: ${blockId}`);
  }
  context.validationBlockIds.push(blockId);
  context.validationWindowMasks.push(firstPassCore);
  if (!sourceGlyphEvidence) return;
  context.sourceGlyphEvidence.push(sourceGlyphEvidence);
  context.validationBindingsByBlockId.set(blockId, {
    blockId,
    firstPassCore,
    sourceGlyphEvidence,
  });
}
