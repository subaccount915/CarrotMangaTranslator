/** @vitest-environment jsdom */
import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EXTRA_OCR_PIPELINES,
  isExtraOcrPipeline,
  isRegionOcrPipeline,
  resolveOcrBboxProvider,
} from "../src/shared/ocrEngines";
import { SoundEffectReviewSchema } from "../src/shared/ipcSoundEffectReviewSchemas";
import { OcrSettingsSchema } from "../src/shared/ipcOcrSettingsSchema";
import { resolveOcrPipeline } from "../src/main/settings/appSettingsResolvers";
import { OcrSettingsSection } from "../src/renderer/src/components/settingsModal/HardwareSettingsPanel";
import type { HardwareSettingsPanelProps } from "../src/renderer/src/components/settingsModal/hardwareSettingsTypes";

function props(): HardwareSettingsPanelProps {
  return {
    allowUnsafeLowMemoryFlux: false,
    clearTestState: vi.fn(),
    computeGpuIndex: null,
    controlsBusy: false,
    fluxBackend: "cpu-native",
    fluxMode: "normal",
    graphicsGpuPreference: "auto",
    inpaintingModel: "lama-manga",
    isFluxBackendOptionDisabled: () => false,
    ocrGpuBackend: "cuda",
    ocrDevice: "cpu",
    ocrPipeline: "hayai",
    ocrQualityMode: "economy",
    setFluxBackend: vi.fn(),
    setFluxMode: vi.fn(),
    setGraphicsGpuPreference: vi.fn(),
    setComputeGpuIndex: vi.fn(),
    setAllowUnsafeLowMemoryFlux: vi.fn(),
    setInpaintingModel: vi.fn(),
    setOcrDevice: vi.fn(),
    setOcrPipeline: vi.fn(),
    setOcrGpuBackend: vi.fn(),
    setOcrQualityMode: vi.fn(),
    usesAmdHardware: false,
    usesAppleHardware: true,
    usesAmdOcrContext: false,
    usesNvidiaHardware: false,
    usesNvidiaOcrContext: false,
    unifiedMemoryMb: 49152,
    sourceLanguage: "ja",
  };
}
afterEach(cleanup);

describe("additional OCR settings", () => {
  it.each(EXTRA_OCR_PIPELINES)(
    "preserves %s across validation and normalization",
    (pipeline) => {
      const settings = OcrSettingsSchema.parse({
        pipeline,
        device: "cpu",
        qualityMode: "economy",
      });
      expect(resolveOcrPipeline(settings.pipeline, "hayai")).toBe(pipeline);
      expect(isExtraOcrPipeline(pipeline)).toBe(true);
      expect(isRegionOcrPipeline(pipeline)).toBe(true);
      expect(resolveOcrBboxProvider(pipeline)).toBe("extra-regions");
    },
  );
  it("preserves the extra OCR producer through review validation", () => {
    const review = SoundEffectReviewSchema.parse({
      contractVersion: 3,
      producer: "extra-regions-v1",
      regions: [],
      regionOverrides: [],
      manualRegions: [],
      resolvedRegions: [],
    });
    expect(review.producer).toBe("extra-regions-v1");
    expect(review.contractVersion).toBe(3);
  });
  it("rejects unknown engines without changing existing fallback behavior", () => {
    expect(
      OcrSettingsSchema.safeParse({
        pipeline: "missing",
        device: "cpu",
        qualityMode: "economy",
      }).success,
    ).toBe(false);
    expect(resolveOcrPipeline("missing", "hayai")).toBe("hayai");
    expect(isExtraOcrPipeline("hayai")).toBe(false);
  });
  it("offers all 12 engines and switches to a new engine", () => {
    const values = props();
    render(<OcrSettingsSection {...values} />);
    const group = screen.getByRole("group", { name: "텍스트 영역 검출 방식" });
    expect(within(group).getAllByRole("button")).toHaveLength(12);
    fireEvent.click(within(group).getByRole("button", { name: "Manga OCR" }));
    expect(values.setOcrPipeline).toHaveBeenCalledWith("manga_ocr");
    expect(values.clearTestState).toHaveBeenCalledOnce();
  });
  it("disables native Mac OCR engines elsewhere and hides irrelevant native device controls", () => {
    const values = props();
    const { rerender } = render(
      <OcrSettingsSection {...values} usesAppleHardware={false} />,
    );
    expect(
      (screen.getByRole("button", { name: "macOS OCR" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (
        screen.getByRole("button", {
          name: "Screen AI OCR",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    rerender(<OcrSettingsSection {...values} ocrPipeline="macos_ocr" />);
    expect(
      (
        screen.getByRole("button", {
          name: "Screen AI OCR",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    expect(screen.queryByRole("group", { name: "OCR 장치" })).toBeNull();
    expect(
      screen.getByText(
        "Apple Vision으로 텍스트를 읽습니다. macOS에서만 사용할 수 있습니다.",
        { selector: "p" },
      ),
    ).toBeTruthy();
  });
});
