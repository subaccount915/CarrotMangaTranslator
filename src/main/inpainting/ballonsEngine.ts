import { join } from "node:path";
import type { AppPaths } from "../appPaths";
import { releaseModelResource } from "../runtimeSupport/modelCleanupBarrier";
import {
  JsonLinesWorkerClient,
  type JsonLinesWorkerResponse,
} from "../runtimeSupport/jsonLinesWorkerClient";
import type { BallonsInpaintingModel } from "../../shared/inpaintingSettingsTypes";
import type { InpaintingEngine } from "./inpaintingEngine";
import { runKoharuInpaint } from "./koharuEngineRunner";
import type { KoharuWorkerRequest } from "./koharuWorkerTypes";
import { logInpaintingRuntimeWarn } from "./inpaintingRuntimeLogger";

import {
  readBallonsRuntime,
  type BallonsRuntimeConfig,
} from "./ballonsRuntimeConfig";

type WorkerRequest =
  { type: "ready" } | ({ type: "inpaint" } & KoharuWorkerRequest);
type WorkerResponse = JsonLinesWorkerResponse & { backend?: string };

export async function prepareBallonsInpaintingEngine(
  paths: AppPaths,
  model: BallonsInpaintingModel,
  signal?: AbortSignal,
): Promise<InpaintingEngine> {
  const config = await readBallonsRuntime(paths.dataRoot, signal);
  const modelPath =
    model === "patchmatch" ? undefined : join(config.weights, `${model}.ckpt`);
  const runRootDir = join(
    paths.dataRoot,
    "tmp",
    "runtime",
    "ballons-inpainting",
  );
  const worker = createBallonsWorker(config, paths.runtimeDir, model);
  const dispose = () => releaseModelResource(worker, () => worker.dispose());
  async function request(command: WorkerRequest, requestSignal?: AbortSignal) {
    const response = await worker.startRequest(command, requestSignal).response;
    if (!response.ok)
      throw new Error(response.error ?? "BallonsTranslator inpainting failed.");
    return response;
  }
  try {
    const ready = await request({ type: "ready" }, signal);
    if (!ready.backend)
      throw new Error("BallonsTranslator did not report its backend.");
    return {
      model,
      runtimePath: config.python,
      modelPath,
      backend: ready.backend,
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
          runtime: "ballons",
          getWorker: () => ({
            inpaint: async (payload, requestSignal) => {
              await request({ type: "inpaint", ...payload }, requestSignal);
            },
          }),
        }),
    };
  } catch (error) {
    await dispose();
    throw error;
  }
}

function createBallonsWorker(
  config: BallonsRuntimeConfig,
  runtimeDir: string,
  model: BallonsInpaintingModel,
) {
  return new JsonLinesWorkerClient<WorkerRequest, WorkerResponse>({
    executable: config.python,
    args: [
      "-I",
      "-B",
      join(runtimeDir, "ballons-inpaint.py"),
      model,
      config.source,
      config.weights,
      config.patchMatchLibraries ?? "",
    ],
    env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT },
    workerName: "BallonsTranslator",
    buildExitError: (code, stderr) =>
      new Error(`BallonsTranslator runtime exited (${code}): ${stderr}`),
    buildNotRunningError: (stderr) =>
      new Error(`BallonsTranslator runtime is unavailable: ${stderr}`),
    sanitizeStderr: (text) => text,
    onStderr: () => undefined,
    onTerminationError: (error) =>
      logInpaintingRuntimeWarn("Ballons worker termination failed", { error }),
  });
}
