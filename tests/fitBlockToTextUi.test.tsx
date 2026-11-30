/** @vitest-environment jsdom */
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TransformEditorGroup } from "../src/renderer/src/components/TransformEditorGroup";
import type { TranslationBlock } from "../src/shared/textTypes";

const block: TranslationBlock = {
  id: "a",
  type: "nonsolid",
  bbox: { x: 100, y: 100, w: 300, h: 200 },
  sourceText: "名前",
  translatedText: "이름",
  confidence: 1,
  sourceDirection: "horizontal",
  renderDirection: "horizontal",
  fontSizePx: 24,
  lineHeight: 1.2,
  textAlign: "center",
  textColor: "#111111",
  backgroundColor: "#ffffff",
  opacity: 1,
};
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});
describe("fit block control", () => {
  it("executes for the active block and explains unsafe cases", () => {
    const fit = vi
      .fn()
      .mockReturnValueOnce("no-safe-fit")
      .mockReturnValueOnce(null);
    render(
      <TransformEditorGroup
        block={block}
        disabled={false}
        mode="select"
        pageSize={{ width: 1000, height: 1000 }}
        onSelectMode={() => {}}
        onUpdate={() => {}}
        onFitTextBox={fit}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "글자에 블록 맞춤" }));
    expect(fit).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toContain(
      "안전하게 맞출 수 없습니다",
    );
    fireEvent.click(screen.getByRole("button", { name: "글자에 블록 맞춤" }));
    expect(screen.getByRole("status").textContent).toContain(
      "맞춤을 요청했습니다",
    );
  });
});
