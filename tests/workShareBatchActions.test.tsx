/** @vitest-environment jsdom */
import React from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useWorkShareBatchActions } from "../src/renderer/src/hooks/useWorkShareBatchActions";
import { createTestMangaGatewayStub } from "../src/renderer/src/api/mangaGateway";
import type { WorkShareBatchPreview } from "../src/shared/shareTypes";
const initial: WorkShareBatchPreview = { batchId: "batch", items: [] };
afterEach(() => {
  cleanup();
  window.mangaApi = createTestMangaGatewayStub();
});
it("retains completed imports and allows remaining work to be retried after a failure", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce({ workId: "a", chapterIds: [] })
    .mockRejectedValueOnce(new Error("failed"))
    .mockResolvedValueOnce({ workId: "b", chapterIds: [] });
  window.mangaApi = createTestMangaGatewayStub({
    importWorkShareBatchItem: request,
  });
  const refreshLibrary = vi.fn(async () => undefined);
  const { result } = renderHook(() => {
    const [preview, setPreview] = React.useState<WorkShareBatchPreview | null>(
      initial,
    );
    return {
      preview,
      actions: useWorkShareBatchActions({
        preview,
        setPreview,
        dirty: false,
        saveNow: async () => {},
        refreshLibrary,
        pushStatus: vi.fn(),
      }),
    };
  });
  await act(() => result.current.actions.submit(["a", "b"]));
  expect(result.current.actions.completed).toEqual(["a"]);
  expect(result.current.actions.error).toBeTruthy();
  expect(result.current.preview).not.toBeNull();
  expect(refreshLibrary).toHaveBeenCalledTimes(1);
  await act(() => result.current.actions.submit(["b"]));
  expect(result.current.preview).toBeNull();
  expect(request.mock.calls.map(([, id]) => id)).toEqual(["a", "b", "b"]);
});
