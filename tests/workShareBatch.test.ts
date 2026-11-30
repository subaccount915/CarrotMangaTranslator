import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, basename } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
  importWorkShareBatchItem,
  scanWorkShareFolder,
} from "../src/main/ipc/workShareBatch";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await rm(root, { recursive: true, force: true });
});
it("finds nested packages, excludes symlinks and safely imports only the chosen work once", async () => {
  const root = await mkdtemp(join(tmpdir(), "share-batch-"));
  roots.push(root);
  await mkdir(join(root, "nested"));
  await writeFile(join(root, "one.mgtshare"), "one");
  await writeFile(join(root, "nested", "two.MGTSHARE"), "two");
  await writeFile(join(root, "nested", "broken.mgtshare"), "bad");
  await writeFile(join(root, "ignore.txt"), "ignore");
  await symlink(root, join(root, "nested", "loop"));
  const scan = await scanWorkShareFolder(
    root,
    async (path) => {
      if (path.includes("broken")) throw new Error("invalid");
      return {
        workTitle: basename(path),
        chapters: [{ packageChapterId: "c1", title: "1", pageCount: 1 }],
      };
    },
    new AbortController().signal,
  );
  expect(scan.items.map((item) => item.source)).toEqual([
    "nested/broken.mgtshare",
    "nested/two.MGTSHARE",
    "one.mgtshare",
  ]);
  expect(scan.items[0]).toMatchObject({ error: true });
  const selected = scan.items[1];
  if (!selected) throw new Error("missing item");
  const execute = vi.fn(async () => ({
    workId: "new-work",
    chapterIds: ["new-chapter"],
  }));
  await expect(
    importWorkShareBatchItem(scan.batchId, selected.itemId, execute),
  ).resolves.toMatchObject({ workId: "new-work" });
  await importWorkShareBatchItem(scan.batchId, selected.itemId, execute);
  expect(execute).toHaveBeenCalledOnce();
  expect(execute).toHaveBeenCalledWith(
    join(root, "nested", "two.MGTSHARE"),
    expect.objectContaining({ workTitle: selected.preview?.workTitle }),
  );
  await expect(
    importWorkShareBatchItem(
      scan.batchId,
      scan.items[0]?.itemId ?? "",
      execute,
    ),
  ).rejects.toThrow();
});
it("does not import a package changed after preview", async () => {
  const root = await mkdtemp(join(tmpdir(), "share-batch-"));
  roots.push(root);
  const file = join(root, "one.mgtshare");
  await writeFile(file, "before");
  const scan = await scanWorkShareFolder(
    root,
    async () => ({
      workTitle: "Work",
      chapters: [{ packageChapterId: "c", title: "1", pageCount: 1 }],
    }),
    new AbortController().signal,
  );
  await writeFile(file, "changed contents");
  const execute = vi.fn();
  await expect(
    importWorkShareBatchItem(
      scan.batchId,
      scan.items[0]?.itemId ?? "",
      execute,
    ),
  ).rejects.toThrow("변경");
  expect(execute).not.toHaveBeenCalled();
});
