import { describe, expect, it } from "vitest";
import noticeFixture from "./fixtures/adaptiveRegionGeometry/003-masks.json";
import columnFixture from "./fixtures/adaptiveRegionGeometry/005-masks.json";
import columnBefore from "./fixtures/adaptiveRegionGeometry/005-before.json";
import type { ComicPageDetectionResult } from "../src/main/bubbleLayout/contracts";
import { buildHayaiRegionManifest } from "../src/main/textDetection/hayaiRegionGeometry";

function decode(fixture: typeof noticeFixture): ComicPageDetectionResult {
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
        box: [...detection.box],
        mask: { ...shape, logits },
      } as ComicPageDetectionResult["detections"][number];
    }),
  };
}

function scale(detection: ComicPageDetectionResult, factor: number): void {
  detection.imageWidth *= factor;
  detection.imageHeight *= factor;
  for (const item of detection.detections)
    item.box = item.box.map((value) => value * factor) as typeof item.box;
}

function assertMaskInside(
  detection: ComicPageDetectionResult,
  index: number,
  box: number[],
): void {
  const mask = detection.detections[index].mask;
  if (!mask) throw new Error("Missing test mask");
  for (let i = 0; i < mask.logits.length; i += 1) {
    if (mask.logits[i] < 0) continue;
    const x = (((i % mask.width) + 0.5) * detection.imageWidth) / mask.width;
    const y =
      ((Math.floor(i / mask.width) + 0.5) * detection.imageHeight) /
      mask.height;
    expect(x).toBeGreaterThanOrEqual(box[0]);
    expect(x).toBeLessThan(box[2]);
    expect(y).toBeGreaterThanOrEqual(box[1]);
    expect(y).toBeLessThan(box[3]);
  }
}

describe("detector-supported ownership repair", () => {
  it.each([0.5, 1, 2])(
    "preserves each glyph after repairing a weak borrowed tail at scale %s",
    (factor) => {
      const detection = decode(noticeFixture);
      scale(detection, factor);
      const result = buildHayaiRegionManifest(detection);
      expect(result.dialogueRegions).toHaveLength(7);
      expect(result.diagnostics.dialogueOverlapCuts).toBe(0);
      const notice = result.dialogueRegions[0];
      const dialogue = result.dialogueRegions[1];
      expect(notice.bbox[3]).toBeLessThan(dialogue.bbox[1]);
      assertMaskInside(detection, 8, dialogue.bbox);
      expect(notice.sourceDetectionIds).toEqual(["T026"]);
      expect(dialogue.sourceDetectionIds).toEqual(["T009"]);
    },
  );

  it("does not trim unexplained mask pixels when the neighbouring detector is absent", () => {
    const detection = decode(noticeFixture);
    detection.detections.splice(8, 1);
    const result = buildHayaiRegionManifest(detection);
    expect(result.dialogueRegions[0].bbox[3]).toBeGreaterThan(250);
  });

  it("does not reassign a tail which the subject detector also claims", () => {
    const detection = decode(noticeFixture);
    detection.detections[25].box[3] = 270;
    const result = buildHayaiRegionManifest(detection);
    expect(result.diagnostics.dialogueOverlapCuts).toBe(1);
  });

  it("does not trust a weaker peer to remove the subject's tail", () => {
    const detection = decode(noticeFixture);
    detection.detections[8].score = 0.2;
    const result = buildHayaiRegionManifest(detection);
    expect(result.diagnostics.dialogueOverlapCuts).toBe(1);
  });
});

describe("independent vertical text containers", () => {
  it.each([0.5, 1, 2])(
    "separates two containers while keeping the close pair together at scale %s",
    (factor) => {
      const detection = decode(columnFixture);
      scale(detection, factor);
      const result = buildHayaiRegionManifest(detection);
      expect(result.dialogueRegions).toHaveLength(3);
      const right = result.dialogueRegions[1];
      const left = result.dialogueRegions[2];
      expect(right.sourceDetectionIds).toEqual([
        "T002",
        "T004",
        "T005",
        "T006",
      ]);
      expect(left.sourceDetectionIds).toEqual(["T001", "T004"]);
      expect(left.bbox[2]).toBeLessThan(right.bbox[0]);
      assertMaskInside(detection, 0, left.bbox);
      assertMaskInside(detection, 4, right.bbox);
      assertMaskInside(detection, 5, right.bbox);
      expect(right.recognitionBboxes).toHaveLength(2);
      expect(left.recognitionBboxes).toBeUndefined();
      const boxes = right.recognitionBboxes;
      if (!boxes) throw new Error("Expected right-pair crops");
      expect(boxes[0][0]).toBeGreaterThan(boxes[1][0]);
      assertMaskInside(detection, 4, boxes[0]);
      assertMaskInside(detection, 5, boxes[1]);
      // Even the redundant broad proposal loses no mask support at the split.
      const mask = detection.detections[3].mask;
      if (!mask) throw new Error("Expected composite mask");
      for (let i = 0; i < mask.logits.length; i += 1) {
        if (mask.logits[i] < 0) continue;
        const x =
          (((i % mask.width) + 0.5) * detection.imageWidth) / mask.width;
        const y =
          ((Math.floor(i / mask.width) + 0.5) * detection.imageHeight) /
          mask.height;
        expect(
          [left, right].some(
            ({ bbox: b }) => x >= b[0] && x < b[2] && y >= b[1] && y < b[3],
          ),
        ).toBe(true);
      }
      if (factor === 1) {
        expect(result.dialogueRegions[0]).toEqual(
          columnBefore.dialogueRegions[0],
        );
        expect(result.effectRegions).toEqual(columnBefore.effectRegions);
      }
    },
  );

  it("does not split on whitespace without a nested detector for the close pair", () => {
    const detection = decode(columnFixture);
    detection.detections.splice(1, 1);
    const result = buildHayaiRegionManifest(detection);
    expect(result.dialogueRegions).toHaveLength(2);
    expect(result.dialogueRegions[1].recognitionBboxes).toHaveLength(3);
  });

  it("preserves a common bubble even with a wide internal column gap", () => {
    const detection = decode(columnFixture);
    const source = detection.detections[3];
    detection.detections.push({
      ...source,
      label: "bubble",
      labelId: 0,
      score: 0.99,
    });
    expect(buildHayaiRegionManifest(detection).dialogueRegions).toHaveLength(2);
  });

  it("does not invent columns from a broad proposal without child detectors", () => {
    const detection = decode(columnFixture);
    detection.detections = [detection.detections[3]];
    const result = buildHayaiRegionManifest(detection);
    expect(result.dialogueRegions).toHaveLength(1);
    expect(result.dialogueRegions[0].recognitionBboxes).toBeUndefined();
  });

  it("does not apply Japanese vertical-column order to horizontal children", () => {
    const detection = decode(columnFixture);
    for (const item of detection.detections) {
      const mask = item.mask;
      if (!mask) throw new Error("Missing fixture mask");
      const logits = new Float32Array(mask.logits.length);
      for (let y = 0; y < mask.height; y += 1)
        for (let x = 0; x < mask.width; x += 1)
          logits[x * mask.height + y] = mask.logits[y * mask.width + x];
      item.mask = { width: mask.height, height: mask.width, logits };
      item.box = [item.box[1], item.box[0], item.box[3], item.box[2]];
    }
    [detection.imageWidth, detection.imageHeight] = [
      detection.imageHeight,
      detection.imageWidth,
    ];
    const result = buildHayaiRegionManifest(detection);
    expect(
      result.dialogueRegions.every((region) => !region.recognitionBboxes),
    ).toBe(true);
  });
});

describe("location-independent region evidence", () => {
  it.each([
    {
      fixture: noticeFixture,
      indices: [8, 25],
      dx: -30,
      dy: 20,
      columns: false,
    },
    {
      fixture: columnFixture,
      indices: [0, 1, 3, 4, 5],
      dx: -20,
      dy: 30,
      columns: true,
    },
  ])(
    "uses relative evidence after translating the fixture ($columns columns)",
    ({ fixture, indices, dx, dy, columns }) => {
      const detection = decode(fixture);
      detection.detections = indices.map(
        (index) => detection.detections[index],
      );
      for (const item of detection.detections) {
        const mask = item.mask;
        if (!mask) throw new Error("Missing fixture mask");
        const logits = new Float32Array(mask.logits.length).fill(-1);
        for (let y = 0; y < mask.height; y += 1)
          for (let x = 0; x < mask.width; x += 1) {
            if (
              x + dx < 0 ||
              y + dy < 0 ||
              x + dx >= mask.width ||
              y + dy >= mask.height
            )
              continue;
            logits[(y + dy) * mask.width + x + dx] =
              mask.logits[y * mask.width + x];
          }
        item.mask = { ...mask, logits };
        item.box = item.box.map(
          (value, index) =>
            value +
            (index % 2 === 0
              ? (dx * detection.imageWidth) / mask.width
              : (dy * detection.imageHeight) / mask.height),
        ) as typeof item.box;
      }
      const result = buildHayaiRegionManifest(detection);
      if (columns) {
        expect(result.dialogueRegions).toHaveLength(2);
        expect(result.dialogueRegions[0].recognitionBboxes).toHaveLength(2);
        expect(result.dialogueRegions[1].recognitionBboxes).toBeUndefined();
      } else {
        expect(result.dialogueRegions).toHaveLength(2);
        expect(result.diagnostics.dialogueOverlapCuts).toBe(0);
        expect(result.dialogueRegions[0].bbox[3]).toBeLessThan(
          result.dialogueRegions[1].bbox[1],
        );
        assertMaskInside(detection, 0, result.dialogueRegions[1].bbox);
      }
    },
  );
});

describe("recognition region runtime capacity", () => {
  it.each([8, 9])(
    "preserves all columns without exceeding the manifest contract (%s columns)",
    (count) => {
      const size = 128;
      const columns = Array.from({ length: count }, (_, index) => {
        const logits = new Float32Array(size * size).fill(-1);
        const left = 10 + 10 * index;
        for (let y = 30; y < 80; y += 1)
          for (let x = left; x < left + 6; x += 1) logits[y * size + x] = 1;
        return {
          label: "text" as const,
          labelId: 1 as const,
          score: 0.8,
          box: [left, 30, left + 6, 80] as [number, number, number, number],
          mask: { width: size, height: size, logits },
        };
      });
      const union = new Float32Array(size * size).fill(-1);
      for (const column of columns)
        for (let index = 0; index < union.length; index += 1)
          if (column.mask.logits[index] > 0) union[index] = 1;
      const result = buildHayaiRegionManifest({
        imageWidth: size,
        imageHeight: size,
        detections: [
          {
            label: "text",
            labelId: 1,
            score: 0.9,
            box: [10, 30, 16 + 10 * (count - 1), 80],
            mask: { width: size, height: size, logits: union },
          },
          ...columns,
        ],
      });
      expect(result.dialogueRegions).toHaveLength(1);
      const region = result.dialogueRegions[0];
      expect(region.sourceDetectionIds).toHaveLength(count + 1);
      if (count === 8) expect(region.recognitionBboxes).toHaveLength(8);
      else expect(region.recognitionBboxes).toBeUndefined();
      expect(region.bbox[0]).toBeLessThanOrEqual(10);
      expect(region.bbox[2]).toBeGreaterThanOrEqual(16 + 10 * (count - 1));
    },
  );
});
