import type { ChapterSnapshot } from "../../shared/libraryTypes";
import type { ReviewRow } from "../../shared/reviewTable";
import {
  parseMangaArchiveChapterTitle,
  resolveCanonicalTitleBlocks,
} from "./mangaCliChapterTitle";

export async function seedMangaCliTitleTranslations(
  chapter: ChapterSnapshot,
  rows: ReviewRow[],
  translate: (rows: ReviewRow[]) => Promise<ReviewRow[]>,
): Promise<ReviewRow[]> {
  const title = parseMangaArchiveChapterTitle(chapter.title);
  const blocks =
    title &&
    chapter.pages[0] &&
    resolveCanonicalTitleBlocks(chapter.pages[0], title);
  if (!title || !blocks) return rows;
  const inline = blocks.header.sourceText === title.label + title.subtitle;
  const subtitleId = inline ? blocks.header.id : blocks.subtitle?.id;
  const subtitleRow = rows.find((row) => row.block_id === subtitleId);
  const subtitle = subtitleRow
    ? await translateSubtitle(subtitleRow, title.subtitle, translate)
    : "";
  const label = `제${title.number}화`;
  console.log(
    `chapter heading validated: ${title.label}${subtitleRow ? title.subtitle : ""}`,
  );
  return rows.map((row) => {
    if (row.block_id === blocks.header.id)
      return {
        ...row,
        translated_text: inline ? `${label} ${subtitle}` : label,
      };
    if (row.block_id === subtitleId)
      return { ...row, translated_text: subtitle };
    return row;
  });
}

async function translateSubtitle(
  row: ReviewRow,
  source: string,
  translate: Parameters<typeof seedMangaCliTitleTranslations>[2],
) {
  const [result] = await translate([
    { ...row, source_text: source, translated_text: "" },
  ]);
  const subtitle = result?.translated_text.trim().normalize("NFKC");
  if (
    !subtitle ||
    !/[가-힣]/u.test(subtitle) ||
    /[\r\n()<>`]|제\s*\d+\s*화|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(
      subtitle,
    ) ||
    subtitle.length > Math.max(12, source.length * 4)
  )
    throw new Error(`Invalid Korean chapter subtitle for ${row.page_name}.`);
  return subtitle;
}
