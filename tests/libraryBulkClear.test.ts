import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const paths = vi.hoisted(() => ({ libraryDir: "" }));
vi.mock("../src/main/appPaths", () => ({ getAppPaths: () => paths }));

import { AppActivityGate } from "../src/main/appActivityGate";
import { clearLibraryWorks } from "../src/main/libraryStore/libraryBulkClear";
import {
  readIndexFile,
  writeIndexFile,
  writeWorkFile,
} from "../src/main/libraryStore/libraryFiles";
import { setLibraryTransactionCrashInjectorForTests } from "../src/main/libraryStore/libraryTransaction";

const WORK = "11111111-1111-4111-8111-111111111111";
const NEW_WORK = "22222222-2222-4222-8222-222222222222";
let root: string;
let gate: AppActivityGate;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "mgt-bulk-clear-"));
  paths.libraryDir = join(root, "library");
  gate = new AppActivityGate();
  await mkdir(join(paths.libraryDir, "works"), { recursive: true });
  await addWork(WORK);
  await writeIndexFile({ workOrder: [WORK] });
  await writeFile(join(root, "external-original"), "source");
  await writeFile(join(root, "settings.json"), "settings");
  await writeFile(join(paths.libraryDir, "existing-backup"), "backup");
});

afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

async function addWork(id: string) {
  await mkdir(join(paths.libraryDir, "works", id), { recursive: true });
  await writeWorkFile({
    id,
    title: id,
    chapterOrder: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  });
  await writeFile(
    join(paths.libraryDir, "works", id, "image.data"),
    "managed image",
  );
}

describe("clear all workspace works", () => {
  it("archives managed data, clears only the active list, and leaves adjacent data alone", async () => {
    const { archivePath, library } = await clearLibraryWorks(gate, [WORK]);
    expect(library.works).toEqual([]);
    expect((await readIndexFile()).workOrder).toEqual([]);
    expect(
      JSON.parse(await readFile(join(archivePath, "index.json"), "utf8")),
    ).toEqual({ workOrder: [WORK] });
    expect(
      await readFile(join(archivePath, "works", WORK, "image.data"), "utf8"),
    ).toBe("managed image");
    expect(await readdir(join(paths.libraryDir, "works"))).toEqual([]);
    expect(await readFile(join(root, "external-original"), "utf8")).toBe(
      "source",
    );
    expect(await readFile(join(root, "settings.json"), "utf8")).toBe(
      "settings",
    );
    expect(
      await readFile(join(paths.libraryDir, "existing-backup"), "utf8"),
    ).toBe("backup");
    await expect(clearLibraryWorks(gate, [WORK])).rejects.toThrow(
      "작업 목록이 바뀌었습니다",
    );
  });

  it("rejects a stale list and blocks an active job", async () => {
    const active = gate.acquire({
      id: "active-job",
      kind: "translation",
      category: "job",
      resources: [],
      mutatesLibrary: true,
      blocksQuit: true,
    });
    await expect(clearLibraryWorks(gate, [WORK])).rejects.toThrow();
    active.release();
    await addWork(NEW_WORK);
    await writeIndexFile({ workOrder: [WORK, NEW_WORK] });
    await expect(clearLibraryWorks(gate, [WORK])).rejects.toThrow(
      "작업 목록이 바뀌었습니다",
    );
    expect((await readIndexFile()).workOrder).toEqual([WORK, NEW_WORK]);
  });

  it.skipIf(process.platform === "win32")(
    "fails safely for symlinks without touching their target",
    async () => {
      await symlink(
        join(root, "external-original"),
        join(paths.libraryDir, "works", WORK, "linked"),
      );
      await expect(clearLibraryWorks(gate, [WORK])).rejects.toThrow(/symlink/);
      expect((await readIndexFile()).workOrder).toEqual([WORK]);
      expect(await readFile(join(root, "external-original"), "utf8")).toBe(
        "source",
      );
    },
  );

  it("rolls back the archive and work retirement when commit fails", async () => {
    const undo = setLibraryTransactionCrashInjectorForTests((point) => {
      if (point === "before-commit-point")
        throw new Error("simulated commit failure");
    });
    try {
      await expect(clearLibraryWorks(gate, [WORK])).rejects.toThrow(
        "simulated commit failure",
      );
      expect((await readIndexFile()).workOrder).toEqual([WORK]);
      expect(
        await readFile(
          join(paths.libraryDir, "works", WORK, "image.data"),
          "utf8",
        ),
      ).toBe("managed image");
      expect(
        (await readdir(paths.libraryDir)).filter((name) =>
          name.startsWith("cleared-work-"),
        ),
      ).toEqual([]);
    } finally {
      undo();
    }
  });
});
