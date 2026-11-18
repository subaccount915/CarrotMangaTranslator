import { verifyChatGptOcrConnection } from "../runtimeSupport/chatGptOcrAuthentication";
import { prepareExtraOcrRuntime } from "../runtimeSupport/extraOcrRuntime";
import {
  isExtraOcrPipeline,
  resolveOcrEngineDisplayName,
} from "../../shared/ocrEngines";
import type { AppSettings } from "../../shared/settingsTypes";
import { ipcEventContracts } from "../../shared/ipcContracts";
import type { ModelTestProgressEvent } from "../../shared/jobTypes";
import type { TranslationOptions } from "../appSettings";
import { logInfo } from "../logger";
import type { SimplePageRuntime } from "../simplePageRuntime";
import { tMain } from "./localization";
import { isHayaiOcrPipeline } from "../../shared/ocrEngines";
import {
  ensureHunyuanAssets,
  ensureHunyuanRuntime,
} from "../runtimeSupport/hunyuanAssets";
import { startHunyuanServer } from "../runtimeSupport/hunyuanServer";

const nativeHunyuan = {
  assets: ensureHunyuanAssets,
  runtime: ensureHunyuanRuntime,
  start: startHunyuanServer,
};

export type SendModelTestProgress = (
  progress: Omit<ModelTestProgressEvent, "id">,
) => void;

export type ModelTestProgressEventSource = {
  sender: {
    send: (channel: string, payload: unknown) => void;
  };
};

export function createModelTestProgressSender(
  event: ModelTestProgressEventSource,
  testId: string,
): SendModelTestProgress {
  return (progress) => {
    const payload = {
      id: testId,
      ...progress,
    } satisfies ModelTestProgressEvent;
    event.sender.send(
      ipcEventContracts.modelTestProgress.channel,
      ipcEventContracts.modelTestProgress.payload.parse(payload),
    );
    logInfo(
      "Settings model/runtime check progress",
      summarizeModelTestProgress(payload),
    );
  };
}

export function sendEnginePreparationProgress(
  runtime: SimplePageRuntime,
  options: TranslationOptions,
  sendProgress: SendModelTestProgress,
): void {
  if (options.modelProvider === "claude-code") {
    sendProgress({
      phase: "booting",
      progressText: "Claude Code",
      detail: options.claudeModel ?? "default",
    });
    return;
  }
  if (options.modelProvider === "openai-codex") {
    sendProgress({
      phase: "booting",
      progressText: tMain("modelTest.codexPreparing"),
      detail: options.codexModel,
      installLogLine: tMain("modelTest.codexPreparingLog"),
    });
    return;
  }
  if (options.modelProvider === "openai-api") {
    sendProgress({
      phase: "booting",
      progressText: tMain("modelTest.apiPreparing"),
      detail: `${options.apiModel} @ ${options.apiBaseUrl}`,
      installLogLine: tMain("modelTest.apiPreparingLog"),
    });
    return;
  }

  sendGemmaPreparationProgress(runtime, options, sendProgress);
}

export async function verifyOcrRuntime(
  runtime: SimplePageRuntime,
  options: TranslationOptions,
  sendProgress: SendModelTestProgress,
  _settings?: AppSettings,
  native = nativeHunyuan,
): Promise<void> {
  const ocrPipeline = options.ocrPipeline;
  if (ocrPipeline === "chatgpt") {
    await verifyChatGptOcrConnection(options);
    sendProgress({
      phase: "ocr_preparing",
      ocrPipeline,
      progressText: "ChatGPT 로그인 확인",
      detail: "선택 모델의 접근 권한과 이미지 판독은 OCR 실행 시 확인합니다.",
      progressMode: "determinate",
      progressPercent: 1,
    });
    return;
  }
  if (isExtraOcrPipeline(ocrPipeline)) {
    return verifyExtraOcrRuntime(options, sendProgress);
  }
  if (ocrPipeline === "hunyuan") {
    const execution = options.hunyuanOcr ?? {
      model: "f16",
      device: "cpu",
      backend: "cpu",
    };
    const preparedOptions = { ...options, onProgress: sendProgress };
    const assets = await native.assets(preparedOptions, execution);
    const binary = await native.runtime(preparedOptions, execution);
    const server = await native.start(
      preparedOptions,
      execution,
      assets,
      binary,
    );
    await server.dispose();
    sendProgress({
      phase: "ocr_preparing",
      ocrPipeline,
      progressText: "HunyuanOCR 준비 완료",
      detail: `${execution.model.toUpperCase()} · ${execution.backend.toUpperCase()}`,
      progressMode: "determinate",
      progressPercent: 1,
    });
    return;
  }
  const hayai = isHayaiOcrPipeline(ocrPipeline);
  sendProgress({
    phase: "ocr_preparing",
    ocrPipeline,
    progressText: tMain(
      hayai ? "modelTest.hayaiOcrChecking" : "modelTest.ocrChecking",
    ),
    progressMode: "indeterminate",
    installLogLine: tMain(
      hayai ? "modelTest.hayaiOcrCheckingLog" : "modelTest.ocrCheckingLog",
    ),
  });

  const ocrRuntime = await runtime.ensureOcrRuntime(options);
  const detail = [ocrRuntime.runtimeVariant, ocrRuntime.pythonPath]
    .filter(Boolean)
    .join(" · ");
  sendProgress({
    phase: "ocr_preparing",
    ocrPipeline,
    progressText: tMain(hayai ? "modelTest.hayaiOcrDone" : "modelTest.ocrDone"),
    ...(detail ? { detail } : {}),
    progressMode: "determinate",
    progressPercent: 1,
    installLogLine: tMain(
      hayai ? "modelTest.hayaiOcrDoneLog" : "modelTest.ocrDoneLog",
    ),
  });
}

function summarizeModelTestProgress(
  progress: ModelTestProgressEvent,
): Record<string, unknown> {
  return {
    id: progress.id,
    phase: progress.phase,
    ocrPipeline: progress.ocrPipeline,
    progressText: progress.progressText,
    detail: progress.detail,
    progressMode: progress.progressMode,
    progressPercent: progress.progressPercent,
    progressBytes: progress.progressBytes,
    progressTotalBytes: progress.progressTotalBytes,
    progressBytesPerSecond: progress.progressBytesPerSecond,
    installLogLine: progress.installLogLine,
    notification: progress.notification,
  };
}

function sendGemmaPreparationProgress(
  runtime: SimplePageRuntime,
  options: TranslationOptions,
  sendProgress: SendModelTestProgress,
): void {
  sendProgress({
    phase: "booting",
    progressText: tMain("modelTest.gemmaPreparing"),
    detail:
      options.modelSource === "local"
        ? options.localModelPath
        : `${options.modelRepo} / ${options.modelFile}`,
    progressMode: "indeterminate",
    installLogLine: tMain("modelTest.gemmaPreparingLog"),
  });
  if (runtime.isModelCached(options)) {
    sendProgress({
      phase: "booting",
      progressText: tMain("modelTest.gemmaCached"),
      detail: options.modelFile,
      installLogLine: tMain("modelTest.gemmaCachedLog"),
    });
    return;
  }
  sendProgress({
    phase: "model_downloading",
    progressText: tMain("modelTest.gemmaDownloading"),
    detail: `${options.modelRepo} / ${options.modelFile}`,
    progressMode: "log-only",
    installLogLine: tMain("modelTest.gemmaDownloadingLog"),
  });
}

export function sendModelTestBootProgress(
  sendProgress: SendModelTestProgress,
  settings: AppSettings,
): void {
  sendProgress({
    phase: "booting",
    progressText: tMain("modelTest.preparing"),
    installLogLine: tMain(
      settings.modelProvider === "openai-codex"
        ? "modelTest.codexPreparingLog"
        : "modelTest.startLog",
    ),
  });
}

async function verifyExtraOcrRuntime(
  options: TranslationOptions,
  sendProgress: SendModelTestProgress,
) {
  const ocrPipeline = options.ocrPipeline;
  const layout = await prepareExtraOcrRuntime(
    {
      ...options,
      onProgress: sendProgress,
    },
    true,
  );
  sendProgress({
    phase: "ocr_preparing",
    ocrPipeline,
    progressText: `${resolveOcrEngineDisplayName(ocrPipeline)} 실행 환경 준비 완료`,
    detail: layout.python,
    progressMode: "determinate",
    progressPercent: 1,
  });
}
