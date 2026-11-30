/** @vitest-environment jsdom */
import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { CodexBoundaryPreview } from "../src/shared/inpaintingTypes";
import type { JobState } from "../src/shared/jobTypes";
import { useAppSessionLifecycleEffects } from "../src/renderer/src/app/session/useAppSessionLifecycleEffects";
import { CodexBoundaryDialogHost } from "../src/renderer/src/components/CodexBoundaryDialogHost";
import { StatusDockButton } from "../src/renderer/src/components/StatusDockButton";
import { ToastViewport } from "../src/renderer/src/components/ui/ToastViewport";
import { dismissToast, getToasts } from "../src/renderer/src/lib/toastStore";
import { createTestMangaGatewayStub } from "../src/renderer/src/api/mangaGateway";
import { reduceJobEventBatch } from "../src/renderer/src/hooks/jobEventState";
import { openCodexBoundaryDialog } from "../src/renderer/src/lib/codexBoundaryDialog";
import { appI18n } from "../src/renderer/src/appI18n";

const preview: CodexBoundaryPreview = {
  pageWidth: 800,
  pageHeight: 1200,
  pageName: "008.png",
  kind: "mask-cell",
  focus: { x: 210, y: 650, w: 12, h: 16 },
  context: { x: 184, y: 622, w: 64, h: 72 },
  workArea: { x: 160, y: 500, w: 230, h: 350 },
  sourceUrl: "data:image/png;base64,AAAA",
  registeredUrl: "data:image/png;base64,BBBB",
};
const failure: JobState = {
  id: "failure-with-boundary",
  kind: "inpainting",
  status: "failed",
  detail: "boundary mismatch",
  progressText: "마스크 지우기 실패",
  codexBoundaryPreview: preview,
};
function Harness({ job, onReport }: { job: JobState; onReport: () => void }) {
  useAppSessionLifecycleEffects({
    currentChapter: null,
    jobState: job,
    onJobStart: vi.fn(),
    onPageChange: vi.fn(),
    openErrorReport: onReport,
    refreshLibrary: vi.fn(),
    resetChapterScopedUi: vi.fn(),
    selectedPageId: null,
    setRegionSelection: vi.fn(),
    translationFlowActive: false,
  });
  return (
    <>
      <StatusDockButton
        jobState={job}
        progressSnapshot={null}
        showProgressBar={false}
        statusLines={[]}
        onClear={vi.fn()}
        onCancelJob={vi.fn()}
      />
      <ToastViewport />
      <CodexBoundaryDialogHost />
    </>
  );
}
afterEach(() => {
  cleanup();
  getToasts().forEach((item) => dismissToast(item.id));
  window.localStorage.clear();
});
it("locates the failed comparison from the error toast and the work center after the job changes", async () => {
  window.mangaApi = createTestMangaGatewayStub();
  const openReport = vi.fn();
  const view = render(<Harness job={failure} onReport={openReport} />);
  const alert = screen.getByRole("alert");
  expect(within(alert).getByText(/신고|보고|제보/)).toBeTruthy();
  fireEvent.click(
    within(alert).getByRole("button", { name: "문제 위치 보기" }),
  );
  const dialog = screen.getByRole("dialog", { name: "Codex 지우기 실패 위치" });
  expect(within(dialog).getByText("008.png")).toBeTruthy();
  expect(
    within(dialog).getByText("왼쪽 위 (210, 650) · 12 × 16 px"),
  ).toBeTruthy();
  expect(
    within(dialog).getByText("왼쪽 위 (160, 500) · 230 × 350 px"),
  ).toBeTruthy();
  expect(
    within(dialog).getByRole("img", { name: "원본 경계" }).getAttribute("src"),
  ).toBe(preview.sourceUrl);
  fireEvent.error(
    within(dialog).getByRole("img", { name: "정렬된 Codex 결과" }),
  );
  expect(
    within(dialog).getByText("이미지를 불러오지 못했습니다."),
  ).toBeTruthy();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  view.rerender(
    <Harness
      job={{
        id: "other",
        kind: "inpainting",
        status: "running",
        progressText: "다른 작업",
      }}
      onReport={openReport}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "작업 센터 열기" }));
  fireEvent.click(screen.getByRole("button", { name: "문제 위치 보기" }));
  expect(screen.getByRole("dialog")).toBeTruthy();
  expect(Object.values(window.localStorage).join("")).not.toContain("base64");
  expect(openReport).not.toHaveBeenCalled();
});
it("keeps visual data only on the failed job and clears it for the next execution", () => {
  const running: JobState = {
    ...failure,
    codexBoundaryPreview: undefined,
    status: "running",
  };
  const t = appI18n.getFixedT("ko", "renderer");
  const failed = reduceJobEventBatch(running, [failure], t);
  expect(failed.codexBoundaryPreview).toEqual(preview);
  expect(
    reduceJobEventBatch(failed, [{ ...running, id: "new" }], t)
      .codexBoundaryPreview,
  ).toBeUndefined();
});

const target = {
  id: "rejected-first",
  pageId: "page008",
  chapterId: "chapter02",
};
const exact = {
  ...target,
  pageName: "008.png",
  createdAt: "2026-11-29T10:00:00Z",
  width: 800,
  height: 1200,
  hasPreviousEdits: true,
  hasMaskedRepair: true,
};
it("opens only the failed mask candidate, requires an unlocked target and explicit confirmation, then selects the edited page", async () => {
  const read = vi.fn(async () => ({
    url: "cached",
    width: 800,
    height: 1200,
    revision: "page-v1:1234" as const,
  }));
  const list = vi.fn(async () => [{ ...exact, id: "newer-retry" }, exact]);
  window.mangaApi = createTestMangaGatewayStub({
    getCodexErasureResult: read,
    listCodexErasureResults: list,
  });
  const props = {
    onApply: vi.fn(async () => {}),
    onSelectPage: vi.fn(),
    onOpenChapter: vi.fn(),
  };
  const view = render(
    <CodexBoundaryDialogHost {...props} currentChapterId="different" />,
  );
  act(() => openCodexBoundaryDialog({ ...preview, cachedResult: target }));
  fireEvent.click(await screen.findByRole("button", { name: "해당 화 열기" }));
  expect(list).toHaveBeenCalledWith({
    chapterId: target.chapterId,
    pageId: target.pageId,
  });
  expect(props.onOpenChapter).toHaveBeenCalledWith(target.chapterId);
  expect(read).not.toHaveBeenCalled();
  view.rerender(
    <CodexBoundaryDialogHost
      {...props}
      currentChapterId={target.chapterId}
      lockedPageIds={new Set([target.pageId])}
    />,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "강제 적용 미리보기" }),
  );
  fireEvent.load(await screen.findByRole("img", { name: "008.png" }));
  const blocked = screen.getByRole("button", {
    name: "마스크 안쪽에 강제 적용",
  }) as HTMLButtonElement;
  expect(blocked.disabled).toBe(true);
  expect(
    screen
      .getByRole("radio", { name: "앱 보정본" })
      .getAttribute("aria-checked"),
  ).toBe("true");
  expect(read).toHaveBeenCalledWith({ ...target, variant: "masked" });
  view.rerender(
    <CodexBoundaryDialogHost {...props} currentChapterId={target.chapterId} />,
  );
  await act(async () => {});
  expect(blocked.disabled).toBe(false);
  expect(read).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("radio", { name: "Codex 원본" }));
  expect(blocked.disabled).toBe(true);
  fireEvent.load(await screen.findByRole("img", { name: "008.png" }));
  expect(read).toHaveBeenLastCalledWith({
    ...target,
    variant: "masked-returned",
  });
  expect(blocked.disabled).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "취소" }));
  expect(props.onApply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "강제 적용 미리보기" }));
  fireEvent.click(screen.getByRole("radio", { name: "Codex 원본" }));
  fireEvent.load(await screen.findByRole("img", { name: "008.png" }));
  fireEvent.click(
    screen.getByRole("button", { name: "마스크 안쪽에 강제 적용" }),
  );
  await waitFor(() =>
    expect(props.onApply).toHaveBeenCalledWith({
      ...target,
      variant: "masked-returned",
      expectedRevision: "page-v1:1234",
    }),
  );
  expect(props.onSelectPage).toHaveBeenCalledWith(target.pageId);
  expect(screen.queryByRole("dialog")).toBeNull();
});
it.each([
  [{ ...exact, id: "another-attempt" }],
  [{ ...exact, pageId: "other-page" }],
])(
  "keeps diagnostics read-only without a matching return",
  async (unusable) => {
    const list = vi.fn(async () => [unusable]);
    const read = vi.fn();
    window.mangaApi = createTestMangaGatewayStub({
      listCodexErasureResults: list,
      getCodexErasureResult: read,
    });
    render(
      <CodexBoundaryDialogHost
        currentChapterId={target.chapterId}
        onApply={vi.fn()}
      />,
    );
    await act(async () =>
      openCodexBoundaryDialog({ ...preview, cachedResult: target }),
    );
    expect(list).toHaveBeenCalledOnce();
    expect(
      screen.getByRole("dialog", { name: "Codex 지우기 실패 위치" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "강제 적용 미리보기" }),
    ).toBeNull();
    expect(read).not.toHaveBeenCalled();
  },
);

const wider = { ...exact, id: "wide", rect: { x: 0, y: 1, w: 700, h: 900 } };
const split = { ...exact, rect: { x: 2, y: 30, w: 120, h: 440 } };
it.each([
  ["first", "returned", wider.id],
  ["first with edits", "with-edits", wider.id],
  ["split", "returned", split.id],
])(
  "previews and applies the entire %s return from the same failed operation",
  async (choice, variant, id) => {
    const read = vi.fn(async () => ({
      url: "cached",
      width: 800,
      height: 1200,
      revision: "page-v1:wide" as const,
    }));
    window.mangaApi = createTestMangaGatewayStub({
      listCodexErasureResults: async () => [
        { ...wider, id: "unrelated-newer" },
        split,
        wider,
      ],
      getCodexErasureResult: read,
    });
    const apply = vi.fn(async () => {});
    render(
      <CodexBoundaryDialogHost
        currentChapterId={target.chapterId}
        onApply={apply}
      />,
    );
    act(() =>
      openCodexBoundaryDialog({
        ...preview,
        cachedResult: target,
        initialResult: { ...target, id: wider.id },
      }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "강제 적용 미리보기" }),
    );
    fireEvent.click(
      screen.getByRole("radio", { name: "Codex 반환 이미지 전체" }),
    );
    if (choice === "split") {
      fireEvent.click(
        screen.getByRole("combobox", { name: "저장된 결과 선택" }),
      );
      fireEvent.click(
        screen.getByRole("option", {
          name: "분할 재시도 생성본 · 120 × 440 px",
        }),
      );
    }
    if (variant === "with-edits")
      fireEvent.click(
        screen.getByRole("radio", { name: "이전 이미지 수정 포함" }),
      );
    fireEvent.load(await screen.findByRole("img", { name: "008.png" }));
    expect(read).toHaveBeenLastCalledWith({ ...target, id, variant });
    expect(
      screen.getByText(
        choice === "split"
          ? "반환 영역 (2, 30) · 120 × 440 px"
          : "반환 영역 (0, 1) · 700 × 900 px",
      ),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "반환 이미지 전체 적용" }),
    );
    await waitFor(() =>
      expect(apply).toHaveBeenCalledWith({
        ...target,
        id,
        variant,
        expectedRevision: "page-v1:wide",
      }),
    );
  },
);
it.each([true, false])(
  "supports the whole return when the failed mask is unavailable (raw captured %s)",
  async (exactAvailable) => {
    const fallback = exactAvailable
      ? { ...exact, hasMaskedRepair: false }
      : wider;
    const read = vi.fn(async () => ({
      url: "image",
      width: 800,
      height: 1200,
      revision: "page-v1:raw" as const,
    }));
    window.mangaApi = createTestMangaGatewayStub({
      listCodexErasureResults: async () => [fallback],
      getCodexErasureResult: read,
    });
    render(
      <CodexBoundaryDialogHost
        currentChapterId={target.chapterId}
        onApply={vi.fn()}
      />,
    );
    act(() =>
      openCodexBoundaryDialog({
        ...preview,
        cachedResult: exactAvailable ? target : undefined,
        initialResult: exactAvailable ? undefined : { ...target, id: wider.id },
      }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "강제 적용 미리보기" }),
    );
    expect(
      await screen.findByRole("button", { name: "반환 이미지 전체 적용" }),
    ).toBeTruthy();
    expect(screen.queryByRole("radio", { name: "마스크 안쪽" })).toBeNull();
    expect(read).toHaveBeenCalledWith({
      ...target,
      id: fallback.id,
      variant: "returned",
    });
  },
);

it.each(["diagnostic", "mask preview"])(
  "opens the exact first request from the %s using saved provenance on a historical failure",
  async (route) => {
    const read = vi.fn(async ({ id }: { id: string }) => ({
      url: id,
      width: 800,
      height: 1200,
      revision: "page-v1:first" as const,
    }));
    window.mangaApi = createTestMangaGatewayStub({
      listCodexErasureResults: async () => [
        { ...wider, id: "another", attempt: "initial" },
        { ...split, attempt: "retry", initialResultId: wider.id },
        { ...wider, attempt: "initial" },
      ],
      getCodexErasureResult: read,
    });
    const apply = vi.fn(async () => {});
    render(
      <CodexBoundaryDialogHost
        currentChapterId={target.chapterId}
        onApply={apply}
      />,
    );
    act(() => openCodexBoundaryDialog({ ...preview, cachedResult: target }));
    if (route === "mask preview")
      fireEvent.click(
        await screen.findByRole("button", { name: "강제 적용 미리보기" }),
      );
    fireEvent.click(
      await screen.findByRole("button", { name: "첫 요청본 보기" }),
    );
    const img = await screen.findByRole("img", { name: "008.png" });
    expect(img.getAttribute("src")).toBe(wider.id);
    expect(apply).not.toHaveBeenCalled();
    fireEvent.load(img);
    fireEvent.click(
      screen.getByRole("button", { name: "반환 이미지 전체 적용" }),
    );
    await waitFor(() =>
      expect(apply).toHaveBeenCalledWith({
        ...target,
        id: wider.id,
        variant: "returned",
        expectedRevision: "page-v1:first",
      }),
    );
  },
);
