import { randomUUID } from "node:crypto";
import { readdir, lstat } from "node:fs/promises";
import { join, relative } from "node:path";
import type {
  WorkShareImportPreviewView,
  WorkShareImportResult,
  WorkShareBatchPreview,
} from "../../shared/shareTypes";
import { tMain } from "./localization";

const MAX_PACKAGES = 500;
const MAX_DIRECTORIES = 10000;
const MAX_DEPTH = 32;
type Item = {
  path: string;
  preview: WorkShareImportPreviewView;
  fingerprint: string;
  result?: WorkShareImportResult;
  busy?: boolean;
};
const batches = new Map<
  string,
  { createdAt: number; items: Map<string, Item> }
>();

export async function scanWorkShareFolder(
  root: string,
  previewPackage: (
    path: string,
    signal: AbortSignal,
  ) => Promise<WorkShareImportPreviewView>,
  signal: AbortSignal,
): Promise<WorkShareBatchPreview> {
  const paths = await findPackages(root, signal);
  const items: WorkShareBatchPreview["items"] = [];
  const stored = new Map<string, Item>();
  for (const path of paths) {
    signal.throwIfAborted();
    const itemId = randomUUID();
    const source = relative(root, path).replaceAll("\\", "/");
    try {
      const before = await fingerprint(path);
      const preview = await previewPackage(path, signal);
      if (before !== (await fingerprint(path)))
        throw new Error("Package changed during preview");
      stored.set(itemId, { path, preview, fingerprint: before });
      items.push({
        itemId,
        source,
        preview: {
          workTitle: preview.workTitle,
          chapterCount: preview.chapters.length,
          pageCount: preview.chapters.reduce(
            (total, chapter) => total + chapter.pageCount,
            0,
          ),
        },
      });
    } catch (_error) {
      signal.throwIfAborted();
      items.push({ itemId, source, error: true });
    }
  }
  const batchId = randomUUID();
  pruneBatches(true);
  batches.set(batchId, { createdAt: Date.now(), items: stored });
  return { batchId, items };
}

async function findPackages(
  root: string,
  signal: AbortSignal,
): Promise<string[]> {
  const pending = [{ path: root, depth: 0 }];
  const paths: string[] = [];
  let directories = 0;
  while (pending.length) {
    signal.throwIfAborted();
    const current = pending.pop();
    if (!current) break;
    if (++directories > MAX_DIRECTORIES || current.depth > MAX_DEPTH)
      throw new Error(tMain("shareBatch.scanLimit"));
    const entries = await readdir(current.path, { withFileTypes: true });
    for (const entry of entries) {
      const path = join(current.path, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        pending.push({ path, depth: current.depth + 1 });
        continue;
      }
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".mgtshare"))
        continue;
      paths.push(path);
      if (paths.length > MAX_PACKAGES)
        throw new Error(tMain("shareBatch.packageLimit"));
    }
  }
  return paths.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

async function fingerprint(path: string): Promise<string> {
  const info = await lstat(path, { bigint: true });
  if (!info.isFile()) throw new Error("Not a file");
  return `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}`;
}

export async function importWorkShareBatchItem(
  batchId: string,
  itemId: string,
  execute: (
    path: string,
    preview: WorkShareImportPreviewView,
  ) => Promise<WorkShareImportResult>,
): Promise<WorkShareImportResult> {
  pruneBatches();
  const batch = batches.get(batchId);
  const item = batch?.items.get(itemId);
  if (!item) throw new Error(tMain("shareBatch.expired"));
  if (item.result) return item.result;
  if (item.busy) throw new Error(tMain("shareBatch.busy"));
  item.busy = true;
  try {
    if (item.fingerprint !== (await fingerprint(item.path)))
      throw new Error(tMain("shareBatch.changed"));
    item.result = await execute(item.path, item.preview);
    return item.result;
  } finally {
    item.busy = false;
    if (batch) batch.createdAt = Date.now();
  }
}

function pruneBatches(reserve = false): void {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [id, batch] of batches) {
    if (
      batch.createdAt < cutoff &&
      ![...batch.items.values()].some((item) => item.busy)
    )
      batches.delete(id);
  }
  while (reserve && batches.size >= 20) {
    const removable = [...batches].find(
      ([, batch]) => ![...batch.items.values()].some((item) => item.busy),
    );
    if (!removable) break;
    batches.delete(removable[0]);
  }
}
