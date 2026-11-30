/** @vitest-environment jsdom */
import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { CodexErasureResultSummary } from "../src/shared/codexErasureResults";
import { createTestMangaGatewayStub } from "../src/renderer/src/api/mangaGateway";
import { CodexErasureResultsModal } from "../src/renderer/src/components/CodexErasureResultsModal";
import { StatusDockButton } from "../src/renderer/src/components/StatusDockButton";

const entry: CodexErasureResultSummary = {
  chapterId: "chapter",
  pageId: "page",
  id: "first",
  pageName: "003.png",
  createdAt: "2026-11-29T08:00:00Z",
  hasPreviousEdits: true,
  width: 16,
  height: 16,
};
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});
function openResult(onApply: () => Promise<void>) {
  render(
    <StatusDockButton
      chapterId="chapter"
      onApplyCodexErasureResult={onApply}
      jobState={{
        id: "",
        kind: "inpainting",
        status: "idle",
        progressText: "",
      }}
      progressSnapshot={null}
      showProgressBar={false}
      statusLines={[]}
      onCancelJob={vi.fn()}
      onClear={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "작업 센터 열기" }));
  fireEvent.click(screen.getByRole("button", { name: "Codex 지우기 결과" }));
}
it("replaces the page with the loaded variant and its own revision, including equivalent image URLs", async () => {
  window.mangaApi = createTestMangaGatewayStub({
    listCodexErasureResults: async () => [entry],
    getCodexErasureResult: async ({ variant }) => ({
      url: "data:image/png;base64,AA==",
      width: 16,
      height: 16,
      revision: `page-v1:${variant}`,
    }),
  });
  const apply = vi.fn(async () => {});
  openResult(apply);
  fireEvent.load(await screen.findByRole("img", { name: "003.png" }));
  fireEvent.click(screen.getByRole("radio", { name: "이전 이미지 수정 포함" }));
  const confirm = screen.getByRole("button", {
    name: "이 이미지로 교체",
  }) as HTMLButtonElement;
  expect(confirm.disabled).toBe(true);
  fireEvent.load(await screen.findByRole("img", { name: "003.png" }));
  await waitFor(() => expect(confirm.disabled).toBe(false));
  fireEvent.click(confirm);
  await waitFor(() =>
    expect(apply).toHaveBeenCalledWith({
      chapterId: "chapter",
      pageId: "page",
      id: "first",
      variant: "with-edits",
      expectedRevision: "page-v1:with-edits",
    }),
  );
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("keeps a rejected apply in the editor and allows cancel without committing another result", async () => {
  window.mangaApi = createTestMangaGatewayStub({
    listCodexErasureResults: async () => [entry],
    getCodexErasureResult: async () => ({
      url: "cached",
      width: 16,
      height: 16,
      revision: "page-v1:first",
    }),
  });
  const apply = vi.fn(async () => {
    throw new Error("[PAGE_SAVE_CONFLICT] changed on disk");
  });
  openResult(apply);
  fireEvent.load(await screen.findByRole("img", { name: "003.png" }));
  fireEvent.click(screen.getByRole("button", { name: "이 이미지로 교체" }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "페이지 저장 충돌",
  );
  fireEvent.click(screen.getByRole("button", { name: "취소" }));
  expect(apply).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("shows returns from a job that finishes while the empty results dialog is open", async () => {
  const list = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([entry]);
  window.mangaApi = createTestMangaGatewayStub({
    listCodexErasureResults: list,
    getCodexErasureResult: async () => ({
      url: "cached",
      width: 16,
      height: 16,
      revision: "page-v1:first",
    }),
  });
  const props = { chapterId: "chapter", onApply: vi.fn(), onClose: vi.fn() };
  const view = render(<CodexErasureResultsModal {...props} running />);
  await screen.findByText("현재 화에 저장된 Codex 지우기 결과가 없습니다.");
  view.rerender(<CodexErasureResultsModal {...props} running={false} />);
  await screen.findByRole("img", { name: "003.png" });
  expect(list).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("radio", { name: "이전 이미지 수정 포함" }));
  view.rerender(<CodexErasureResultsModal {...props} running />);
  await waitFor(() => expect(list).toHaveBeenCalledTimes(3));
  expect(
    screen
      .getByRole("radio", { name: "이전 이미지 수정 포함" })
      .getAttribute("aria-checked"),
  ).toBe("true");
});

it.each([
  ["앱 보정본", "masked"],
  ["Codex 원본", "masked-returned"],
])(
  "reopens the saved %s variant from the regular work center",
  async (label, variant) => {
    const read = vi.fn(async () => ({
      url: "masked",
      width: 16,
      height: 16,
      revision: "page-v1:reopened" as const,
    }));
    window.mangaApi = createTestMangaGatewayStub({
      listCodexErasureResults: async () => [
        { ...entry, hasMaskedRepair: true },
      ],
      getCodexErasureResult: read,
    });
    const apply = vi.fn(async () => {});
    openResult(apply);
    fireEvent.click(await screen.findByRole("radio", { name: "마스크 안쪽" }));
    fireEvent.click(screen.getByRole("radio", { name: label }));
    fireEvent.load(await screen.findByRole("img", { name: "003.png" }));
    fireEvent.click(screen.getByRole("button", { name: "이 이미지로 교체" }));
    await waitFor(() =>
      expect(apply).toHaveBeenCalledWith({
        id: entry.id,
        pageId: entry.pageId,
        chapterId: entry.chapterId,
        variant,
        expectedRevision: "page-v1:reopened",
      }),
    );
  },
);

it("allows a previously decoded unchanged version after switching away and immediately back, while rejecting an old revision", async () => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let revision: `page-v1:${string}` = "page-v1:first";
  let reads = 0;
  window.mangaApi = createTestMangaGatewayStub({
    listCodexErasureResults: async () => [entry],
    getCodexErasureResult: async ({ variant }) => {
      reads++;
      if (variant === "with-edits") await pending;
      return { width: 16, height: 16, url: "same", revision };
    },
  });
  openResult(vi.fn(async () => {}));
  fireEvent.load(await screen.findByRole("img", { name: "003.png" }));
  const confirm = screen.getByRole("button", {
    name: "이 이미지로 교체",
  }) as HTMLButtonElement;
  const flip = () => {
    fireEvent.click(
      screen.getByRole("radio", { name: "이전 이미지 수정 포함" }),
    );
    fireEvent.click(screen.getByRole("radio", { name: "Codex 원본" }));
  };
  flip();
  await waitFor(() => expect(confirm.disabled).toBe(false));
  expect(reads).toBe(3);
  revision = "page-v1:changed";
  flip();
  await waitFor(() => expect(reads).toBe(5));
  expect(confirm.disabled).toBe(true);
  fireEvent.load(await screen.findByRole("img", { name: "003.png" }));
  expect(confirm.disabled).toBe(false);
  release();
});

it("opens the linked first request from a saved retry in one click and uses its loaded revision", async () => {
  const retry = {
    ...entry,
    id: "retry",
    attempt: "retry" as const,
    initialResultId: entry.id,
  };
  window.mangaApi = createTestMangaGatewayStub({
    listCodexErasureResults: async () => [
      retry,
      { ...entry, id: "other", attempt: "initial" },
      { ...entry, attempt: "initial" },
    ],
    getCodexErasureResult: async ({ id }) => ({
      width: 16,
      height: 16,
      url: id,
      revision: `page-v1:${id}`,
    }),
  });
  const apply = vi.fn(async () => {});
  openResult(apply);
  fireEvent.click(
    await screen.findByRole("button", { name: "첫 요청본 보기" }),
  );
  const img = await screen.findByRole("img", { name: entry.pageName });
  expect(img.getAttribute("src")).toBe(entry.id);
  expect(screen.getByRole("combobox").textContent).toContain("첫 요청본");
  expect(apply).not.toHaveBeenCalled();
  fireEvent.load(img);
  fireEvent.click(screen.getByRole("button", { name: "이 이미지로 교체" }));
  await waitFor(() =>
    expect(apply).toHaveBeenCalledWith({
      id: entry.id,
      chapterId: entry.chapterId,
      pageId: entry.pageId,
      variant: "returned",
      expectedRevision: "page-v1:first",
    }),
  );
});

it("does not use an unrelated or missing initial receipt", async () => {
  window.mangaApi = createTestMangaGatewayStub({
    listCodexErasureResults: async () => [
      { ...entry, id: "retry", attempt: "retry", initialResultId: entry.id },
      { ...entry, pageId: "different-page", attempt: "initial" },
    ],
    getCodexErasureResult: async () => ({
      width: 16,
      height: 16,
      url: "retry",
      revision: "page-v1:retry",
    }),
  });
  openResult(vi.fn());
  await screen.findByRole("img", { name: entry.pageName });
  expect(screen.queryByRole("button", { name: "첫 요청본 보기" })).toBeNull();
});

it.each(["Codex 반환 이미지 전체", "마스크 안쪽"])(
  "requires the restored preview before applying %s",
  async (scope) => {
    const read = vi.fn(
      async ({
        variant,
        previewRedaction,
      }: Parameters<typeof window.mangaApi.getCodexErasureResult>[0]) => ({
        width: 16,
        height: 16,
        url: previewRedaction ?? variant,
        revision: `page-v1:${previewRedaction ?? variant}` as const,
      }),
    );
    window.mangaApi = createTestMangaGatewayStub({
      listCodexErasureResults: async () => [
        { ...entry, hasMaskedRepair: true, hasUnrestoredPreview: true },
      ],
      getCodexErasureResult: read,
    });
    const apply = vi.fn(async () => {});
    openResult(apply);
    fireEvent.click(await screen.findByRole("radio", { name: scope }));
    const findImage = () => screen.findByRole("img", { name: entry.pageName });
    const restored = screen.getByRole("radio", { name: "가린 부분 복구" });
    expect(restored.getAttribute("aria-checked")).toBe("true");
    const original = await findImage();
    const variant = original.getAttribute("src");
    fireEvent.load(original);
    const confirm = screen.getByRole("button", { name: "이 이미지로 교체" });
    fireEvent.click(screen.getByRole("radio", { name: "복구 전 보기" }));
    const comparison = await findImage();
    expect(comparison.getAttribute("src")).toBe("unrestored");
    fireEvent.load(comparison);
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(confirm);
    expect(apply).not.toHaveBeenCalled();

    fireEvent.click(restored);
    const result = await findImage();
    expect(result.getAttribute("src")).toBe(variant);
    fireEvent.load(result);
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(apply).toHaveBeenCalledWith({
        chapterId: entry.chapterId,
        pageId: entry.pageId,
        id: entry.id,
        variant,
        expectedRevision: `page-v1:${variant}`,
      }),
    );
  },
);

it("returns to restored pixels when switching from an unaltered retry preview to its first request", async () => {
  const first = {
    ...entry,
    attempt: "initial" as const,
    hasUnrestoredPreview: true,
  };
  const retry = {
    ...entry,
    id: "retry",
    initialResultId: first.id,
    attempt: "retry" as const,
    hasUnrestoredPreview: true,
  };
  const read = vi.fn(
    async ({
      id,
      previewRedaction,
    }: Parameters<typeof window.mangaApi.getCodexErasureResult>[0]) => ({
      width: 16,
      height: 16,
      url: `${id}-${previewRedaction ?? "restored"}`,
      revision: "page-v1:test" as const,
    }),
  );
  window.mangaApi = createTestMangaGatewayStub({
    listCodexErasureResults: async () => [retry, first],
    getCodexErasureResult: read,
  });
  openResult(vi.fn());
  fireEvent.click(await screen.findByRole("radio", { name: "복구 전 보기" }));
  expect((await screen.findByRole("img")).getAttribute("src")).toBe(
    "retry-unrestored",
  );
  fireEvent.click(screen.getByRole("button", { name: "첫 요청본 보기" }));
  expect((await screen.findByRole("img")).getAttribute("src")).toBe(
    "first-restored",
  );
  expect(
    screen
      .getByRole("radio", { name: "가린 부분 복구" })
      .getAttribute("aria-checked"),
  ).toBe("true");
});

it("omits the comparison when the cached result has no saved redaction preview", async () => {
  window.mangaApi = createTestMangaGatewayStub({
    listCodexErasureResults: async () => [entry],
    getCodexErasureResult: async () => ({
      width: 16,
      height: 16,
      url: "restored",
      revision: "page-v1:test",
    }),
  });
  openResult(vi.fn());
  expect((await screen.findByRole("img")).getAttribute("src")).toBe("restored");
  expect(screen.queryByRole("radio", { name: "복구 전 보기" })).toBeNull();
});
