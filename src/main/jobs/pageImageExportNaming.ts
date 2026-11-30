import { explicitPageOutputBase } from "../../shared/pageOutputNaming";
import { sanitizeOutputPathSegment } from "../../shared/outputPathSegment";
import { basename, extname, join } from "node:path";
import type { MangaPage } from "../../shared/libraryTypes";
import type { PageImageExportFormat } from "../../shared/pageImageExportTypes";
import { resolveSourceImageFormat } from "../../shared/sourceImageFormat";

export function formatPageImageExportOrder(index: number): string {
  return String(index + 1).padStart(3, "0");
}

export function sanitizeOutputBaseName(value: string): string {
  const raw = basename(value, extname(value)) || "page";
  return sanitizeOutputPathSegment(raw, "page");
}

type ExportChapter = {
  chapter: { title: string };
  pages: { page: Pick<MangaPage, "sourceRelativePath"> }[];
  workIndex?: number;
  workTitle?: string;
};

function reserveFolderName(name: string, used: Set<string>): string {
  let candidate = name;
  let suffix = 2;
  while (used.has(candidate.normalize("NFC").toLowerCase())) {
    candidate = `${name} (${suffix})`;
    suffix += 1;
  }
  used.add(candidate.normalize("NFC").toLowerCase());
  return candidate;
}

export function resolveManualChapterOutputDirs(
  outputDir: string,
  entries: ExportChapter[],
  preserveSourceNames: boolean,
  multiWork: boolean,
): string[] {
  const workNames = new Map<number, string>();
  const usedWorkNames = new Set<string>();
  const usedChapterNames = new Map<number, Set<string>>();
  return entries.map((entry) => {
    const workIndex = entry.workIndex ?? 0;
    if (multiWork && !workNames.has(workIndex)) {
      workNames.set(
        workIndex,
        reserveFolderName(
          sanitizeOutputPathSegment(entry.workTitle ?? "work", "work"),
          usedWorkNames,
        ),
      );
    }
    const workName = workNames.get(workIndex);
    if (multiWork && workName === undefined)
      throw new Error("Missing export work folder");
    const workDir =
      workName === undefined ? outputDir : join(outputDir, workName);
    if (
      preserveSourceNames &&
      entry.pages.every(({ page }) => Boolean(page.sourceRelativePath))
    )
      return workDir;
    const used = usedChapterNames.get(workIndex) ?? new Set<string>();
    usedChapterNames.set(workIndex, used);
    return join(
      workDir,
      reserveFolderName(
        sanitizeOutputPathSegment(entry.chapter.title, "chapter"),
        used,
      ),
    );
  });
}

/** Avoid repeating a work folder already present at the root of its source path. */
export function normalizeMultiWorkSourcePage<
  T extends Pick<MangaPage, "sourceRelativePath">,
>(page: T, workTitle: string | undefined, multiWork: boolean): T {
  if (!multiWork || !workTitle || !page.sourceRelativePath) return page;
  const parts = page.sourceRelativePath
    .replaceAll("\\", "/")
    .split("/")
    .filter(Boolean);
  if (parts.length < 2) return page;
  const sourceFolder = parts[0] ?? "";
  const key = (value: string) =>
    sanitizeOutputPathSegment(value, "folder").normalize("NFC").toLowerCase();
  const titleKey = key(workTitle);
  if (
    key(sourceFolder) !== titleKey &&
    key(sourceFolder.replace(/^\d{3}-/, "")) !== titleKey
  )
    return page;
  return { ...page, sourceRelativePath: parts.slice(1).join("/") };
}

export function resolveManualPageOutputPath({
  outputDir,
  outputFormat,
  page,
  pageIndex,
  preserveSourceNames,
}: {
  outputDir: string;
  outputFormat: PageImageExportFormat | "psd";
  page: MangaPage;
  pageIndex: number;
  preserveSourceNames: boolean;
}): string {
  const sourceName = page.sourceFileName ?? page.name;
  const extension =
    outputFormat === "source"
      ? `.${resolveSourceImageFormat(extname(sourceName)).extension}`
      : outputFormat === "jpeg"
        ? ".jpg"
        : `.${outputFormat}`;
  const explicit = explicitPageOutputBase(page);
  if (explicit !== undefined) return join(outputDir, `${explicit}${extension}`);
  if (!preserveSourceNames) {
    return join(
      outputDir,
      `${formatPageImageExportOrder(pageIndex)}-${sanitizeOutputBaseName(page.name)}${extension}`,
    );
  }
  const relativeSource = (page.sourceRelativePath ?? sourceName).replaceAll(
    "\\",
    "/",
  );
  const segments = relativeSource
    .split("/")
    .filter(Boolean)
    .map((segment, index, all) =>
      index === all.length - 1
        ? sanitizeOutputBaseName(segment)
        : sanitizeOutputPathSegment(segment, "folder"),
    );
  return join(
    outputDir,
    ...segments.slice(0, -1),
    `${segments.at(-1) ?? "page"}${extension}`,
  );
}
