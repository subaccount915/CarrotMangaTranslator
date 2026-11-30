import { constants } from "node:fs";
import { cp, mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { withLibraryActivityOwner, withLibraryMutation } from "../library/lock";
import type { AppActivityGate } from "../appActivityGate";
import { listLibrary } from "./libraryAccess";
import { readIndexFile } from "./libraryFiles";
import { getLibraryRoot, getWorksRoot } from "./libraryPaths";
import { assertSafeStoreId } from "./libraryStoreIds";
import { runLibraryTransaction } from "./libraryTransaction";
import { stageIndexFile } from "./libraryTransactionFiles";

/** The list and its recoverable copy are published in one library transaction. */
export async function clearLibraryWorks(
  gate: AppActivityGate,
  confirmedIds: readonly string[],
) {
  const id = randomUUID();
  const lease = gate.acquire({
    id,
    category: "operation",
    kind: "clear-library-works",
    mutatesLibrary: true,
    blocksQuit: true,
  });
  try {
    return await withLibraryActivityOwner(id, () =>
      withLibraryMutation(() => clearConfirmedWorks(confirmedIds, id)),
    );
  } finally {
    lease.release();
  }
}

async function clearConfirmedWorks(
  confirmedIds: readonly string[],
  id: string,
) {
  const current = await listLibrary();
  const ids = new Set(confirmedIds);
  if (
    !ids.size ||
    ids.size !== confirmedIds.length ||
    ids.size !== current.works.length ||
    current.works.some((work) => !ids.has(work.id))
  ) {
    throw new Error(
      "작업 목록이 바뀌었습니다. 목록을 확인하고 다시 시도해 주세요.",
    );
  }

  const index = await readIndexFile();
  const snapshot = {
    workOrder: index.workOrder.filter((workId) => ids.has(workId)),
  };
  const archivePath = join(
    getLibraryRoot(),
    `cleared-work-${new Date().toISOString().slice(0, 10)}-${id}`,
  );
  await runLibraryTransaction("clear-library-works", async (transaction) => {
    const { stagingDirectory } =
      await transaction.createPublishedDirectory(archivePath);
    const worksBackup = join(stagingDirectory, "works");
    await mkdir(worksBackup);
    for (const workId of snapshot.workOrder) {
      assertSafeStoreId(workId, "작품 ID가 올바르지 않습니다.");
      await cp(join(getWorksRoot(), workId), join(worksBackup, workId), {
        recursive: true,
        dereference: false,
        verbatimSymlinks: true,
        force: false,
        errorOnExist: true,
        mode: constants.COPYFILE_FICLONE,
      });
    }
    await writeFile(
      join(stagingDirectory, "index.json"),
      JSON.stringify(snapshot, null, 2),
    );
    await writeFile(
      join(stagingDirectory, "README.txt"),
      RECOVERY_INSTRUCTIONS,
    );
    await stageIndexFile(transaction, {
      workOrder: index.workOrder.filter((workId) => !ids.has(workId)),
    });
    for (const workId of snapshot.workOrder) {
      await transaction.retireDirectory(join(getWorksRoot(), workId), {
        required: true,
      });
    }
  });
  return { library: { workOrder: [], works: [] }, archivePath };
}

const RECOVERY_INSTRUCTIONS = `Carrot Manga Translator: recover a cleared work list
Quit Carrot Manga Translator and stop other tools writing to this library.
Keep this folder unchanged and make a separate copy of the current library.
Copy the archived works/<ID> directories into the live library's works/ folder.
Do not overwrite an existing directory with the same ID.
Append the corresponding archived index.json workOrder IDs to the live index.json
workOrder, without removing existing entries or duplicating IDs. Restart the app.
External folders and app settings are not part of this snapshot.
`;
