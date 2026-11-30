import type { Raster } from "../pipeline/codexTypesettingPixelSampling";
import {
  compositeRegisteredPatch,
  registerTypesettingPatch,
} from "../pipeline/codexTypesettingRegistration";
import type { PixelRect } from "./maskGeometry";
import { dilateBinaryMaskDisk } from "./patternMaskMorphology";
import { codexRepairDifference } from "./codexRepairDifference";
import { matchCodexRepairTone } from "./codexRepairTone";

export class CodexRepairGeometryError extends Error {}
export class CodexRepairCoverageError extends CodexRepairGeometryError {
  constructor() {
    super("Codex 결과가 선택 영역을 완전히 덮지 못했습니다.");
  }
}

type RepairCrop = { image: Raster; framing: string; bounds: PixelRect };

function registerRepairFrame(
  original: Raster,
  candidate: Raster,
  erase: PixelRect,
  permission: Uint8Array,
  mode: "region" | "paint",
  crops?: Iterable<RepairCrop>,
) {
  function align(image: Raster) {
    const alignmentMask =
      mode === "paint"
        ? permission
        : dilateBinaryMaskDisk(
            codexRepairDifference(original, image, permission).seed,
            original.width,
            original.height,
            3,
          );
    return {
      alignmentMask,
      registration: registerTypesettingPatch(
        original,
        image,
        erase,
        alignmentMask,
      ),
    };
  }
  const initial = align(candidate);
  if (crops && !initial.registration.accepted) {
    for (const crop of crops) {
      const recovered = align(crop.image);
      if (!recovered.registration.accepted) continue;
      return {
        ...recovered,
        image: crop.image,
        framing: crop.framing,
        cropBounds: crop.bounds,
      };
    }
  }
  return {
    ...initial,
    image: candidate,
    framing: "resize",
    cropBounds: undefined,
  };
}

/** No model calls: align one generated result and preserve unchanged source pixels. */
export function compositeCodexRepair(
  original: Raster,
  candidate: Raster,
  erase: PixelRect,
  permission: Uint8Array,
  mode: "region" | "paint",
  paintedCore?: Uint8Array,
  compositePermission?: Uint8Array,
  {
    crops,
    selection,
  }: { crops?: Iterable<RepairCrop>; selection?: Uint8Array } = {},
) {
  const { image, alignmentMask, registration, framing, cropBounds } =
    registerRepairFrame(original, candidate, erase, permission, mode, crops);
  if (!registration.supported || !registration.opaque)
    throw new CodexRepairCoverageError();
  const aligned = { ...original, data: Buffer.from(original.data) };
  compositeRegisteredPatch(
    aligned,
    image,
    { x: 0, y: 0, w: original.width, h: original.height },
    { x: 0, y: 0 },
    registration.transform,
  );
  const tone = matchCodexRepairTone(original, aligned, alignmentMask);
  const paint = paintedCore ?? permission;
  const difference = codexRepairDifference(
    original,
    tone.output,
    compositePermission ?? permission,
    mode === "paint" ? paint : compositePermission,
    compositePermission ?? selection,
  );
  const output = { ...original, data: Buffer.from(original.data) };
  for (let at = 0; at < permission.length; at++) {
    const alpha = difference.opacity[at];
    if (!alpha) continue;
    for (let channel = 0; channel < 3; channel++) {
      const index = at * 4 + channel;
      output.data[index] = Math.round(
        original.data[index] * (1 - alpha) + tone.output.data[index] * alpha,
      );
    }
  }
  const mismatch =
    mode === "paint" && !registration.accepted
      ? { source: original, registered: aligned, paintedMask: paint }
      : undefined;
  return {
    output,
    registration,
    difference,
    tone: tone.curves,
    mismatch,
    framing,
    cropBounds,
  };
}
