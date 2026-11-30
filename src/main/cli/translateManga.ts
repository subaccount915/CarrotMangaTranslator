import { app } from "electron";
import { constants, existsSync } from "node:fs";
import {
  copyFile,
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  rmdir,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { inspect } from "node:util";
import { PNG } from "pngjs";
import type { ChapterSnapshot } from "../../shared/libraryTypes";
import { configureBatchAppPaths } from "../appPaths";
import {
  registerImageProtocolHandler,
  registerImageProtocolScheme,
} from "../imageProtocol";
import { createPageExportRenderSession } from "../pageExport";
import { writeMangaEditableWork } from "./mangaCliEditableWork";
import {
  materializeMangaInput,
  prepareMangaInput,
  resolveMangaOutput,
} from "./mangaCliInput";
import {
  createMangaCliWorkflow,
  runMangaCliChild,
  translateMangaBlocks,
} from "./mangaCliWorkflow";
import {
  readMangaCliOptions,
  type MangaCliOptions,
} from "./translateMangaOptions";

async function main() {
  const options = readMangaCliOptions(process.argv.slice(2));
  if (!options) return;
  const workspace = process.env.MGT_BATCH_WORKSPACE;
  if (!workspace)
    throw new Error("Start this command with npm run translate:manga.");
  const controller = new AbortController();
  const cancel = () =>
    controller.abort(new Error("Manga translation cancelled."));
  process.stdin.once("end", cancel);
  process.stdin.resume();
  registerImageProtocolScheme();
  app.setPath("userData", workspace);
  app.commandLine.appendSwitch("disable-gpu-shader-disk-cache");
  if (process.platform === "darwin") app.setActivationPolicy("accessory");
  app.on("window-all-closed", () => {});
  try {
    await app.whenReady();
    await translateManga(options, workspace, controller.signal);
  } catch (error) {
    if (controller.signal.aborted)
      throw new Error("Manga translation cancelled.", { cause: error });
    throw error;
  } finally {
    process.stdin.removeListener("end", cancel);
    process.stdin.pause();
  }
}

async function translateManga(
  options: MangaCliOptions,
  workspace: string,
  signal: AbortSignal,
) {
  await runMangaCliChild("cwebp", ["-version"], signal);
  await runMangaCliChild("dwebp", ["-version"], signal);
  const output = await resolveMangaOutput(options.outputDir);
  const draft = await prepareMangaInput(options.input, output);
  const paths = configureBatchAppPaths(workspace, options.resourcesDir);
  configureNativeTools(paths.toolsDir);
  await mkdir(paths.libraryDir);
  registerImageProtocolHandler();
  if (existsSync(output)) throw new Error(`Output already exists: ${output}`);
  await mkdir(dirname(output), { recursive: true });
  const staging = await mkdtemp(
    join(dirname(output), ".carrot-manga-results-"),
  );
  try {
    const chapter = await materializeMangaInput(
      options.firstPageOnly
        ? { ...draft, pages: draft.pages.slice(0, 1) }
        : draft,
      paths.libraryDir,
      signal,
    );
    const workflow = await createMangaCliWorkflow(
      paths,
      options,
      workspace,
      signal,
    );
    try {
      const detected = await workflow.stage(chapter, "detect");
      const recognized = await workflow.stage(detected, "ocr");
      const translated = await translateMangaBlocks(
        recognized,
        staging,
        paths.repoRoot,
        options,
        signal,
      );
      const erased = await workflow.stage(translated, "erase");
      const typeset = await workflow.stage(erased, "layout");
      await renderWebpPages(
        typeset,
        staging,
        workspace,
        workflow.decodeImage,
        signal,
      );
      await writeRunReport(staging, options, typeset);
      await writeMangaEditableWork(
        typeset,
        join(staging, "editable.mgtshare"),
        signal,
      );
    } finally {
      await workflow.close();
    }
    signal.throwIfAborted();
    await publishResults(staging, output);
    console.log(
      `Saved ${chapter.pages.length} lossless WebP pages to ${output}`,
    );
  } finally {
    await rm(staging, { force: true, recursive: true });
  }
}

function configureNativeTools(toolsDir: string) {
  const suffix = process.platform === "win32" ? ".exe" : "";
  const koharu = join(
    toolsDir,
    "mgt-koharu-inpaint-runner",
    `mgt-koharu-inpaint-runner${suffix}`,
  );
  if (existsSync(koharu)) process.env.MGT_KOHARU_RUNNER_EXE ??= koharu;
  if (existsSync(toolsDir)) process.env.MGT_FLUX_KLEIN_TOOLS_DIR ??= toolsDir;
}

async function publishResults(staging: string, output: string) {
  const entries = await readdir(staging);
  const published: string[] = [];
  await mkdir(output);
  try {
    for (const name of entries) {
      const destination = join(output, name);
      await copyFile(join(staging, name), destination, constants.COPYFILE_EXCL);
      published.push(destination);
    }
  } catch (error) {
    try {
      for (const file of published) await unlink(file);
      await rmdir(output);
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        "Could not publish or clean up manga output.",
        { cause: cleanupError },
      );
    }
    throw error;
  }
}

function writeRunReport(
  staging: string,
  options: MangaCliOptions,
  chapter: ChapterSnapshot,
) {
  const { input, model, engine, ocr, inpaint, source, target } = options;
  const pages = chapter.pages.map((page, index) => ({
    source: page.name,
    output: pageFileName(index),
    detectedBlocks: page.blocks.length,
    recognizedBlocks: page.blocks.filter((block) => block.sourceText.trim())
      .length,
    typesetBlocks: page.blocks.filter((block) => block.translatedText.trim())
      .length,
  }));
  const report = {
    input,
    model,
    engine,
    ocr,
    inpaint,
    maskDetector: options.maskDetector,
    ...(options.reuseReview ? { reusedReview: options.reuseReview } : {}),
    ...(options.firstPageOnly ? { firstPageOnly: true } : {}),
    source,
    target,
    format: "lossless-webp",
    pixelsVerified: true,
    pages,
  };
  return writeFile(
    join(staging, "run-report.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
}

async function renderWebpPages(
  chapter: ChapterSnapshot,
  output: string,
  workspace: string,
  decodeFallback: Parameters<
    typeof createPageExportRenderSession
  >[0]["decodeFallback"],
  signal: AbortSignal,
) {
  const renderer = await createPageExportRenderSession({
    dataRoot: workspace,
    decodeFallback,
  });
  const cancel = () => renderer.cancel?.();
  signal.addEventListener("abort", cancel, { once: true });
  const png = join(workspace, "render.png");
  const decoded = join(workspace, "webp-decoded.png");
  try {
    for (const [index, page] of chapter.pages.entries()) {
      signal.throwIfAborted();
      console.log(`render ${index + 1}/${chapter.pages.length} ${page.name}`);
      const buffer = await renderer.renderPage(page, {
        format: "png",
        resolutionMode: "original",
      });
      await writeFile(png, buffer, { signal });
      const webp = join(output, pageFileName(index));
      await runMangaCliChild(
        "cwebp",
        ["-quiet", "-lossless", "-exact", "-metadata", "icc", png, "-o", webp],
        signal,
      );
      await verifyWebpPixels(webp, decoded, buffer, signal);
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    renderer.close();
  }
}

async function verifyWebpPixels(
  webp: string,
  decoded: string,
  source: Buffer,
  signal: AbortSignal,
) {
  await runMangaCliChild("dwebp", ["-quiet", webp, "-o", decoded], signal);
  const original = PNG.sync.read(source);
  const restored = PNG.sync.read(await readFile(decoded, { signal }));
  if (
    original.width !== restored.width ||
    original.height !== restored.height ||
    !original.data.equals(restored.data)
  ) {
    throw new Error(`WebP pixels differ from the rendered PNG: ${webp}`);
  }
}

function pageFileName(index: number) {
  return `${String(index + 1).padStart(4, "0")}.webp`;
}

void main().then(
  () => app.exit(0),
  (error: unknown) => {
    console.error(inspect(error, { depth: 5, colors: false }));
    app.exit(1);
  },
);
