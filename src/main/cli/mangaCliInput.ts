import { randomUUID } from "node:crypto";
import { mkdir, realpath, stat } from "node:fs/promises";
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  sep,
} from "node:path";
import type { ChapterSnapshot } from "../../shared/libraryTypes";
import { productionImportImageRuntime } from "../libraryStore/importImageRuntime";
import { materializePageRecord } from "../libraryStore/importPageMaterialize";
import { previewFolder, previewZip } from "../libraryStore/importWorkflow";
import type { ZipArchiveReader } from "../libraryStore/zipSafety";
import { canonicalOutputPath } from "../outputPathActivity";

export async function prepareMangaInput(inputPath: string, outputDir: string) {
  const input = await realpath(inputPath);
  const inputStat = await stat(input);
  if (inputStat.isDirectory()) {
    const offset = relative(input, outputDir);
    if (
      offset !== ".." &&
      !offset.startsWith(`..${sep}`) &&
      !isAbsolute(offset)
    )
      throw new Error("Choose an output directory outside the input folder.");
    const preview = await previewFolder(input);
    if (preview.excludedPages?.length)
      throw new Error(
        `Invalid input images: ${preview.excludedPages.map((page) => page.pageName).join(", ")}`,
      );
    return preview.chapters[0];
  }
  if (inputStat.isFile() && extname(inputPath).toLowerCase() === ".zip")
    return (await previewZip(input)).chapters[0];
  throw new Error("Input must be a ZIP file or a folder containing images.");
}

export async function materializeMangaInput(
  draft: Awaited<ReturnType<typeof prepareMangaInput>>,
  libraryDir: string,
  signal: AbortSignal,
): Promise<ChapterSnapshot> {
  if (!draft.pages.length)
    throw new Error("No supported input images were found.");
  const pagesDir = join(libraryDir, draft.draftId, "pages");
  await mkdir(pagesDir, { recursive: true });
  const readers = new Map<string, ZipArchiveReader>();
  const pages: ChapterSnapshot["pages"] = [];
  try {
    for (const [index, source] of draft.pages.entries()) {
      const record = await materializePageRecord(
        source,
        pagesDir,
        index,
        readers,
        productionImportImageRuntime,
        signal,
      );
      pages.push({ ...record, dataUrl: "" });
    }
  } finally {
    for (const reader of readers.values()) reader.close();
  }
  return {
    id: draft.draftId,
    workId: randomUUID(),
    title: draft.title,
    sourceKind: draft.sourceKind,
    status: "idle",
    pages,
    pageOrder: pages.map((page) => page.id),
    createdAt: pages[0].createdAt,
    updatedAt: pages[0].updatedAt,
  };
}

export async function resolveMangaOutput(outputDir: string): Promise<string> {
  const parent = dirname(outputDir);
  return join(await canonicalOutputPath(parent), basename(outputDir));
}
