import { describe, expect, it, vi } from "vitest";
import { join } from "node:path";
import { planExportChapterFolders } from "../src/main/jobs/pageImageExportFolderPlan";

const chapter = (title: string) => ({
  chapter: { title },
  pages: [{ page: { name: "page.png" } }],
});

describe("export folder conflicts", () => {
  it("asks again if a custom name also exists, then uses the chosen name", async () => {
    const decide = vi
      .fn()
      .mockResolvedValueOnce({ action: "rename", name: "다른 이름" })
      .mockResolvedValueOnce({ action: "rename", name: "최종 이름" });
    const dirs = await planExportChapterFolders({
      outputDir: "/output",
      entries: [chapter("제목")],
      preserveSourceNames: false,
      multiWork: false,
      exists: async (path) =>
        [join("/output", "제목"), join("/output", "다른 이름")].includes(path),
      decide,
    });
    expect(dirs.map(({ chapterDir }) => chapterDir)).toEqual([
      join("/output", "최종 이름"),
    ]);
    expect(decide.mock.calls.map(([conflict]) => conflict.name)).toEqual([
      "제목",
      "다른 이름",
    ]);
  });
  it("can merge two selected folders and distinguishes them from existing folders", async () => {
    const decide = vi.fn().mockResolvedValue({ action: "merge" });
    const dirs = await planExportChapterFolders({
      outputDir: "/output",
      entries: [chapter("같은 제목"), chapter("같은 제목")],
      preserveSourceNames: false,
      multiWork: false,
      exists: async () => false,
      decide,
    });
    expect(dirs.map(({ chapterDir }) => chapterDir)).toEqual([
      join("/output", "같은 제목"),
      join("/output", "같은 제목"),
    ]);
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({ alreadyPlanned: true }),
    );
  });
  it("cancels before any folder plan is applied", async () => {
    await expect(
      planExportChapterFolders({
        outputDir: "/output",
        entries: [chapter("제목")],
        preserveSourceNames: false,
        multiWork: false,
        exists: async () => true,
        decide: async () => ({ action: "cancel" }),
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
