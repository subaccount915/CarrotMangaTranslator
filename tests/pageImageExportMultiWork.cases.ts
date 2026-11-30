import { expect, it, vi, type Mock } from "vitest";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type {
  ChapterSnapshot,
  MangaPage,
  LibraryIndex,
} from "../src/shared/libraryTypes";
import type { IpcContext } from "../src/main/ipc/context";
import type { PageImageExportDependencies } from "../src/main/jobs/pageImageExportPorts";
import type { runPageImageExportJob as Run } from "../src/main/jobs/pageImageExportJobRunner";
import { normalizeMultiWorkSourcePage } from "../src/main/jobs/pageImageExportNaming";
import {
  preflightPageImageExport,
  resolvePageImageExportSelection,
} from "../src/main/jobs/pageImageExportSelection";
type Fixture = {
  makeTempDir: () => Promise<string>;
  makeChapter: (
    id: string,
    title: string,
    pages: MangaPage[],
  ) => ChapterSnapshot;
  makePage: (id: string, name: string) => MangaPage;
  makeLibrary: (chapters: ChapterSnapshot[], title?: string) => LibraryIndex;
  createDeferred: <T>() => {
    promise: Promise<T>;
    resolve: (value: T | PromiseLike<T>) => void;
  };
  makeDependencies: (
    library: LibraryIndex,
    chapters: ChapterSnapshot[],
    overrides: { renderPage?: (page: MangaPage) => Promise<Buffer> },
  ) => {
    dependencies: PageImageExportDependencies;
    writePng: Mock<(path: string, content: Buffer) => Promise<void>>;
  };
  fakePng: (width: number, height: number) => Buffer;
  makeContext: (root: string) => IpcContext;
  runPageImageExportJob: typeof Run;
};
export function registerPageImageExportMultiWorkCases({
  makeTempDir,
  makeChapter,
  makePage,
  makeLibrary,
  createDeferred,
  makeDependencies,
  fakePng,
  makeContext,
  runPageImageExportJob,
}: Fixture) {
  it("only removes the matching root when exporting multiple works", () => {
    const page = { sourceRelativePath: "001-Chapter 11/sub/001.png" };
    expect(
      normalizeMultiWorkSourcePage(page, "Chapter 11", true).sourceRelativePath,
    ).toBe("sub/001.png");
    expect(normalizeMultiWorkSourcePage(page, "Another work", true)).toBe(page);
    expect(normalizeMultiWorkSourcePage(page, "Chapter 11", false)).toBe(page);
    expect(page.sourceRelativePath).toBe("001-Chapter 11/sub/001.png");
  });
  it.each([false, true])(
    "does not repeat a work folder from source paths (interactive=%s)",
    async (interactive) => {
      const outputDir = await makeTempDir();
      const first = makeChapter("chapter-1", "First", [
        {
          ...makePage("a1", "001.png"),
          sourceRelativePath: "001-Chapter 11/001.png",
        },
        {
          ...makePage("a2", "002.png"),
          sourceRelativePath: "001-Chapter 11/extras/002.png",
        },
        { ...makePage("a3", "003.png"), sourceRelativePath: "other/003.png" },
      ]);
      const second = {
        ...makeChapter("chapter-2", "Second", [
          {
            ...makePage("b1", "001.png"),
            sourceRelativePath: "Chapter 12/001.png",
          },
        ]),
        workId: "work-2",
      };
      const library = makeLibrary([first], "Chapter 11");
      const other = makeLibrary([second], "Chapter 12").works[0];
      if (!other) throw new Error("missing other work");
      library.works.push({ ...other, id: "work-2" });
      library.workOrder.push("work-2");
      const harness = makeDependencies(library, [first, second], {});
      if (interactive) {
        harness.dependencies.runtime.fileExists = async () => false;
        harness.dependencies.runtime.resolveFolderConflict = vi.fn(
          async () => ({ action: "cancel" as const }),
        );
      }
      const request = {
        workId: "work-1",
        additionalWorkIds: ["work-2"],
        selections: [
          { chapterId: first.id, mode: "all" as const },
          { chapterId: second.id, mode: "all" as const },
        ],
        outputFormat: "png" as const,
        preserveSourceNames: true,
        destinationMode: "fixed" as const,
      };
      const preview = await preflightPageImageExport(
        request,
        harness.dependencies.repository,
      );
      expect(preview.sampleRelativePath).toBe(join("Chapter 11", "001.png"));
      const result = await runPageImageExportJob({
        context: makeContext(outputDir),
        request,
        outputParentDir: outputDir,
        id: "multi-work-source-root",
        abortController: new AbortController(),
        emit: vi.fn(),
        dependencies: harness.dependencies,
      });
      expect(result.status).toBe("completed");
      expect(await readdir(join(outputDir, "Chapter 11"))).toEqual([
        "001.png",
        "extras",
        "other",
      ]);
      expect(await readdir(join(outputDir, "Chapter 11", "extras"))).toEqual([
        "002.png",
      ]);
      expect(await readdir(join(outputDir, "Chapter 11", "other"))).toEqual([
        "003.png",
      ]);
      expect(await readdir(join(outputDir, "Chapter 12"))).toEqual(["001.png"]);
      if (interactive)
        expect(
          harness.dependencies.runtime.resolveFolderConflict,
        ).not.toHaveBeenCalled();
    },
  );
  it("exports chapters from different works concurrently into separate folders", async () => {
    const outputParentDir = await makeTempDir();
    const first = makeChapter("chapter-1", "Same", [
      makePage("a1", "001.png"),
      makePage("a2", "002.png"),
      makePage("a3", "003.png"),
      makePage("a4", "004.png"),
      makePage("a5", "005.png"),
    ]);
    const second = {
      ...makeChapter("chapter-2", "Same", [
        makePage("b1", "001.png"),
        makePage("b2", "002.png"),
      ]),
      workId: "work-2",
    };
    const library = makeLibrary([first], "Same");
    const other = makeLibrary([second], "Same").works[0];
    if (!other) throw new Error("missing other work");
    library.works.push({
      ...other,
      id: "work-2",
      chapters: other.chapters.map((chapter) => ({
        ...chapter,
        workId: "work-2",
      })),
    });
    library.workOrder.push("work-2");
    const gate = createDeferred<void>();
    const started: string[] = [];
    const harness = makeDependencies(library, [first, second], {
      renderPage: async (page) => {
        started.push(page.id);
        await gate.promise;
        return fakePng(10, 10);
      },
    });
    const request = {
      workId: "work-1",
      additionalWorkIds: ["work-2"],
      selections: [
        { chapterId: first.id, mode: "all" as const },
        { chapterId: second.id, mode: "all" as const },
      ],
      outputFormat: "png" as const,
      preserveSourceNames: true,
    };
    const preflight = await preflightPageImageExport(
      request,
      harness.dependencies.repository,
    );
    expect(preflight).toMatchObject({ chapterCount: 2, pageCount: 7 });
    await expect(
      preflightPageImageExport(
        { ...request, additionalWorkIds: [] },
        harness.dependencies.repository,
      ),
    ).rejects.toThrow();
    await expect(
      preflightPageImageExport(
        { ...request, additionalWorkIds: ["work-2", "work-2"] },
        harness.dependencies.repository,
      ),
    ).rejects.toThrow();
    const originalPage = second.pages[0];
    if (!originalPage) throw new Error("missing page");
    second.pages[0] = { ...originalPage, imagePath: "new-source.png" };
    await expect(
      resolvePageImageExportSelection(
        { ...request, expectedTargets: preflight.targets },
        harness.dependencies.repository,
      ),
    ).rejects.toThrow("사전 점검 후 변경");
    second.pages[0] = originalPage;
    const running = runPageImageExportJob({
      context: makeContext(outputParentDir),
      request: { ...request, expectedTargets: preflight.targets },
      outputParentDir,
      id: "multi-work",
      abortController: new AbortController(),
      emit: vi.fn(),
      dependencies: harness.dependencies,
    });
    await vi.waitFor(() => expect(started).toHaveLength(4));
    expect(started).toEqual(expect.arrayContaining(["a1", "b1", "a2", "b2"]));
    gate.resolve(undefined);
    const result = await running;
    expect(result.status).toBe("completed");
    if (result.status !== "completed") throw new Error("export cancelled");
    expect(await readdir(result.outputDir)).toEqual(["Same", "Same (2)"]);
    expect(harness.writePng).toHaveBeenCalledTimes(7);
    expect(harness.writePng.mock.calls.map(([path]) => path)).toContain(
      join(result.outputDir, preflight.sampleRelativePath),
    );
    expect(
      new Set(harness.writePng.mock.calls.map(([path]) => path)).size,
    ).toBe(7);
  });
}
