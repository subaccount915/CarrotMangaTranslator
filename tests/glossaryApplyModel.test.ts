import { describe, expect, it } from "vitest";
import type {
  ChapterSnapshot,
  LibraryIndex,
  MangaPage,
} from "../src/shared/libraryTypes";
import type { SavePagesBlocksRequest } from "../src/shared/shareTypes";
import type { TranslationBlock } from "../src/shared/textTypes";
import { createPageRevision } from "../src/shared/pageRevision";
import {
  applyGlossaryPlan,
  defaultGlossarySelection,
  glossaryResultKey,
  previewGlossaryApply,
  type GlossaryApplyPort,
} from "../src/renderer/src/components/styleGuide/glossaryApplyModel";

function chapter(id: string, text: string): ChapterSnapshot {
  const block = {
    id: "same-block",
    type: "nonsolid",
    bbox: { x: 1, y: 1, w: 20, h: 20 },
    sourceText: "渡",
    translatedText: text,
    confidence: 1,
    sourceDirection: "horizontal",
    renderDirection: "horizontal",
    fontSizePx: 20,
    lineHeight: 1.3,
    textAlign: "center",
    textColor: "#111111",
    backgroundColor: "#ffffff",
    opacity: 1,
  } as TranslationBlock;
  const page = {
    id: "same-page",
    name: "1.png",
    imagePath: "1.png",
    dataUrl: "",
    width: 100,
    height: 100,
    blocks: [block],
    blockOrder: [block.id],
    analysisStatus: "completed",
    createdAt: "a",
    updatedAt: "a",
  } as MangaPage;
  return {
    id,
    workId: "work",
    title: id,
    sourceKind: "images",
    status: "completed",
    pageOrder: [page.id],
    pages: [page],
    createdAt: "a",
    updatedAt: "a",
  };
}
function fixture() {
  const chapters = [chapter("one", "쇼와 쇼"), chapter("two", "쇼핑")];
  const library = {
    workOrder: ["work"],
    works: [
      {
        id: "work",
        title: "work",
        chapterOrder: chapters.map((c) => c.id),
        chapters: chapters.map((c) => ({ ...c, pageCount: 1 })),
        createdAt: "a",
        updatedAt: "a",
      },
    ],
  } as LibraryIndex;
  const saves: SavePagesBlocksRequest[] = [];
  const port: GlossaryApplyPort = {
    getLibrary: async () => library,
    openChapter: async (id) => {
      const found = chapters.find((c) => c.id === id);
      if (!found) throw new Error("Missing chapter");
      return structuredClone(found);
    },
    savePagesBlocksPatch: async (request) => {
      saves.push(request);
    },
  };
  return { port, chapters, saves };
}
function keys(plan: Awaited<ReturnType<typeof previewGlossaryApply>>) {
  return new Set(
    plan.chapters.flatMap((c) =>
      c.preview.results.map((r) => glossaryResultKey(c.chapterId, r.key)),
    ),
  );
}
describe("apply glossary spelling to a work", () => {
  it("searches each chapter, excludes selected candidates, and protects page revisions", async () => {
    const f = fixture();
    const plan = await previewGlossaryApply(f.port, "work", "쇼", "와타루");
    expect(plan.chapters).toHaveLength(2);
    const selected = keys(plan);
    selected.delete(
      glossaryResultKey("two", plan.chapters[1].preview.results[0].key),
    );
    const result = await applyGlossaryPlan(
      f.port,
      plan,
      selected,
      () => {},
      async () => {},
    );
    expect(result).toEqual({ applied: 1, conflicts: 0 });
    expect(f.saves).toHaveLength(1);
    expect(f.saves[0].pages[0].expectedRevision).toBe(
      createPageRevision(f.chapters[0].pages[0]),
    );
    expect(f.saves[0].pages[0].blocks[0].translatedText).toBe(
      "와타루와 와타루",
    );
  });
  it("preselects only candidates backed by the source or a glossary link", async () => {
    const f = fixture();
    f.chapters[1].pages[0].blocks[0].sourceText = "一緒に行こう";
    const plan = await previewGlossaryApply(f.port, "work", "쇼", "와타루");
    const entry = {
      id: "term",
      source: "渡",
      target: "와타루",
      category: "character" as const,
      enabled: true,
      createdAt: "",
      updatedAt: "",
    };
    expect([...defaultGlossarySelection(plan, entry)]).toEqual([
      glossaryResultKey("one", plan.chapters[0].preview.results[0].key),
    ]);
    plan.chapters[1].preview.results[0].beforeBlock.glossaryEntryIds = ["term"];
    expect(defaultGlossarySelection(plan, entry).size).toBe(2);
  });
  it("does not overwrite changed blocks after preview", async () => {
    const f = fixture();
    const plan = await previewGlossaryApply(f.port, "work", "쇼", "와타루");
    f.chapters[0].pages[0].blocks[0].translatedText = "사용자가 수정";
    const result = await applyGlossaryPlan(
      f.port,
      plan,
      keys(plan),
      () => {},
      async () => {},
    );
    expect(result).toEqual({ applied: 1, conflicts: 1 });
    expect(f.saves.map((save) => save.chapterId)).toEqual(["two"]);
  });
  it("reports committed chapters and stops when a later save fails", async () => {
    const f = fixture();
    const plan = await previewGlossaryApply(f.port, "work", "쇼", "와타루");
    const save = f.port.savePagesBlocksPatch;
    f.port.savePagesBlocksPatch = async (request) => {
      if (request.chapterId === "two") throw new Error("conflict");
      return save(request);
    };
    const result = await applyGlossaryPlan(
      f.port,
      plan,
      keys(plan),
      () => {},
      async () => {},
    );
    expect(result).toEqual({ applied: 1, conflicts: 0, failedChapter: "two" });
    expect(f.saves).toHaveLength(1);
  });
});
