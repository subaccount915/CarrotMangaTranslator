import { dialog, type BrowserWindow } from "electron";
import { basename, dirname, extname, join, resolve } from "node:path";
import { pageOutputNameError } from "../../shared/pageOrganization";
import { sanitizeOutputPathSegment } from "../../shared/outputPathSegment";
import type {
  ExportFolderConflict,
  ExportFolderDecision,
} from "../jobs/pageImageExportFolderPlan";
import { tMain } from "./localization";

export async function askExportFolderConflict(
  window: BrowserWindow | null,
  conflict: ExportFolderConflict,
): Promise<ExportFolderDecision> {
  const options: Electron.MessageBoxOptions = {
    type: "question",
    title: tMain("export.folderConflict.title"),
    message: tMain("export.folderConflict.message", { name: conflict.name }),
    detail: tMain(
      conflict.alreadyPlanned
        ? "export.folderConflict.plannedDetail"
        : "export.folderConflict.existingDetail",
    ),
    buttons: [
      tMain("export.folderConflict.rename"),
      tMain("export.folderConflict.merge"),
      tMain("export.folderConflict.cancel"),
    ],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  };
  const answer = window
    ? await dialog.showMessageBox(window, options)
    : await dialog.showMessageBox(options);
  if (answer.response === 1) return { action: "merge" };
  if (answer.response !== 0) return { action: "cancel" };
  return chooseFolderName(window, conflict);
}

async function chooseFolderName(
  window: BrowserWindow | null,
  conflict: ExportFolderConflict,
): Promise<ExportFolderDecision> {
  for (;;) {
    const options: Electron.SaveDialogOptions = {
      title: tMain("export.folderConflict.renameTitle"),
      message: tMain("export.folderConflict.renameHelp"),
      defaultPath: join(
        conflict.outputDir,
        `${conflict.name.slice(0, 76)} (2)`,
      ),
      buttonLabel: tMain("export.folderConflict.useName"),
    };
    const result = window
      ? await dialog.showSaveDialog(window, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { action: "cancel" };
    const name = basename(result.filePath);
    if (
      resolve(dirname(result.filePath)) === resolve(conflict.outputDir) &&
      name === sanitizeOutputPathSegment(name, "folder")
    ) {
      return { action: "rename", name };
    }
    const warning: Electron.MessageBoxOptions = {
      type: "warning",
      message: tMain("export.folderConflict.invalidName"),
      buttons: [tMain("export.folderConflict.ok")],
    };
    if (window) await dialog.showMessageBox(window, warning);
    else await dialog.showMessageBox(warning);
  }
}

export async function askExportFileConflict(
  window: BrowserWindow | null,
  path: string,
): Promise<string | null> {
  for (;;) {
    const options: Electron.SaveDialogOptions = {
      title: tMain("export.folderConflict.fileTitle"),
      message: tMain("export.folderConflict.fileHelp"),
      defaultPath: path,
      properties: ["showOverwriteConfirmation"],
    };
    const result = window
      ? await dialog.showSaveDialog(window, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return null;
    const extension = extname(path);
    const selectedExtension = extname(result.filePath);
    const valid =
      resolve(dirname(result.filePath)) === resolve(dirname(path)) &&
      selectedExtension.toLowerCase() === extension.toLowerCase() &&
      !pageOutputNameError(basename(result.filePath, selectedExtension));
    if (valid) return result.filePath;
    const warning: Electron.MessageBoxOptions = {
      type: "warning",
      message: tMain("export.folderConflict.invalidFile"),
      buttons: [tMain("export.folderConflict.ok")],
    };
    if (window) await dialog.showMessageBox(window, warning);
    else await dialog.showMessageBox(warning);
  }
}
