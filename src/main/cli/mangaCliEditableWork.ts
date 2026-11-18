import type { ChapterSnapshot } from "../../shared/libraryTypes";
import { exportWorkShareToFile } from "../libraryStore/shareExportWorkflow";
import { createDefaultWorkStyleGuide } from "../libraryStore/workContextFiles";

export function writeMangaEditableWork(
  chapter: ChapterSnapshot,
  outputPath: string,
  signal: AbortSignal,
) {
  const { workId, title, createdAt, updatedAt } = chapter;
  return exportWorkShareToFile(
    {
      workId,
      chapterIds: [chapter.id],
      outputPath,
      includeInpaintMasks: true,
    },
    signal,
    {
      loadWork: async () => ({
        id: workId,
        title,
        chapterOrder: [chapter.id],
        createdAt,
        updatedAt,
      }),
      loadChapter: async () => ({
        ...chapter,
        pages: chapter.pages.map(({ dataUrl: _dataUrl, ...page }) => page),
      }),
      loadStyleGuide: async () => createDefaultWorkStyleGuide(workId),
    },
  );
}
