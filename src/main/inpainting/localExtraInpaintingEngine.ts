import { constants } from "node:fs";
import { access, readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { z } from "zod";
import type { LocalExtraInpaintingModel } from "../../shared/inpaintingSettingsTypes";
import type { AppPaths } from "../appPaths";
import { JsonLinesWorkerClient } from "../runtimeSupport/jsonLinesWorkerClient";
import { releaseModelResource } from "../runtimeSupport/modelCleanupBarrier";
import type { InpaintingEngine } from "./inpaintingEngine";
import { logInpaintingRuntimeWarn } from "./inpaintingRuntimeLogger";
import { runKoharuInpaint } from "./koharuEngineRunner";
import type { KoharuWorkerRequest } from "./koharuWorkerTypes";

type Request = { type: "ready" } | ({ type: "inpaint" } & KoharuWorkerRequest);
type Reply = { id: string; ok: boolean; error?: string; backend?: string };
const absolutePath = z.string().refine(isAbsolute);
const configSchema = z.discriminatedUnion("model", [
  z
    .object({
      model: z.literal("mi-gan"),
      python: absolutePath,
      weights: absolutePath,
    })
    .strict(),
  z
    .object({
      model: z.literal("zits"),
      python: absolutePath,
      weights: absolutePath,
      device: z.enum(["cpu", "mps"]).default("cpu"),
    })
    .strict(),
  z
    .object({
      model: z.literal("flux3-image-klein"),
      python: absolutePath,
      executable: absolutePath,
      diffusionModel: absolutePath,
      textEncoder: absolutePath,
      vae: absolutePath,
    })
    .strict(),
]);

export async function prepareLocalExtraInpaintingEngine(
  paths: AppPaths,
  model: LocalExtraInpaintingModel,
  signal?: AbortSignal,
): Promise<InpaintingEngine> {
  if (
    model === "flux3-image-klein" &&
    (process.platform !== "darwin" || process.arch !== "arm64")
  )
    throw new Error(
      "FLUX.3 Image Klein requires Apple Silicon macOS for this adapter.",
    );
  const configPath = join(
    paths.dataRoot,
    "models",
    "inpainting",
    model,
    "runtime.json",
  );
  const config = await readLocalRuntimeConfig(configPath, model, signal);
  const runRootDir = join(paths.dataRoot, "tmp", "runtime", model);
  const worker = new JsonLinesWorkerClient<Request, Reply>({
    executable: config.python,
    args: [
      "-I",
      "-B",
      "-u",
      join(paths.runtimeDir, "local-extra-inpaint.py"),
      configPath,
      model,
    ],
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      SYSTEMROOT: process.env.SYSTEMROOT,
      HF_HUB_OFFLINE: "1",
      TRANSFORMERS_OFFLINE: "1",
    },
    workerName: model,
    requestTimeoutMs: 30 * 60 * 1000,
    buildExitError: (code, stderr) =>
      new Error(`${model} exited (${code}): ${stderr}`),
    buildNotRunningError: (stderr) =>
      new Error(`${model} is unavailable: ${stderr}`),
    sanitizeStderr: (text) => text,
    onStderr: () => undefined,
    onTerminationError: (error) =>
      logInpaintingRuntimeWarn("Local inpainting worker termination failed", {
        model,
        error,
      }),
  });
  const dispose = () => releaseModelResource(worker, () => worker.dispose());
  const request = async (command: Request, requestSignal?: AbortSignal) => {
    const reply = await worker.startRequest(command, requestSignal).response;
    if (!reply.ok)
      throw new Error(reply.error ?? `${model} inpainting failed.`);
    return reply;
  };
  try {
    const ready = await request({ type: "ready" }, signal);
    if (!ready.backend) throw new Error(`${model} did not report its backend.`);
    return {
      model,
      modelPath:
        config.model === "flux3-image-klein"
          ? config.diffusionModel
          : config.weights,
      runtimePath:
        config.model === "flux3-image-klein"
          ? config.executable
          : config.python,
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
          runtime: "local-extra",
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

async function readLocalRuntimeConfig(
  path: string,
  model: LocalExtraInpaintingModel,
  signal?: AbortSignal,
) {
  try {
    const config = configSchema.parse(
      JSON.parse(await readFile(path, { encoding: "utf8", signal })),
    );
    if (config.model !== model)
      throw new Error("Runtime configuration uses a different model.");
    await access(config.python, constants.X_OK);
    if (config.model === "flux3-image-klein")
      await access(config.executable, constants.X_OK);
    signal?.throwIfAborted();
    return config;
  } catch (error) {
    signal?.throwIfAborted();
    throw new Error(
      `${model}: set up the local runtime at ${path} (docs/local-extra-models.md).`,
      { cause: error },
    );
  }
}
