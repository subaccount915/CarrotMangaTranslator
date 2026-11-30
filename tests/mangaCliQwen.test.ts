import { describe, expect, it } from "vitest";
import { reuseCliReviewRows } from "../src/main/cli/mangaCliReviewReplay";
import { readMangaCliOptions } from "../src/main/cli/translateMangaOptions";
import {
  QWEN_INPAINTING_MODEL,
  QWEN_ABLITERATED_INPAINTING_MODEL,
  resolveInpaintingMaskDetector,
} from "../src/shared/inpaintingSettingsTypes";
import type { ReviewRow } from "../src/shared/reviewTable";

const options = [
  "--input",
  "input.zip",
  "--output-dir",
  "out",
  "--engine",
  "gemma",
  "--model",
  "gemma-local",
];

const original: ReviewRow = {
  chapter_id: "chapter",
  page_id: "page",
  page_index: "0",
  page_name: "001.jpg",
  block_id: "block",
  block_order: "0",
  source_text: "こんにちは。",
  translated_text: "",
  review_status: "",
  review_note: "",
};

describe("CLI inpainting defaults", () => {
  it("defaults to Ballons LaMa Large with hybrid detection on Apple Silicon", () => {
    expect(readMangaCliOptions(options)).toMatchObject(
      process.platform === "darwin" && process.arch === "arm64"
        ? { inpaint: "lama_large_512px", maskDetector: "hybrid" }
        : { inpaint: "flux-klein", maskDetector: "carrot" },
    );
  });

  it("respects CLI model and mask choices", () => {
    expect(
      readMangaCliOptions([...options, "--inpaint", "lama-manga"]),
    ).toMatchObject({ inpaint: "lama-manga", maskDetector: "carrot" });
    expect(
      readMangaCliOptions([...options, "--inpaint", "lama_large_512px"]),
    ).toMatchObject({ inpaint: "lama_large_512px", maskDetector: "hybrid" });
    expect(
      readMangaCliOptions([
        ...options,
        "--inpaint",
        "lama_large_512px",
        "--mask-detector",
        "carrot",
      ]),
    ).toMatchObject({ inpaint: "lama_large_512px", maskDetector: "carrot" });
    expect(
      readMangaCliOptions([...options, "--inpaint", QWEN_INPAINTING_MODEL]),
    ).toMatchObject({ inpaint: QWEN_INPAINTING_MODEL, maskDetector: "hybrid" });
    expect(resolveInpaintingMaskDetector(QWEN_INPAINTING_MODEL, "carrot")).toBe(
      "hybrid",
    );
    expect(
      readMangaCliOptions([
        ...options,
        "--inpaint",
        QWEN_ABLITERATED_INPAINTING_MODEL,
      ]),
    ).toMatchObject({
      inpaint: QWEN_ABLITERATED_INPAINTING_MODEL,
      maskDetector: "hybrid",
    });
    expect(
      resolveInpaintingMaskDetector(
        QWEN_ABLITERATED_INPAINTING_MODEL,
        "carrot",
      ),
    ).toBe("hybrid");
    expect(resolveInpaintingMaskDetector("lama-manga", "ballons-ctd")).toBe(
      "ballons-ctd",
    );
  });

  it("reuses exact translated text with the current IDs and rejects different OCR", () => {
    const previous = {
      ...original,
      block_id: "previous",
      translated_text: "안녕하세요.",
    };
    expect(reuseCliReviewRows([original], [previous])).toEqual([
      { ...original, translated_text: "안녕하세요." },
    ]);
    expect(() =>
      reuseCliReviewRows(
        [original],
        [{ ...previous, source_text: "こんばんは。" }],
      ),
    ).toThrow(/does not match OCR at 001.jpg/);
    expect(() => reuseCliReviewRows([original], [])).toThrow(/has 0 rows/);
  });
});
