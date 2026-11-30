/** @vitest-environment jsdom */

import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModelProvider } from "../src/shared/settingsTypes";
import type { ApiProviderPresetId } from "../src/shared/apiProviderPresets";
import { TranslationEngineSelector } from "../src/renderer/src/components/settingsModal/EngineCommonFields";

afterEach(cleanup);

describe("TranslationEngineSelector", () => {
  it("supports arrow-key movement as one radio group", () => {
    function Harness(): React.JSX.Element {
      const [provider, setProvider] = React.useState<ModelProvider>("gemma");
      const [apiProvider, setApiProvider] =
        React.useState<ApiProviderPresetId>("custom");
      return (
        <>
          <TranslationEngineSelector
            clearTestState={vi.fn()}
            controlsBusy={false}
            apiProvider={apiProvider}
            modelProvider={provider}
            setApiProvider={setApiProvider}
            setModelProvider={setProvider}
          />
          <output>{provider}</output>
        </>
      );
    }

    render(<Harness />);
    const radios = screen.getAllByRole("radio");
    expect(radios[0].getAttribute("tabindex")).toBe("0");

    fireEvent.keyDown(radios[0], { key: "ArrowRight" });

    expect(screen.getByText("openai-codex")).toBeTruthy();
    expect(radios[1].getAttribute("aria-checked")).toBe("true");
    expect(radios[1].getAttribute("tabindex")).toBe("0");
    expect(document.activeElement).toBe(radios[1]);
    fireEvent.click(radios[4]);
    expect(radios[4].getAttribute("aria-checked")).toBe("true");
    fireEvent.click(radios[5]);
    expect(radios[5].getAttribute("aria-checked")).toBe("true");
    fireEvent.click(radios[3]);
    expect(radios[3].getAttribute("aria-checked")).toBe("true");
  });
});

it("persists each local engine with its own connection settings", async () => {
  const { SettingsModal } =
    await import("../src/renderer/src/components/SettingsModal");
  const { resolveDefaultAppSettings, normalizeAppSettings } =
    await import("../src/main/appSettings");
  const { createTestMangaGatewayStub } =
    await import("../src/renderer/src/api/mangaGateway");
  window.mangaApi = createTestMangaGatewayStub();
  const onSubmit = vi.fn();
  render(
    <SettingsModal
      initialSettings={resolveDefaultAppSettings({})}
      busy={false}
      jobActive={false}
      onCancel={vi.fn()}
      onOpenLogFolder={vi.fn()}
      onOpenModelFolder={vi.fn()}
      onOpenErrorReport={vi.fn()}
      onReset={async () => null}
      onSubmit={onSubmit}
    />,
  );
  fireEvent.click(screen.getByRole("tab", { name: "번역" }));
  fireEvent.click(screen.getByRole("radio", { name: "Qwen 로컬" }));
  expect(
    (screen.getByLabelText("API Base URL") as HTMLInputElement).value,
  ).toBe("http://127.0.0.1:18184/v1");
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
  fireEvent.click(screen.getByRole("radio", { name: "DLX" }));
  expect(
    (screen.getByLabelText("API Base URL") as HTMLInputElement).value,
  ).toBe("http://127.0.0.1:1188");
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
  expect(onSubmit).toHaveBeenCalledTimes(2);
  const qwen = onSubmit.mock.calls[0][0];
  const saved = onSubmit.mock.calls[1][0];
  const { AppSettingsSchema } =
    await import("../src/shared/ipcSettingsSchemas");
  expect(AppSettingsSchema.safeParse(qwen)).toMatchObject({ success: true });
  expect(AppSettingsSchema.safeParse(saved)).toMatchObject({ success: true });
  expect(
    AppSettingsSchema.safeParse({
      ...saved,
      api: {
        ...saved.api,
        profiles: { ...saved.api.profiles, unexpected: saved.api.profiles.dlx },
      },
    }),
  ).toMatchObject({ success: false });
  expect(saved.modelProvider).toBe("openai-api");
  expect(saved.api.provider).toBe("dlx");
  expect(saved.api.profiles["qwen-local"]).toMatchObject({
    baseUrl: "http://127.0.0.1:18184/v1",
    model: "huihui-qwen3.8-27b-abliterated",
  });
  expect(
    normalizeAppSettings(saved, resolveDefaultAppSettings({})).api.provider,
  ).toBe("dlx");
  Reflect.deleteProperty(window, "mangaApi");
});
