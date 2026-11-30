import { expect, it } from "vitest";
import { cp, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { seedLibrary } from "./helpers/workShareFixtures";
import { mcpAppEnvironment } from "./mcpAppEnvironment.fixture";

it("discovers real work packages and imports only the selected one as a new work", async () => {
  const env = await mcpAppEnvironment({
    createFromPath: () => ({ getSize: () => ({ width: 64, height: 96 }) }),
  });
  try {
    await cp(
      join(process.cwd(), "src", "main", "runtime"),
      join(env.root, "app-runtime"),
      { recursive: true },
    );
    for (const dependency of [
      "yauzl",
      "pend",
      "tar",
      "@isaacs/fs-minipass",
      "chownr",
      "minipass",
      "minizlib",
      "yallist",
    ]) {
      await cp(
        join(process.cwd(), "node_modules", dependency),
        join(env.root, "node_modules", dependency),
        { recursive: true },
      );
    }
    const library = await import("../src/main/library/libraryShareFacade");
    const { listLibrary } =
      await import("../src/main/library/libraryReadFacade");
    const batch = await import("../src/main/ipc/workShareBatch");
    await seedLibrary(env.libraryDir);
    const folder = join(env.root, "packages");
    await mkdir(join(folder, "nested"), { recursive: true });
    await library.exportWorkShareToFile({
      workId: "work-1",
      chapterIds: ["chapter-a"],
      outputPath: join(folder, "first.mgtshare"),
    });
    await library.exportWorkShareToFile({
      workId: "work-1",
      chapterIds: ["chapter-b"],
      outputPath: join(folder, "nested", "second.mgtshare"),
    });
    const preview = await batch.scanWorkShareFolder(
      folder,
      (path, signal) => library.previewWorkShareImport(path, { signal }),
      new AbortController().signal,
    );
    expect(preview.items).toHaveLength(2);
    const selected = preview.items.find(
      (item) => item.source === "nested/second.mgtshare",
    );
    if (!selected?.preview) throw new Error("preview missing");
    const result = await batch.importWorkShareBatchItem(
      preview.batchId,
      selected.itemId,
      (path, p) =>
        library.importWorkShare({
          packagePath: path,
          target: { mode: "new", title: p.workTitle },
          entries: p.chapters.map((c) => ({
            source: "package" as const,
            packageChapterId: c.packageChapterId,
            title: c.title,
          })),
        }),
    );
    const index = await listLibrary();
    expect(index.works).toHaveLength(2);
    expect(result.workId).not.toBe("work-1");
    expect(result.openedChapter?.pages[0]?.blocks[0]?.translatedText).toBe(
      "안녕",
    );
  } finally {
    await env.close();
  }
});
