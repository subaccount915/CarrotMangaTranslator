import {
  applyConditionalBatchPreview,
  createConditionalBatchPreview,
} from "../../../../shared/conditionalBatchEngine";
import { createConditionalBatchRecipeDraft } from "../../../../shared/conditionalBatchRules";
import type {
  ConditionalBatchPreview,
  ConditionalBatchSchemeDraftV2,
} from "../../../../shared/conditionalBatchRules";
import type {
  ChapterSnapshot,
  LibraryIndex,
} from "../../../../shared/libraryTypes";
import { createPageRevision } from "../../../../shared/pageRevision";
import type { SavePagesBlocksRequest } from "../../../../shared/shareTypes";
import type { GlossaryEntry } from "../../../../shared/workContextTypes";

export type GlossaryApplyPort = {
  getLibrary: () => Promise<LibraryIndex>;
  openChapter: (chapterId: string, workId: string) => Promise<ChapterSnapshot>;
  savePagesBlocksPatch: (request: SavePagesBlocksRequest) => Promise<unknown>;
};
export type GlossaryChapterPreview = {
  chapterId: string;
  title: string;
  preview: ConditionalBatchPreview;
};
export type GlossaryApplyPlan = {
  workId: string;
  scheme: ConditionalBatchSchemeDraftV2;
  chapters: GlossaryChapterPreview[];
};
export const glossaryResultKey = (chapterId: string, key: string): string =>
  JSON.stringify([chapterId, key]);

export async function previewGlossaryApply(
  port: GlossaryApplyPort,
  workId: string,
  before: string,
  after: string,
): Promise<GlossaryApplyPlan> {
  if (!before.trim() || !after.trim() || before === after)
    throw new Error("Invalid replacement");
  const library = await port.getLibrary();
  const work = library.works.find((item) => item.id === workId);
  if (!work) throw new Error("Work not found");
  const scheme = createConditionalBatchRecipeDraft("findReplace", {
    find: before,
    replace: after,
  });
  const chapters: GlossaryChapterPreview[] = [];
  for (const item of work.chapters) {
    const chapter = await port.openChapter(item.id, workId);
    const preview = createConditionalBatchPreview(
      chapter,
      { kind: "chapter" },
      scheme,
    );
    if (preview.results.length)
      chapters.push({ chapterId: item.id, title: item.title, preview });
  }
  return { workId, scheme, chapters };
}

/** Each chapter is committed separately; a conflict stops later chapters. */
export async function applyGlossaryPlan(
  port: GlossaryApplyPort,
  plan: GlossaryApplyPlan,
  selected: ReadonlySet<string>,
  beforeChapter: () => void,
  afterChapter: (chapterId: string) => Promise<void>,
): Promise<{ applied: number; conflicts: number; failedChapter?: string }> {
  let applied = 0;
  let conflicts = 0;
  for (const item of plan.chapters) {
    const excluded = new Set(
      item.preview.results
        .filter(
          (result) =>
            !selected.has(glossaryResultKey(item.chapterId, result.key)),
        )
        .map((result) => result.key),
    );
    if (excluded.size === item.preview.results.length) continue;
    try {
      beforeChapter();
      const chapter = await port.openChapter(item.chapterId, plan.workId);
      const result = applyConditionalBatchPreview(
        chapter,
        plan.scheme,
        item.preview,
        excluded,
      );
      conflicts += result.conflictCount;
      if (!result.dirtyPageIds.length) continue;
      const pages = result.dirtyPageIds.map((id) => {
        const beforePage = chapter.pages.find((page) => page.id === id);
        const afterPage = result.chapter.pages.find((page) => page.id === id);
        if (!beforePage || !afterPage) throw new Error("Page not found");
        return {
          pageId: id,
          expectedRevision: createPageRevision(beforePage),
          blocks: afterPage.blocks,
        };
      });
      beforeChapter();
      await port.savePagesBlocksPatch({
        chapterId: item.chapterId,
        pages,
        saveReason: "manual",
      });
      applied += result.appliedCount;
      await afterChapter(item.chapterId);
    } catch (error) {
      console.error("Glossary apply failed", error);
      return { applied, conflicts, failedChapter: item.title };
    }
  }
  return { applied, conflicts };
}

/** Require direct source evidence or an explicit link for default selection. */
export function defaultGlossarySelection(
  plan: GlossaryApplyPlan,
  entry: GlossaryEntry,
): Set<string> {
  const names = [entry.source, ...(entry.aliases ?? [])]
    .map((name) => name.trim())
    .filter(Boolean);
  return new Set(
    plan.chapters.flatMap((chapter) =>
      chapter.preview.results
        .filter(
          (result) =>
            result.beforeBlock.glossaryEntryIds?.includes(entry.id) ||
            names.some((name) => result.before.sourceText.includes(name)),
        )
        .map((result) => glossaryResultKey(chapter.chapterId, result.key)),
    ),
  );
}
