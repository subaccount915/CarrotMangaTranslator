import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ChapterSnapshot, MangaPage } from "../../shared/libraryTypes";
import type { PageWorkflowStage } from "../../shared/pageWorkflowStages";
import { createPageWorkflowPlan } from "../../shared/pageWorkflowTypes";
import {
  buildReviewRows,
  parseReviewTable,
  serializeReviewRows,
} from "../../shared/reviewTable";
import type { AppPaths } from "../appPaths";
import { createPageWorkflowRuntime } from "../pageWorkflow/pageWorkflowRuntime";
import { createDefaultWholePagePipelineDependencies } from "../pipeline/wholePagePipelinePorts";
import { getDefaultAppSettings } from "../settingsStore";
import { decodeImageThroughRuntime } from "../simplePageRuntime";
import type { MangaCliOptions } from "./translateMangaOptions";

export async function createMangaCliWorkflow(
  paths: AppPaths,
  options: MangaCliOptions,
  workspace: string,
  signal: AbortSignal,
) {
  const settings = await getDefaultAppSettings({
    ...process.env,
    MANGA_TRANSLATOR_OCR_PIPELINE: options.ocr,
    MANGA_TRANSLATOR_SOURCE_LANGUAGE: options.source,
    MANGA_TRANSLATOR_TARGET_LANGUAGE: options.target,
    MANGA_TRANSLATOR_INPAINTING_MODEL: options.inpaint,
  });
  const plan = {
    ...createPageWorkflowPlan(["detect", "ocr", "erase", "layout"]),
    cumulative: false,
    autoFont: false,
    bubbleLayout: options.inpaint === "flux-klein",
    naturalLayout: true,
  };
  const decodeImage = (image: string, abort?: AbortSignal) =>
    decodeImageThroughRuntime(paths.runtimeDir, image, abort);
  const runtime = createPageWorkflowRuntime({
    runId: "manga-cli",
    plan,
    rules: {},
    settings,
    paths,
    signal,
    emit: (event) => {
      if (event.progressText) console.log(event.progressText);
    },
    dependencies: createDefaultWholePagePipelineDependencies(paths),
    runPaths: async () => ({
      chapterDir: workspace,
      runDir: join(workspace, "recognition"),
    }),
    decodeImage,
  });
  const stage = async (chapter: ChapterSnapshot, name: PageWorkflowStage) => {
    console.log(`Starting ${name}`);
    const pages = await runtime.group(name, async () => {
      await runtime.prepareStage(name, chapter, chapter.pageOrder);
      const completed: MangaPage[] = [];
      for (const [index, page] of chapter.pages.entries()) {
        signal.throwIfAborted();
        console.log(
          `${name} ${index + 1}/${chapter.pages.length} ${page.name}`,
        );
        try {
          completed.push(await runtime.execute(name, chapter, page));
        } catch (error) {
          throw new Error(`${name} failed on ${page.name}`, { cause: error });
        }
      }
      return completed;
    });
    await runtime.finishStage();
    return { ...chapter, pages };
  };
  return { stage, decodeImage, close: runtime.dispose };
}

export async function translateMangaBlocks(
  chapter: ChapterSnapshot,
  output: string,
  repoRoot: string,
  options: MangaCliOptions,
  signal: AbortSignal,
): Promise<ChapterSnapshot> {
  const input = join(output, "ocr.tsv");
  const translated = join(output, "translated.tsv");
  const rows = buildReviewRows(chapter);
  await writeFile(input, serializeReviewRows(rows, "tsv"));
  if (!rows.some((row) => row.source_text.trim())) {
    await writeFile(translated, serializeReviewRows(rows, "tsv"));
    return applyCliTranslations(chapter, new Map());
  }
  const node = process.env.MGT_BATCH_NODE;
  if (!node)
    throw new Error("Start this command with npm run translate:manga.");
  await runMangaCliChild(
    node,
    [
      join(repoRoot, "scripts/translate-ocr.cjs"),
      "--input",
      input,
      "--output",
      translated,
      "--engine",
      options.engine,
      "--model",
      options.model,
      "--source-lang",
      options.source,
      "--target-lang",
      options.target,
      ...(options.baseUrl ? ["--base-url", options.baseUrl] : []),
    ],
    signal,
  );
  const results = parseReviewTable(await readFile(translated, "utf8"), "tsv");
  return applyCliTranslations(
    chapter,
    new Map(results.map((row) => [row.block_id, row.translated_text])),
  );
}

function applyCliTranslations(
  chapter: ChapterSnapshot,
  translations: ReadonlyMap<string, string>,
): ChapterSnapshot {
  return {
    ...chapter,
    pages: chapter.pages.map((page) => ({
      ...page,
      blocks: page.blocks.map((block) => {
        const translatedText = translations.get(block.id)?.trim() ?? "";
        if (block.sourceText.trim() && !translatedText)
          throw new Error(`Missing translation for ${page.name}/${block.id}`);
        const replace = Boolean(
          translatedText && translatedText !== block.sourceText.trim(),
        );
        return {
          ...block,
          translatedText: replace ? translatedText : "",
          inpaintExcluded: !replace,
          renderDirection: "horizontal",
          autoFitText: true,
        };
      }),
    })),
  };
}

export function runMangaCliChild(
  command: string,
  args: string[],
  signal: AbortSignal,
) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit", signal });
    let childError: Error | undefined;
    child.once("error", (error) => {
      childError = error;
    });
    child.once("close", (code, killedBy) => {
      if (childError) reject(childError);
      else if (code === 0) resolve();
      else reject(new Error(`${command} exited with ${code ?? killedBy}.`));
    });
  });
}
