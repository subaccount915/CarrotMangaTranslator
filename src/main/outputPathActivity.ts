import { realpath } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import type { AppActivityResource } from "../shared/appActivityTypes";

export async function outputPathResource(
  path: string,
  directory = false,
): Promise<AppActivityResource> {
  const canonical = directory
    ? await canonicalOutputPath(path)
    : resolve(await canonicalOutputPath(dirname(path)), basename(path));
  const normalized = (
    process.platform === "win32" ? canonical.toLowerCase() : canonical
  ).replaceAll("\\", "/");
  return {
    kind: "output-path",
    scope: directory ? `${normalized}/**` : normalized,
    access: "write",
  };
}

export async function canonicalOutputPath(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT"))
      throw error;
    const absolute = resolve(path);
    const parent = dirname(absolute);
    return parent === absolute
      ? absolute
      : resolve(await canonicalOutputPath(parent), basename(absolute));
  }
}
