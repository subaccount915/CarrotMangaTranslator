/** @vitest-environment jsdom */
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkShareBatchModal } from "../src/renderer/src/components/WorkShareBatchModal";
import type { WorkShareBatchPreview } from "../src/shared/shareTypes";
afterEach(cleanup);
const preview: WorkShareBatchPreview = {
  batchId: "batch",
  items: [
    {
      itemId: "a",
      source: "a.mgtshare",
      preview: {
        workTitle: "작품 A",
        chapterCount: 1,
        pageCount: 2,
      },
    },
    {
      itemId: "b",
      source: "sub/b.mgtshare",
      preview: {
        workTitle: "작품 B",
        chapterCount: 1,
        pageCount: 3,
      },
    },
    { itemId: "bad", source: "bad.mgtshare", error: true },
  ],
};
it("selects work packages independently and disables unreadable files", () => {
  const submit = vi.fn();
  render(
    <WorkShareBatchModal
      preview={preview}
      busy={false}
      completed={[]}
      error={null}
      onClose={vi.fn()}
      onSubmit={submit}
    />,
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "작품 A" }));
  expect(
    (screen.getByRole("checkbox", { name: "bad.mgtshare" }) as HTMLInputElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "가져오기" }));
  expect(submit).toHaveBeenCalledExactlyOnceWith(["b"]);
});
it("excludes completed works when retrying after a failure", () => {
  const submit = vi.fn();
  render(
    <WorkShareBatchModal
      preview={preview}
      busy={false}
      completed={["a"]}
      error="오류"
      onClose={vi.fn()}
      onSubmit={submit}
    />,
  );
  expect(
    (screen.getByRole("checkbox", { name: "작품 A" }) as HTMLInputElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "가져오기" }));
  expect(submit).toHaveBeenCalledExactlyOnceWith(["b"]);
  expect(screen.getByRole("alert").textContent).toContain("오류");
});
