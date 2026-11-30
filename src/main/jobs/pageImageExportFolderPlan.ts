import { join } from "node:path";
import type { MangaPage } from "../../shared/libraryTypes";
import { sanitizeOutputPathSegment } from "../../shared/outputPathSegment";
import { normalizeMultiWorkSourcePage } from "./pageImageExportNaming";

export type ExportFolderConflict = {
  name: string;
  parentDir: string;
  outputDir: string;
  alreadyPlanned: boolean;
};
export type ExportFolderDecision =
  | { action: "merge" }
  | { action: "rename"; name: string }
  | { action: "cancel" };

type Entry = {
  chapter: { title: string };
  pages: {
    page: Pick<
      MangaPage,
      "name" | "sourceRelativePath" | "sourceFileName" | "outputBaseName"
    >;
  }[];
  workIndex?: number;
  workTitle?: string;
};

type FolderPlanOptions = {
  outputDir: string;
  entries: Entry[];
  preserveSourceNames: boolean;
  multiWork: boolean;
  exists: (path: string) => Promise<boolean>;
  decide: (conflict: ExportFolderConflict) => Promise<ExportFolderDecision>;
};

export async function planExportChapterFolders({
  outputDir,
  entries,
  preserveSourceNames,
  multiWork,
  exists,
  decide,
}: FolderPlanOptions): Promise<
  { chapterDir: string; pageDirs: string[]; mergedFolders: Set<string> }[]
> {
  const mergedFolders = new Set<string>();
  const reserve = createFolderReservation(
    outputDir,
    exists,
    decide,
    mergedFolders,
  );
  const works = new Map<number, string>();
  const result: {
    chapterDir: string;
    pageDirs: string[];
    mergedFolders: Set<string>;
  }[] = [];
  for (const entry of entries) {
    const workIndex = entry.workIndex ?? 0;
    let workDir = outputDir;
    if (multiWork) {
      const previous = works.get(workIndex);
      workDir =
        previous ??
        (await reserve(
          outputDir,
          sanitizeOutputPathSegment(entry.workTitle ?? "work", "work"),
        ));
      works.set(workIndex, workDir);
    }
    const chapterDir =
      preserveSourceNames &&
      entry.pages.every(({ page }) => Boolean(page.sourceRelativePath))
        ? workDir
        : await reserve(
            workDir,
            sanitizeOutputPathSegment(entry.chapter.title, "chapter"),
          );
    const pageDirs = await planSourceFolders(
      entry,
      chapterDir,
      preserveSourceNames,
      reserve,
      multiWork,
    );
    result.push({ chapterDir, pageDirs, mergedFolders });
  }
  return result;
}

type ReserveFolder = (parentDir: string, name: string) => Promise<string>;
function createFolderReservation(
  outputDir: string,
  exists: FolderPlanOptions["exists"],
  decide: FolderPlanOptions["decide"],
  mergedFolders: Set<string>,
): ReserveFolder {
  const used = new Set<string>();
  const key = (path: string) => path.normalize("NFC").toLowerCase();
  return async (parentDir: string, original: string): Promise<string> => {
    let name = original;
    for (;;) {
      const path = join(parentDir, name);
      const alreadyPlanned = used.has(key(path));
      if (!alreadyPlanned && !(await exists(path))) {
        used.add(key(path));
        return path;
      }
      const decision = await decide({
        name,
        parentDir,
        outputDir,
        alreadyPlanned,
      });
      if (decision.action === "cancel")
        throw new DOMException("Export cancelled", "AbortError");
      if (decision.action === "merge") {
        mergedFolders.add(path);
        used.add(key(path));
        return path;
      }
      if (decision.name !== sanitizeOutputPathSegment(decision.name, "folder"))
        throw new Error("Invalid output folder name");
      name = decision.name;
    }
  };
}

async function planSourceFolders(
  entry: Entry,
  chapterDir: string,
  preserve: boolean,
  reserve: ReserveFolder,
  multiWork: boolean,
): Promise<string[]> {
  const folders = new Map<string, string>();
  const pageDirs: string[] = [];
  for (const { page } of entry.pages) {
    if (!preserve || page.outputBaseName !== undefined) {
      pageDirs.push(chapterDir);
      continue;
    }
    const normalized = normalizeMultiWorkSourcePage(
      page,
      entry.workTitle,
      multiWork,
    );
    const parts = (
      normalized.sourceRelativePath ??
      page.sourceFileName ??
      page.name
    )
      .replaceAll("\\", "/")
      .split("/")
      .filter(Boolean);
    let pageDir = chapterDir;
    let sourcePath = "";
    for (const part of parts.slice(0, -1)) {
      sourcePath += `/${part}`;
      pageDir =
        folders.get(sourcePath) ??
        (await reserve(pageDir, sanitizeOutputPathSegment(part, "folder")));
      folders.set(sourcePath, pageDir);
    }
    pageDirs.push(pageDir);
  }
  return pageDirs;
}
