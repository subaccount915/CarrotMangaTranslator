import { expect, it, vi } from "vitest";
import {
  parseMangaArchiveChapterTitle,
  reconcileMangaCliTitle,
} from "../src/main/cli/mangaCliChapterTitle";
import { seedMangaCliTitleTranslations } from "../src/main/cli/mangaCliTitleTranslation";
import type { AppPaths } from "../src/main/appPaths";
import type { ChapterSnapshot } from "../src/shared/libraryTypes";
import { buildReviewRows } from "../src/shared/reviewTable";
import type { ReviewRow } from "../src/shared/reviewTable";
import { makeChapter } from "./helpers/workShareFixtures";

const name = "Chapter 8_ 徘徊。 Oct 12, 2023";

function chapterWith(sourceText: string): ChapterSnapshot {
  const chapter = makeChapter("/work", "chapter", name, "page", "title");
  const [page] = chapter.pages;
  return {
    ...chapter,
    pages: [
      {
        ...page,
        name: "001.jpg",
        dataUrl: "",
        blocks: [{ ...page.blocks[0], sourceText, translatedText: "" }],
      },
    ],
  };
}

it("requires a matching Japanese subtitle before correcting an OCR chapter number", async () => {
  const title = parseMangaArchiveChapterTitle(name);
  if (!title) throw new Error("Expected the numbered Japanese archive title.");
  expect(title).toEqual({ number: 8, label: "第8話", subtitle: "徘徊。" });
  expect(parseMangaArchiveChapterTitle("Chapter 8_ 2026")).toBeNull();

  const read = async (sourceText: string) => {
    const [page] = chapterWith(sourceText).pages;
    return reconcileMangaCliTitle({
      title,
      page,
      paths: {} as AppPaths,
      allowCtd: false,
      recognize: vi.fn(),
      signal: new AbortController().signal,
    });
  };
  expect((await read("第1話徘徊。")).blocks[0].sourceText).toBe("第8話徘徊。");
  expect((await read("第1話密室。")).blocks[0].sourceText).toBe("第1話密室。");
  expect((await read("English credits")).blocks[0].sourceText).toBe(
    "English credits",
  );
});

it("asks for the subtitle alone and keeps the confirmed chapter number", async () => {
  const chapter = chapterWith("第8話徘徊。");
  const rows = buildReviewRows(chapter);
  const translate = vi.fn(async ([row]: ReviewRow[]) => [
    { ...row, translated_text: "배회." },
  ]);
  const [translated] = await seedMangaCliTitleTranslations(
    chapter,
    rows,
    translate,
  );
  expect(translate).toHaveBeenCalledWith([
    expect.objectContaining({ block_id: "title", source_text: "徘徊。" }),
  ]);
  expect(translated).toMatchObject({
    source_text: "第8話徘徊。",
    translated_text: "제8화 배회.",
  });
});

it("rejects a generated heading with a foreign chapter number or a long dialogue", async () => {
  const chapter = chapterWith("第8話徘徊。");
  const rows = buildReviewRows(chapter);
  for (const output of [
    "제1화 배회.",
    "내가 어제 그때 너한테 그렇게 말한 게 아니잖아.",
  ]) {
    await expect(
      seedMangaCliTitleTranslations(chapter, rows, async ([row]) => [
        { ...row, translated_text: output },
      ]),
    ).rejects.toThrow(/Invalid Korean chapter subtitle/);
  }
});
