import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AppPaths } from "../appPaths";
import {
  JsonLinesWorkerClient,
  type JsonLinesWorkerResponse,
} from "../runtimeSupport/jsonLinesWorkerClient";
import { releaseModelResource } from "../runtimeSupport/modelCleanupBarrier";
import { safeCleanup } from "../safeCleanup";
import { readBallonsRuntime } from "./ballonsRuntimeConfig";
import { readGeneratedBitmap, writePngFromBitmap } from "./imageRaster";
import type { InpaintingEngine } from "./inpaintingEngine";
import { logInpaintingRuntimeWarn } from "./inpaintingRuntimeLogger";

type DetectRequest = {
  type: "detect";
  input: string;
  output: string;
  recoverUndetected: boolean;
  includeRegions: boolean;
};
type DetectResponse = JsonLinesWorkerResponse & { regions?: number[][] };
type AutomaticMask = NonNullable<InpaintingEngine["automaticMask"]>;

export function createBallonsCtdMask(
  paths: AppPaths,
  mode: AutomaticMask["mode"],
  includeRegions = false,
) {
  let worker:
    Promise<JsonLinesWorkerClient<DetectRequest, DetectResponse>> | undefined;
  const mask: AutomaticMask = {
    mode,
    async detect(bitmap, width, height, signal) {
      signal?.throwIfAborted();
      worker ??= openWorker(paths, signal);
      const runtime = await worker;
      const runDir = await mkdtemp(join(tmpdir(), "carrot-ctd-"));
      try {
        const input = join(runDir, "input.png");
        const output = join(runDir, "mask.png");
        await writePngFromBitmap(input, bitmap, width, height, {
          width,
          height,
        });
        const recoverUndetected = mode === "hybrid";
        const reply = await runtime.startRequest(
          { type: "detect", input, output, recoverUndetected, includeRegions },
          signal,
        ).response;
        if (!reply.ok)
          throw new Error(reply.error ?? "Ballons CTD mask detection failed.");
        const raster = await readGeneratedBitmap(output, width, height);
        return {
          data: readBinaryChannel(raster, width * height, 0),
          recovered: recoverUndetected
            ? readBinaryChannel(raster, width * height, 1)
            : undefined,
          regions:
            reply.regions && normalizeRegions(reply.regions, width, height),
        };
      } finally {
        await safeCleanup("remove CTD mask temporary directory", () =>
          rm(runDir, { recursive: true, force: true }),
        );
      }
    },
  };
  return {
    mask,
    async dispose() {
      const pending = worker;
      if (!pending) return;
      await safeCleanup("dispose Ballons CTD", async () => {
        const runtime = await pending;
        await releaseModelResource(runtime, () => runtime.dispose());
      });
    },
  };
}

function normalizeRegions(regions: number[][], width: number, height: number) {
  return regions.flatMap(([left, top, right, bottom]) => {
    const x = Math.max(0, left);
    const y = Math.max(0, top);
    const w = Math.min(width, right) - x;
    const h = Math.min(height, bottom) - y;
    return [x, y, w, h].every(Number.isSafeInteger) && w > 0 && h > 0
      ? [{ x, y, w, h }]
      : [];
  });
}

function readBinaryChannel(bitmap: Buffer, pixels: number, channel: number) {
  const mask = new Uint8Array(pixels);
  for (let index = 0; index < pixels; index++)
    mask[index] = bitmap[index * 4 + channel] >= 128 ? 1 : 0;
  return mask;
}

async function openWorker(paths: AppPaths, signal?: AbortSignal) {
  const config = await readBallonsRuntime(paths.dataRoot, signal);
  return new JsonLinesWorkerClient<DetectRequest, DetectResponse>({
    executable: config.python,
    args: [
      "-I",
      "-B",
      join(paths.runtimeDir, "ballons-ctd.py"),
      config.source,
      config.weights,
      config.ctdPythonPackages ?? "",
    ],
    env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT },
    workerName: "Ballons CTD",
    requestTimeoutMs: 120_000,
    buildExitError: (code, stderr) =>
      new Error(`Ballons CTD exited (${code}): ${stderr}`),
    buildNotRunningError: (stderr) =>
      new Error(`Ballons CTD is unavailable: ${stderr}`),
    sanitizeStderr: (text) => text,
    onStderr: () => undefined,
    onTerminationError: (error) =>
      logInpaintingRuntimeWarn("Ballons CTD worker termination failed", {
        error,
      }),
  });
}
