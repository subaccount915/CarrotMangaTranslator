import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { z } from "zod";

const absolutePath = z.string().refine(isAbsolute);
const runtimeSchema = z
  .object({
    python: absolutePath,
    source: absolutePath,
    weights: absolutePath,
    patchMatchLibraries: absolutePath.optional(),
    ctdPythonPackages: absolutePath.optional(),
  })
  .strict();

export type BallonsRuntimeConfig = z.infer<typeof runtimeSchema>;

export async function readBallonsRuntime(
  dataRoot: string,
  signal?: AbortSignal,
): Promise<BallonsRuntimeConfig> {
  const path = join(
    dataRoot,
    "models",
    "inpainting",
    "ballons",
    "runtime.json",
  );
  try {
    return runtimeSchema.parse(
      JSON.parse(await readFile(path, { encoding: "utf8", signal })),
    );
  } catch (error) {
    signal?.throwIfAborted();
    throw new Error(
      `BallonsTranslator runtime is missing or invalid. Check ${path}.`,
      { cause: error },
    );
  }
}
