import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { z } from "zod";
import {
  QWEN_INPAINTING_MODEL,
  QWEN_ABLITERATED_INPAINTING_MODEL,
} from "../../shared/inpaintingSettingsTypes";
import type { AppPaths } from "../appPaths";
import { JsonLinesWorkerClient } from "../runtimeSupport/jsonLinesWorkerClient";
import { releaseModelResource } from "../runtimeSupport/modelCleanupBarrier";
import type { InpaintingEngine } from "./inpaintingEngine";
import { logInpaintingRuntimeWarn } from "./inpaintingRuntimeLogger";
import { runKoharuInpaint } from "./koharuEngineRunner";
import type { KoharuWorkerRequest } from "./koharuWorkerTypes";

type Request = { type: "ready" } | ({ type: "inpaint" } & KoharuWorkerRequest);
const runtimeSchema = z
  .object({ root: z.string().refine(isAbsolute) })
  .strict();

export async function prepareQwenInpaintingEngine(
  paths: AppPaths,
  abliterated: boolean,
  signal?: AbortSignal,
): Promise<InpaintingEngine> {
  if (process.platform !== "darwin" || process.arch !== "arm64")
    throw new Error("Qwen-Image-Edit-2511 MLX requires Apple Silicon macOS.");
  const configPath = join(
    paths.dataRoot,
    "models",
    "inpainting",
    QWEN_INPAINTING_MODEL,
    "runtime.json",
  );
  const root = await readRuntimeRoot(configPath, signal);
  const python = join(root, "venv", "bin", "python");
  const runRootDir = join(
    paths.dataRoot,
    "tmp",
    "runtime",
    abliterated ? QWEN_ABLITERATED_INPAINTING_MODEL : QWEN_INPAINTING_MODEL,
  );
  const worker = createQwenWorker(paths, root, abliterated);
  const dispose = () => releaseModelResource(worker, () => worker.dispose());
  const request = async (command: Request, requestSignal?: AbortSignal) => {
    const response = await worker.startRequest(command, requestSignal).response;
    if (!response.ok)
      throw new Error(response.error ?? "Qwen Image Edit failed.");
  };
  try {
    await request({ type: "ready" }, signal);
    return {
      model: abliterated
        ? QWEN_ABLITERATED_INPAINTING_MODEL
        : QWEN_INPAINTING_MODEL,
      modelPath: join(
        root,
        "models",
        abliterated
          ? "qwen-image-edit-2511-abliterated-4bit"
          : "qwen-image-edit-2511-4bit",
      ),
      runtimePath: python,
      backend: "mlx",
      runRootDir,
      isHealthy: () => worker.isHealthy(),
      dispose,
      inpaint: (bitmap, width, height, mask, windows, runOptions = {}) =>
        runKoharuInpaint({
          bitmap,
          width,
          height,
          mask,
          windows,
          runOptions,
          runRootDir,
          runtime: "qwen",
          getWorker: () => ({
            inpaint: (payload, requestSignal) =>
              request({ type: "inpaint", ...payload }, requestSignal),
          }),
        }),
    };
  } catch (error) {
    await dispose();
    throw error;
  }
}

function createQwenWorker(paths: AppPaths, root: string, abliterated: boolean) {
  return new JsonLinesWorkerClient<Request>({
    executable: join(root, "venv", "bin", "python"),
    args: [
      "-I",
      "-B",
      "-u",
      join(paths.runtimeDir, "qwen-inpaint.py"),
      root,
      abliterated ? "abliterated" : "standard",
    ],
    env: {
      PATH: process.env.PATH,
      HF_HOME: join(root, "hf-cache"),
      HF_HUB_OFFLINE: "1",
      TRANSFORMERS_OFFLINE: "1",
    },
    workerName: "Qwen Image Edit",
    buildExitError: (code, stderr) =>
      new Error(`Qwen Image Edit exited (${code}): ${stderr}`),
    buildNotRunningError: (stderr) =>
      new Error(`Qwen Image Edit is unavailable: ${stderr}`),
    sanitizeStderr: (text) => text,
    onStderr: () => undefined,
    onTerminationError: (error) =>
      logInpaintingRuntimeWarn("Qwen Image Edit worker termination failed", {
        error,
      }),
  });
}

async function readRuntimeRoot(path: string, signal?: AbortSignal) {
  try {
    const config = JSON.parse(
      await readFile(path, { encoding: "utf8", signal }),
    );
    return runtimeSchema.parse(config).root;
  } catch (error) {
    signal?.throwIfAborted();
    throw new Error(`Qwen MLX runtime is missing or invalid. Check ${path}.`, {
      cause: error,
    });
  }
}
