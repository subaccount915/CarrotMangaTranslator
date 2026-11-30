import { it, expect, vi, type Mock } from "vitest";
import { registerPageImageExportMultiWorkCases } from "./pageImageExportMultiWork.cases";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  ChapterSnapshot,
  MangaPage,
  LibraryIndex,
} from "../src/shared/libraryTypes";
import type { IpcContext } from "../src/main/ipc/context";
import type { PageImageExportDependencies } from "../src/main/jobs/pageImageExportPorts";
import type { runPageImageExportJob as Run } from "../src/main/jobs/pageImageExportJobRunner";
type Fixture = {
  makeTempDir: () => Promise<string>;
  makeChapter: (
    id: string,
    title: string,
    pages: MangaPage[],
  ) => ChapterSnapshot;
  makePage: (id: string, name: string) => MangaPage;
  makeLibrary: (chapters: ChapterSnapshot[], title?: string) => LibraryIndex;
  makeContext: (root: string) => IpcContext;
  makeRasterPng: (
    width: number,
    height: number,
    rgba: [number, number, number, number],
  ) => Buffer;
  makeDependencies: (
    library: LibraryIndex,
    chapters: ChapterSnapshot[],
    overrides: {
      renderPage?: (page: MangaPage) => Promise<Buffer>;
      renderTransparentPage?: () => Promise<Buffer>;
      fileExists?: () => Promise<boolean>;
    },
  ) => {
    dependencies: PageImageExportDependencies;
    writePng: Mock<(path: string, content: Buffer) => Promise<void>>;
  };
  runPageImageExportJob: typeof Run;
};
export function registerPageOrganizationExportCases({
  makeTempDir,
  makeChapter,
  makePage,
  makeDependencies,
  makeLibrary,
  makeRasterPng,
  makeContext,
  runPageImageExportJob,
}: Fixture) {
  registerPageImageExportMultiWorkCases({
    makeTempDir,
    makeChapter,
    makePage,
    makeLibrary,
    makeDependencies,
    makeContext,
    runPageImageExportJob,
    fakePng: (width, height) =>
      makeRasterPng(width, height, [255, 255, 255, 255]),
    createDeferred: <T>() => {
      let resolve!: (value: T | PromiseLike<T>) => void;
      const promise = new Promise<T>((done) => {
        resolve = done;
      });
      return { promise, resolve };
    },
  });
  it("keeps chapters with identical portable names in separate folders", async () => {
    const outputDir = await makeTempDir();
    const chapters = [
      makeChapter("chapter-1", "Same: title", [makePage("page-1", "1.png")]),
      makeChapter("chapter-2", "Same_ title", [makePage("page-2", "1.png")]),
    ];
    const png = makeRasterPng(10, 10, [255, 255, 255, 255]);
    const harness = makeDependencies(makeLibrary(chapters), chapters, {
      renderPage: async () => png,
    });
    await runPageImageExportJob({
      context: makeContext(outputDir),
      request: {
        workId: "work-1",
        selections: chapters.map(({ id }) => ({
          chapterId: id,
          mode: "all" as const,
        })),
        outputFormat: "png",
        preserveSourceNames: false,
        destinationMode: "fixed",
      },
      outputParentDir: outputDir,
      id: "same-chapter-names",
      abortController: new AbortController(),
      emit: vi.fn(),
      dependencies: harness.dependencies,
    });
    expect((await readdir(outputDir)).sort()).toEqual([
      "Same_ title",
      "Same_ title (2)",
    ]);
    for (const folder of ["Same_ title", "Same_ title (2)"]) {
      expect(await readFile(join(outputDir, folder, "001-1.png"))).toEqual(png);
    }
  });
  it.each(["merge", "rename", "cancel"] as const)(
    "handles an existing chapter folder with the %s decision",
    async (decision) => {
      const outputDir = await makeTempDir();
      const existing = join(outputDir, "One");
      await mkdir(existing);
      await writeFile(join(existing, "001-1.png"), "old");
      await writeFile(join(existing, "keep.txt"), "keep");
      const chapter = makeChapter("chapter-1", "One", [
        makePage("page-1", "1.png"),
      ]);
      const png = makeRasterPng(10, 10, [255, 255, 255, 255]);
      const harness = makeDependencies(makeLibrary([chapter]), [chapter], {
        renderPage: async () => png,
      });
      harness.dependencies.runtime.fileExists = async (path) => {
        try {
          await stat(path);
          return true;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
          throw error;
        }
      };
      const resolveFolderConflict = vi.fn(async () =>
        decision === "rename"
          ? { action: "rename" as const, name: "New name" }
          : { action: decision },
      );
      harness.dependencies.runtime.resolveFolderConflict =
        resolveFolderConflict;
      const job = runPageImageExportJob({
        context: makeContext(outputDir),
        request: {
          workId: "work-1",
          selections: [{ chapterId: chapter.id, mode: "all" }],
          outputFormat: "png",
          preserveSourceNames: false,
          destinationMode: "fixed",
          collisionPolicy: "replace",
        },
        outputParentDir: outputDir,
        id: `folder-${decision}`,
        abortController: new AbortController(),
        emit: vi.fn(),
        dependencies: harness.dependencies,
      });
      if (decision === "cancel") {
        await expect(job).rejects.toMatchObject({ name: "AbortError" });
        expect(await readFile(join(existing, "001-1.png"), "utf8")).toBe("old");
        expect(harness.writePng).not.toHaveBeenCalled();
      } else {
        await expect(job).resolves.toMatchObject({ status: "completed" });
        const target = join(
          outputDir,
          decision === "merge" ? "One" : "New name",
          "001-1.png",
        );
        expect(await readFile(target)).toEqual(
          makeRasterPng(10, 10, [255, 255, 255, 255]),
        );
        if (decision === "rename")
          expect(await readFile(join(existing, "001-1.png"), "utf8")).toBe(
            "old",
          );
      }
      expect(await readFile(join(existing, "keep.txt"), "utf8")).toBe("keep");
      expect(resolveFolderConflict).toHaveBeenCalledOnce();
    },
  );

  it.each(["replace", "rename", "cancel"] as const)(
    "uses the system file decision after choosing to continue into a folder: %s",
    async (decision) => {
      const outputDir = await makeTempDir();
      const folder = join(outputDir, "One");
      const original = join(folder, "001-1.png");
      await mkdir(folder);
      await writeFile(original, "old");
      const chapter = makeChapter("chapter-1", "One", [
        makePage("page-1", "1.png"),
      ]);
      const png = makeRasterPng(10, 10, [255, 255, 255, 255]);
      const harness = makeDependencies(makeLibrary([chapter]), [chapter], {
        renderPage: async () => png,
      });
      harness.dependencies.runtime.fileExists = async (path) => {
        try {
          await stat(path);
          return true;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
          throw error;
        }
      };
      harness.dependencies.runtime.resolveFolderConflict = async () => ({
        action: "merge",
      });
      const choose = vi.fn(async () =>
        decision === "cancel"
          ? null
          : decision === "rename"
            ? join(folder, "new.png")
            : original,
      );
      harness.dependencies.runtime.resolveFileConflict = choose;
      const result = runPageImageExportJob({
        context: makeContext(outputDir),
        request: {
          workId: "work-1",
          selections: [{ chapterId: chapter.id, mode: "all" }],
          outputFormat: "png",
          preserveSourceNames: false,
          destinationMode: "fixed",
          collisionPolicy: "skip",
        },
        outputParentDir: outputDir,
        id: "native-file-decision",
        abortController: new AbortController(),
        emit: vi.fn(),
        dependencies: harness.dependencies,
      });
      if (decision === "cancel") {
        await expect(result).rejects.toMatchObject({ name: "AbortError" });
        expect(harness.writePng).not.toHaveBeenCalled();
      } else {
        await expect(result).resolves.toMatchObject({ status: "completed" });
        expect(
          await readFile(
            decision === "rename" ? join(folder, "new.png") : original,
          ),
        ).toEqual(png);
      }
      if (decision !== "replace")
        expect(await readFile(original, "utf8")).toBe("old");
      expect(choose).toHaveBeenCalledExactlyOnceWith(original);
    },
  );

  it("renames an existing preserved source folder once for all its pages", async () => {
    const outputDir = await makeTempDir();
    await mkdir(join(outputDir, "source"));
    await writeFile(join(outputDir, "source", "keep.txt"), "keep");
    const chapter = makeChapter("chapter-1", "One", [
      {
        ...makePage("page-1", "1.png"),
        sourceRelativePath: "source/nested/1.png",
      },
      {
        ...makePage("page-2", "2.png"),
        sourceRelativePath: "source/nested/2.png",
      },
    ]);
    const png = makeRasterPng(10, 10, [255, 255, 255, 255]);
    const harness = makeDependencies(makeLibrary([chapter]), [chapter], {
      renderPage: async () => png,
    });
    harness.dependencies.runtime.fileExists = async (path) => {
      try {
        await stat(path);
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
        throw error;
      }
    };
    const decide = vi.fn(async () => ({
      action: "rename" as const,
      name: "new source",
    }));
    harness.dependencies.runtime.resolveFolderConflict = decide;
    await runPageImageExportJob({
      context: makeContext(outputDir),
      request: {
        workId: "work-1",
        selections: [{ chapterId: chapter.id, mode: "all" }],
        outputFormat: "png",
        preserveSourceNames: true,
        destinationMode: "fixed",
      },
      outputParentDir: outputDir,
      id: "source-folder",
      abortController: new AbortController(),
      emit: vi.fn(),
      dependencies: harness.dependencies,
    });
    expect(decide).toHaveBeenCalledOnce();
    expect(await readdir(join(outputDir, "new source", "nested"))).toEqual([
      "1.png",
      "2.png",
    ]);
    expect(await readFile(join(outputDir, "source", "keep.txt"), "utf8")).toBe(
      "keep",
    );
  });

  it.each([
    { preserveSourceNames: false, ending: " " },
    { preserveSourceNames: false, ending: "." },
    { preserveSourceNames: false, ending: " . " },
    { preserveSourceNames: true, ending: " " },
    { preserveSourceNames: true, ending: "." },
    { preserveSourceNames: true, ending: " . " },
  ])(
    "exports into portable truncated folders: $preserveSourceNames / '$ending' (issue #163)",
    async ({ preserveSourceNames, ending }) => {
      const outputDir = await makeTempDir();
      const safeName = "가".repeat(80 - ending.length);
      const longName = `${safeName}${ending}나머지`;
      const page = {
        ...makePage("page-1", "001.png"),
        sourceFileName: "001.png",
        sourceRelativePath: `${longName}/001.png`,
      };
      const chapter = makeChapter("chapter-1", longName, [page]);
      const png = makeRasterPng(10, 10, [255, 255, 255, 255]);
      const harness = makeDependencies(makeLibrary([chapter]), [chapter], {
        renderPage: async () => png,
      });

      await runPageImageExportJob({
        context: makeContext(outputDir),
        request: {
          workId: "work-1",
          selections: [{ chapterId: chapter.id, mode: "all" }],
          outputFormat: "png",
          preserveSourceNames,
          destinationMode: "fixed",
          collisionPolicy: "replace",
        },
        outputParentDir: outputDir,
        id: "portable-folder-export",
        abortController: new AbortController(),
        emit: vi.fn(),
        dependencies: harness.dependencies,
      });

      const folder = safeName;
      const file = preserveSourceNames ? "001.png" : "001-001.png";
      expect(await readdir(outputDir)).toEqual([folder]);
      expect(await readdir(join(outputDir, folder))).toEqual([file]);
      expect(await readFile(join(outputDir, folder, file))).toEqual(png);
    },
  );

  it.each(["png", "psd"] as const)(
    "uses exact edited names for %s and preserves legacy numbering",
    async (outputFormat) => {
      const outputParentDir = await makeTempDir();
      const chapter = makeChapter("chapter-1", "One", [
        { ...makePage("page-1", "표지.png"), outputBaseName: "표지" },
        makePage("page-2", "2.png"),
      ]);
      const harness = makeDependencies(makeLibrary([chapter]), [chapter], {
        renderPage: async () => makeRasterPng(10, 10, [255, 255, 255, 255]),
        renderTransparentPage: async () => makeRasterPng(10, 10, [0, 0, 0, 0]),
      });
      const result = await runPageImageExportJob({
        context: makeContext(outputParentDir),
        request: {
          workId: "work-1",
          selections: [{ chapterId: chapter.id, mode: "all" }],
          outputFormat,
          preserveSourceNames: false,
        },
        outputParentDir,
        id: "named-export",
        abortController: new AbortController(),
        emit: vi.fn(),
        dependencies: harness.dependencies,
      });
      expect((await readdir(join(result.outputDir, "One"))).sort()).toEqual([
        `002-2.${outputFormat}`,
        `표지.${outputFormat}`,
      ]);
    },
  );

  it("rejects existing exact output names even when overwrite is requested", async () => {
    const outputParentDir = await makeTempDir();
    const chapter = makeChapter("chapter-1", "One", [
      { ...makePage("page-1", "표지.png"), outputBaseName: "표지" },
    ]);
    const harness = makeDependencies(makeLibrary([chapter]), [chapter], {
      fileExists: async () => true,
    });
    await expect(
      runPageImageExportJob({
        context: makeContext(outputParentDir),
        request: {
          workId: "work-1",
          selections: [{ chapterId: chapter.id, mode: "all" }],
          outputFormat: "png",
          collisionPolicy: "replace",
        },
        outputParentDir,
        id: "named-conflict",
        abortController: new AbortController(),
        emit: vi.fn(),
        dependencies: harness.dependencies,
      }),
    ).rejects.toThrow();
    expect(harness.writePng).not.toHaveBeenCalled();
  });
  it("rejects duplicate explicit names before exporting any page", async () => {
    const outputParentDir = await makeTempDir();
    const chapter = makeChapter(
      "chapter-1",
      "One",
      ["a", "b"].map((id) => ({
        ...makePage(id, "same.png"),
        outputBaseName: "same",
      })),
    );
    const harness = makeDependencies(makeLibrary([chapter]), [chapter], {});
    await expect(
      runPageImageExportJob({
        context: makeContext(outputParentDir),
        request: {
          workId: "work-1",
          selections: [{ chapterId: chapter.id, mode: "all" }],
          outputFormat: "png",
        },
        outputParentDir,
        id: "duplicate-name",
        abortController: new AbortController(),
        emit: vi.fn(),
        dependencies: harness.dependencies,
      }),
    ).rejects.toThrow("겹칩니다");
    expect(harness.writePng).not.toHaveBeenCalled();
  });
}
