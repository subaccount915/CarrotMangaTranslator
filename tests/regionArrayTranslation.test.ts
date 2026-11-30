import { afterEach, expect, it, vi } from "vitest";
import {
  basePipelineOptions,
  cleanupPipelineTempDirs,
  loadPipeline,
  makePage,
} from "./helpers/wholePagePipelineHarness";

afterEach(cleanupPipelineTempDirs);

it("saves a selected-region array as one multiline block without retrying", async () => {
  const sourcePage = makePage("page-source", "004.png");
  const cropPage = makePage("page-crop", "004-region.png", {
    width: 240,
    height: 180,
  });
  const requestTranslation = vi.fn().mockResolvedValue({
    outputText: JSON.stringify({
      item: [
        {
          x1: 20,
          y1: 40,
          x2: 220,
          y2: 100,
          source: "一行目",
          target: "첫 줄",
        },
        {
          x1: 30,
          y1: 110,
          x2: 230,
          y2: 180,
          source: "二行目",
          target: "둘째 줄",
        },
      ],
    }),
    rawResponse: {},
    requestBody: {},
  });
  const { runWholePagePipeline } = await loadPipeline({ requestTranslation });
  const result = await runWholePagePipeline({
    ...basePipelineOptions([cropPage], []),
    regionContext: {
      sourcePage,
      sourcePageIndex: 3,
      cropRect: { x: 50, y: 60, w: 240, h: 180 },
    },
  });

  expect(requestTranslation).toHaveBeenCalledOnce();
  expect(result.pages[0]?.blocks).toHaveLength(1);
  expect(result.pages[0]?.blocks[0]).toMatchObject({
    sourceText: "一行目\n二行目",
    translatedText: "첫 줄\n둘째 줄",
  });
});
