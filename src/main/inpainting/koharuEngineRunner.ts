import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { safeCleanup } from "../safeCleanup";
import type { KoharuWorker } from "./koharuWorker";
import {
  readGeneratedBitmap,
  writePngFromBitmap,
  writePngFromMask,
} from "./imageRaster";
import type { InpaintingWindowMask } from "./inpaintingEngine";
import type { PixelRect } from "./maskGeometry";
import { compositeGeneratedPageWithWindowMasks } from "./pageMaskComposite";

type KoharuInpaintRunOptions = {
  signal?: AbortSignal;
  maxPixels?: number;
  bubbleMask?: Uint8Array;
  compositeConstraints?: Array<InpaintingWindowMask | null>;
  compositeFeatherPx?: number[];
  compositeMasks?: InpaintingWindowMask[];
};

type KoharuInpaintRunnerArgs = {
  bitmap: Buffer;
  getWorker: () => Pick<KoharuWorker, "inpaint">;
  height: number;
  mask: Uint8Array;
  runOptions: KoharuInpaintRunOptions;
  runRootDir: string;
  width: number;
  windows: PixelRect[];
  runtime?: "koharu" | "ballons" | "qwen" | "local-extra";
};

export async function runKoharuInpaint({
  bitmap,
  getWorker,
  height,
  mask,
  runOptions,
  runRootDir,
  width,
  windows,
  runtime = "koharu",
}: KoharuInpaintRunnerArgs): Promise<void> {
  const runDir = join(
    runRootDir,
    `${runtime}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  );
  await mkdir(runDir, { recursive: true });

  try {
    const paths = {
      inputPath: join(runDir, "input.png"),
      maskPath: join(runDir, "mask.png"),
      bubblePath: join(runDir, "bubble.png"),
      outputPath: join(runDir, "output.png"),
    };
    const processSize = { width, height };
    await writePngFromBitmap(
      paths.inputPath,
      bitmap,
      width,
      height,
      processSize,
    );
    await writePngFromMask(paths.maskPath, mask, width, height, processSize);
    await writePngFromMask(
      paths.bubblePath,
      runOptions.bubbleMask ?? new Uint8Array(width * height),
      width,
      height,
      processSize,
    );

    await getWorker().inpaint(
      {
        input: paths.inputPath,
        mask: paths.maskPath,
        bubbleMask: paths.bubblePath,
        output: paths.outputPath,
        windows: windows.map((rect) => [
          rect.x,
          rect.y,
          rect.x + rect.w,
          rect.y + rect.h,
        ]),
        maxPixels: runOptions.maxPixels,
      },
      runOptions.signal,
    );

    const generated = await readGeneratedBitmap(
      paths.outputPath,
      width,
      height,
    );
    if (runOptions.compositeMasks) {
      compositeGeneratedPageWithWindowMasks({
        bitmap,
        compositeConstraints: runOptions.compositeConstraints,
        compositeFeatherPx: runOptions.compositeFeatherPx,
        compositeMasks: runOptions.compositeMasks,
        generated,
        height,
        width,
      });
    } else {
      generated.copy(bitmap, 0, 0, width * height * 4);
    }
  } finally {
    await cleanupRunDir(runDir, runtime);
  }
}

async function cleanupRunDir(
  runDir: string,
  runtime: NonNullable<KoharuInpaintRunnerArgs["runtime"]>,
): Promise<void> {
  if (runtime === "koharu" && process.env.MGT_KEEP_KOHARU_DEBUG === "1") {
    return;
  }
  await safeCleanup(`remove ${runtime} inpainting run directory`, () =>
    rm(runDir, { recursive: true, force: true }),
  );
}
