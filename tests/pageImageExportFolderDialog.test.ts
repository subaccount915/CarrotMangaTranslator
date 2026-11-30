import { beforeEach, expect, it, vi } from "vitest";
import { join } from "node:path";
import {
  askExportFileConflict,
  askExportFolderConflict,
} from "../src/main/ipc/pageImageExportFolderDialog";

const native = vi.hoisted(() => ({
  showMessageBox: vi.fn(),
  showSaveDialog: vi.fn(),
}));
vi.mock("electron", () => ({ dialog: native }));
const conflict = {
  outputDir: "/output",
  parentDir: "/output/work",
  name: "Chapter",
  alreadyPlanned: false,
};
beforeEach(() => vi.resetAllMocks());
it("accepts a user-entered name and rejects names chosen outside the export location", async () => {
  native.showMessageBox
    .mockResolvedValueOnce({ response: 0 })
    .mockResolvedValueOnce({ response: 0 });
  native.showSaveDialog
    .mockResolvedValueOnce({
      canceled: false,
      filePath: join("/outside", "Name"),
    })
    .mockResolvedValueOnce({
      canceled: false,
      filePath: join("/output", "Name"),
    });
  await expect(askExportFolderConflict(null, conflict)).resolves.toEqual({
    action: "rename",
    name: "Name",
  });
  expect(native.showMessageBox).toHaveBeenCalledTimes(2);
});
it("returns merge or cancel without opening the name dialog", async () => {
  native.showMessageBox
    .mockResolvedValueOnce({ response: 1 })
    .mockResolvedValueOnce({ response: 2 });
  await expect(askExportFolderConflict(null, conflict)).resolves.toEqual({
    action: "merge",
  });
  await expect(askExportFolderConflict(null, conflict)).resolves.toEqual({
    action: "cancel",
  });
  expect(native.showSaveDialog).not.toHaveBeenCalled();
});

it("uses the native save dialog and requires the same folder and image extension", async () => {
  native.showSaveDialog
    .mockResolvedValueOnce({ canceled: false, filePath: "/elsewhere/a.png" })
    .mockResolvedValueOnce({ canceled: false, filePath: "/output/work/a.jpg" })
    .mockResolvedValueOnce({
      canceled: false,
      filePath: "/output/work/new.png",
    });
  native.showMessageBox.mockResolvedValue({ response: 0 });
  await expect(askExportFileConflict(null, "/output/work/a.png")).resolves.toBe(
    "/output/work/new.png",
  );
  expect(native.showSaveDialog.mock.calls[0]?.[0]).toMatchObject({
    defaultPath: "/output/work/a.png",
    properties: ["showOverwriteConfirmation"],
  });
  expect(native.showMessageBox).toHaveBeenCalledTimes(2);
});
it("returns cancellation when the native save dialog is cancelled", async () => {
  native.showSaveDialog.mockResolvedValue({ canceled: true });
  await expect(
    askExportFileConflict(null, "/output/work/a.png"),
  ).resolves.toBeNull();
});
