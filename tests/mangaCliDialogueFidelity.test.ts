import { expect, it, vi } from "vitest";
import { verifyMangaDialogue } from "../scripts/manga-ocr-fidelity.cjs";
import { buildReviewRows } from "../src/shared/reviewTable";
import { makeChapter } from "./helpers/workShareFixtures";

function rows() {
  const chapter = makeChapter("/work", "chapter", "manga", "page", "block");
  const [row] = buildReviewRows({
    ...chapter,
    pages: chapter.pages.map((page) => ({ ...page, dataUrl: "" })),
  });
  return [
    {
      ...row,
      source_text: "置いていくな。",
      translated_text: "나는 은행에 갔다.",
    },
    { ...row, source_text: "第1話再会。", translated_text: "제1화 재회." },
    { ...row, source_text: "……", translated_text: "미안해!" },
  ];
}

it("repairs an unrelated translation and preserves verified titles and punctuation", async () => {
  const [dialogue, title, punctuation] = rows();
  const request = vi
    .fn()
    .mockResolvedValueOnce('{"wrong":[0]}')
    .mockResolvedValueOnce('{"fixed":{"0":"두고 가지 마."}}')
    .mockResolvedValueOnce('{"wrong":[]}');
  await verifyMangaDialogue(
    [dialogue, title, punctuation],
    new Set([title]),
    request,
  );
  const pair = JSON.parse(request.mock.calls[0][1]);
  expect(pair.pairs).toEqual([
    { id: 0, jp: "置いていくな。", ko: "나는 은행에 갔다." },
  ]);
  expect(dialogue.translated_text).toBe("두고 가지 마.");
  expect(title.translated_text).toBe("제1화 재회.");
  expect(punctuation.translated_text).toBe("……");
});

it("keeps the source when a corrected line still does not pass review", async () => {
  const [dialogue] = rows();
  const request = vi
    .fn()
    .mockResolvedValueOnce('{"wrong":[0]}')
    .mockResolvedValueOnce('{"fixed":{"0":"나는 버스를 탔다."}}')
    .mockResolvedValueOnce('{"wrong":[0]}');
  await verifyMangaDialogue([dialogue], new Set(), request);
  expect(dialogue.translated_text).toBe(dialogue.source_text);
  expect(dialogue.review_status).toBe("needs_review");
});

it("repairs a still-mismatched line on its own after a grouped repair", async () => {
  const [first, second] = rows();
  const request = vi
    .fn()
    .mockResolvedValueOnce('{"wrong":[0,1]}')
    .mockResolvedValueOnce(
      '{"fixed":{"0":"두고 가지 마.","1":"두고 가지 마."}}',
    )
    .mockResolvedValueOnce('{"wrong":[1]}')
    .mockResolvedValueOnce('{"fixed":{"0":"제1화 재회."}}')
    .mockResolvedValueOnce('{"wrong":[]}');
  await verifyMangaDialogue([first, second], new Set(), request);
  expect(first.translated_text).toBe("두고 가지 마.");
  expect(second.translated_text).toBe("제1화 재회.");
  expect(JSON.parse(request.mock.calls[3][1]).targets).toEqual([
    { id: 0, before: first.source_text, target: second.source_text, after: "" },
  ]);
});

it("rejects out-of-range verifier IDs after retry", async () => {
  const [dialogue] = rows();
  const request = vi.fn().mockResolvedValue('{"wrong":[2]}');
  await expect(
    verifyMangaDialogue([dialogue], new Set(), request),
  ).rejects.toThrow(/invalid block IDs/);
  expect(request).toHaveBeenCalledTimes(2);
});
