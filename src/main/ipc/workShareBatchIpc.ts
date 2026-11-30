import { dialog } from "electron";
import { randomUUID } from "node:crypto";
import { workShareBatchIpcContracts } from "../../shared/ipcContracts";
import { runManagedAppOperation } from "../appOperationRegistry";
import {
  getRecentDialogDirectory,
  recentDialogPathKeys,
  rememberRecentDialogDirectory,
} from "../recentDialogPaths";
import type { IpcContext } from "./context";
import type { importWorkShare, previewWorkShareImport } from "../library";
import { trustedHandleContract } from "./trustedIpc";
import {
  importWorkShareBatchItem,
  scanWorkShareFolder,
} from "./workShareBatch";
import { tMain } from "./localization";

export function registerWorkShareBatchIpc(
  context: IpcContext,
  service: {
    importWorkShare: typeof importWorkShare;
    previewWorkShareImport: typeof previewWorkShareImport;
  },
): void {
  trustedHandleContract(
    context,
    workShareBatchIpcContracts.previewWorkShareFolder,
    async () => {
      const options: Electron.OpenDialogOptions = {
        title: tMain("dialogs.openShareFolder"),
        defaultPath: getRecentDialogDirectory(
          context.appPaths.dataRoot,
          recentDialogPathKeys.workShareImport,
        ),
        properties: ["openDirectory"],
      };
      const window = context.getMainWindow();
      const chosen = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options);
      const root = chosen.filePaths[0];
      if (chosen.canceled || !root) return null;
      const preview = await runManagedAppOperation(
        context.operations,
        {
          id: `work-share-folder-preview-${randomUUID()}`,
          kind: "work-share-import",
          resources: [],
          mutatesLibrary: false,
          presentation: { phase: "share-reading", cancellable: true },
        },
        (signal) =>
          scanWorkShareFolder(
            root,
            (path, signal) => service.previewWorkShareImport(path, { signal }),
            signal,
          ),
      );
      rememberRecentDialogDirectory(
        context.appPaths.dataRoot,
        recentDialogPathKeys.workShareImport,
        root,
      );
      return preview;
    },
  );
  trustedHandleContract(
    context,
    workShareBatchIpcContracts.importWorkShareBatchItem,
    async (_event, batchId, itemId) =>
      importWorkShareBatchItem(batchId, itemId, (path, preview) =>
        runManagedAppOperation(
          context.operations,
          {
            id: `work-share-batch-${randomUUID()}`,
            kind: "work-share-import",
            resources: [],
            mutatesLibrary: true,
            presentation: { phase: "share-applying", cancellable: true },
          },
          (signal) =>
            service.importWorkShare(
              {
                packagePath: path,
                target: { mode: "new", title: preview.workTitle },
                entries: preview.chapters.map((chapter) => ({
                  source: "package" as const,
                  packageChapterId: chapter.packageChapterId,
                  title: chapter.title,
                })),
              },
              signal,
            ),
        ),
      ),
  );
}
