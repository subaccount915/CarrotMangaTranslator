import { describe, expect, it } from "vitest";
import before from "./fixtures/titleRegrouping/chapter-title-before.json";
import fixture from "./fixtures/titleRegrouping/chapter-title-masks.json";
import type { ComicPageDetectionResult } from "../src/main/bubbleLayout/contracts";
import { buildHayaiRegionManifest } from "../src/main/textDetection/hayaiRegionGeometry";

function realDetection(): ComicPageDetectionResult {
  return {
    imageWidth: fixture.imageWidth,
    imageHeight: fixture.imageHeight,
    detections: fixture.detections.map((detection) => {
      const { positiveRuns, ...shape } = detection.mask;
      const logits = new Float32Array(shape.width * shape.height).fill(-1);
      for (const [start, length] of positiveRuns)
        logits.fill(1, start, start + length);
      return {
        ...detection,
        mask: { ...shape, logits },
      } as ComicPageDetectionResult["detections"][number];
    }),
  };
}

function moveMask(
  item: ComicPageDetectionResult["detections"][number],
  dx: number,
  dy: number,
): void {
  const mask = item.mask;
  if (!mask) throw new Error("Expected fixture mask");
  const translated = new Float32Array(mask.logits.length).fill(-1);
  for (let y = 0; y < mask.height; y += 1) {
    for (let x = 0; x < mask.width; x += 1) {
      if (
        x + dx >= 0 &&
        x + dx < mask.width &&
        y + dy >= 0 &&
        y + dy < mask.height
      )
        translated[(y + dy) * mask.width + x + dx] =
          mask.logits[y * mask.width + x];
    }
  }
  item.mask = { ...mask, logits: translated };
  item.box = item.box.map(
    (value, index) =>
      value + (index % 2 === 0 ? (dx * 1125) / 288 : (dy * 1600) / 288),
  ) as typeof item.box;
}

describe("uncontained title mask regrouping", () => {
  it("separates a narrow chapter label and rejoins the full horizontal title crop", () => {
    const result = buildHayaiRegionManifest(realDetection());
    expect(result.dialogueRegions).toHaveLength(2);
    expect(result.diagnostics.dialogueTitleRegroups).toBe(1);
    expect(result.dialogueRegions[0].bbox).toEqual([
      112.188, 1000.556, 227.656, 1351.778,
    ]);
    expect(result.dialogueRegions[1].bbox).toEqual([
      108.281, 1353.778, 583.125, 1560.556,
    ]);
    expect(result.dialogueRegions[0].sourceDetectionIds).toEqual([
      "T002",
      "T005",
    ]);
    expect(result.dialogueRegions[1].sourceDetectionIds).toEqual([
      "T002",
      "T005",
      "T006",
    ]);
    expect(result.dialogueRegions[1].recognitionBboxes).toBeUndefined();
    expect(result.effectRegions).toEqual(before.effectRegions);
  });

  it("retains every original text mask pixel in the two corrected crops", () => {
    const detection = realDetection();
    const result = buildHayaiRegionManifest(detection);
    for (const item of detection.detections.filter((d) => d.label === "text")) {
      const mask = item.mask;
      if (!mask) throw new Error("Expected fixture mask");
      for (let i = 0; i < mask.logits.length; i += 1) {
        if (mask.logits[i] < 0) continue;
        const x =
          (((i % mask.width) + 0.5) * detection.imageWidth) / mask.width;
        const y =
          ((Math.floor(i / mask.width) + 0.5) * detection.imageHeight) /
          mask.height;
        expect(
          result.dialogueRegions.some(
            ({ bbox }) =>
              x >= bbox[0] && x <= bbox[2] && y >= bbox[1] && y <= bbox[3],
          ),
        ).toBe(true);
      }
    }
  });
});

describe("title regrouping conservative guards", () => {
  it("keeps the old text regions if the aligned peer is absent", () => {
    const detection = realDetection();
    detection.detections[5].label = "onomatopoeia";
    detection.detections[5].labelId = 3;
    const result = buildHayaiRegionManifest(detection);
    expect(result.diagnostics.dialogueTitleRegroups).toBeUndefined();
    expect(result.dialogueRegions[0].bbox).toEqual([
      108.281, 1000.556, 286.25, 1521.667,
    ]);
  });

  it("does not cut through a mask-supported connection", () => {
    const detection = realDetection();
    for (const index of [1, 4]) {
      const mask = detection.detections[index].mask;
      if (!mask) throw new Error("Expected fixture mask");
      mask.logits[243 * mask.width + 46] = 1;
    }
    const result = buildHayaiRegionManifest(detection);
    expect(result.diagnostics.dialogueTitleRegroups).toBeUndefined();
    expect(result.dialogueRegions).toHaveLength(2);
  });

  it("abstains when two peers compete for the same title glyph", () => {
    const detection = realDetection();
    const peer = structuredClone(detection.detections[5]);
    for (const item of detection.detections.filter((d) => d.label === "text"))
      moveMask(item, 80, 0);
    // Shift the original peer to the left of the relocated glyph. Either peer
    // is valid alone; with both present there is no unique regrouping.
    moveMask(peer, -50, 0);
    detection.detections.push(peer);
    expect(
      buildHayaiRegionManifest(detection).diagnostics.dialogueTitleRegroups,
    ).toBeUndefined();
  });

  it("is invariant to text location on the page", () => {
    const detection = realDetection();
    detection.detections = detection.detections.filter(
      (d) => d.label === "text",
    );
    for (const item of detection.detections) moveMask(item, 80, -100);
    const result = buildHayaiRegionManifest(detection);
    expect(result.diagnostics.dialogueTitleRegroups).toBe(1);
    expect(result.dialogueRegions).toHaveLength(2);
  });

  it.each([0.5, 1, 2])(
    "detects the same topology at image scale %s",
    (scale) => {
      const detection = realDetection();
      detection.imageWidth *= scale;
      detection.imageHeight *= scale;
      for (const item of detection.detections)
        item.box = item.box.map((v) => v * scale) as typeof item.box;
      const result = buildHayaiRegionManifest(detection);
      expect(result.diagnostics.dialogueTitleRegroups).toBe(1);
      expect(result.dialogueRegions).toHaveLength(2);
      expect(result.dialogueRegions[1].recognitionBboxes).toBeUndefined();
      expect(result.dialogueRegions[0].bbox[3]).toBeLessThanOrEqual(
        result.dialogueRegions[1].bbox[1],
      );
    },
  );

  it("keeps a title inside its own balloon unchanged", () => {
    const detection = realDetection();
    const logits = new Float32Array(288 * 288).fill(-1);
    for (let y = 175; y < 280; y += 1)
      for (let x = 25; x < 75; x += 1) logits[y * 288 + x] = 1;
    detection.detections.push({
      label: "bubble",
      labelId: 0,
      box: [90, 970, 300, 1560],
      score: 0.99,
      mask: { width: 288, height: 288, logits },
    });
    expect(
      buildHayaiRegionManifest(detection).diagnostics.dialogueTitleRegroups,
    ).toBeUndefined();
  });
});
