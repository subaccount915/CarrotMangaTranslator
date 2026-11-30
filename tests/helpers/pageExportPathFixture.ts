import { join } from "node:path";
import type { MangaPage } from "../../src/shared/libraryTypes";
import { sanitizeOutputPathSegment } from "../../src/shared/outputPathSegment";
import { resolveManualPageOutputPath } from "../../src/main/jobs/pageImageExportNaming";

export function buildPageImageExportRelativePath({
  chapterTitle,
  pageIndex,
  pageName,
  sourceFileName,
  outputBaseName,
  outputFormat = "source",
}: {
  chapterIndex: number;
  chapterTitle: string;
  pageIndex: number;
  pageName: string;
  sourceFileName?: string;
  outputBaseName?: string;
  outputFormat?: "source" | "png" | "jpeg" | "webp" | "psd";
}): string {
  return resolveManualPageOutputPath({
    outputDir: join(sanitizeOutputPathSegment(chapterTitle, "chapter")),
    page: { name: pageName, sourceFileName, outputBaseName } as MangaPage,
    pageIndex,
    outputFormat,
    preserveSourceNames: false,
  });
}
