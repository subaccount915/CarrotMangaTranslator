import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChapterSnapshot, MangaPage } from "../../shared/libraryTypes";
import type { PageWorkflowStage } from "../../shared/pageWorkflowStages";
import { createPageWorkflowPlan } from "../../shared/pageWorkflowTypes";
import {
  buildReviewRows,
  parseReviewTable,
  serializeReviewRows,
  type ReviewRow,
} from "../../shared/reviewTable";
import type { AppPaths } from "../appPaths";
import { createPageWorkflowRuntime } from "../pageWorkflow/pageWorkflowRuntime";
import { createDefaultWholePagePipelineDependencies } from "../pipeline/wholePagePipelinePorts";
import { getDefaultAppSettings } from "../settingsStore";
import { decodeImageThroughRuntime } from "../simplePageRuntime";
import type { MangaCliOptions } from "./translateMangaOptions";
import { reuseCliReviewRows } from "./mangaCliReviewReplay";
import {
  parseMangaArchiveChapterTitle,
  reconcileMangaCliTitle,
} from "./mangaCliChapterTitle";
import { seedMangaCliTitleTranslations } from "./mangaCliTitleTranslation";

export async function createMangaCliWorkflow(
  paths: AppPaths,
  options: MangaCliOptions,
  workspace: string,
  signal: AbortSignal,
) {
  const defaults = await getDefaultAppSettings({
    ...process.env,
    MANGA_TRANSLATOR_OCR_PIPELINE: options.ocr,
    MANGA_TRANSLATOR_SOURCE_LANGUAGE: options.source,
    MANGA_TRANSLATOR_TARGET_LANGUAGE: options.target,
    MANGA_TRANSLATOR_INPAINTING_MODEL: options.inpaint,
  });
  const settings = {
    ...defaults,
    inpainting: { ...defaults.inpainting, maskDetector: options.maskDetector },
  };
  const plan = {
    ...createPageWorkflowPlan(["detect", "ocr", "erase", "layout"]),
    cumulative: false,
    autoFont: false,
    bubbleLayout: options.inpaint === "flux-klein",
    naturalLayout: true,
  };
  const decodeImage = (image: string, abort?: AbortSignal) =>
    decodeImageThroughRuntime(paths.runtimeDir, image, abort);
  const readTitle = createCliTitleReader(paths, options, signal, decodeImage);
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
          const result = await runtime.execute(name, chapter, page);
          completed.push(
            name === "ocr" && index === 0
              ? await readTitle(chapter.title, result, (candidate) =>
                  runtime.execute("ocr", chapter, candidate),
                )
              : result,
          );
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

function createCliTitleReader(
  paths: AppPaths,
  options: MangaCliOptions,
  signal: AbortSignal,
  decode: Parameters<typeof reconcileMangaCliTitle>[0]["decode"],
) {
  return (
    name: string,
    page: MangaPage,
    recognize: (page: MangaPage) => Promise<MangaPage>,
  ) => {
    const title =
      options.source === "ja" &&
      !options.reuseReview &&
      parseMangaArchiveChapterTitle(name);
    if (!title) return page;
    return reconcileMangaCliTitle({
      title,
      page,
      paths,
      signal,
      decode,
      recognize,
      allowCtd: options.maskDetector === "hybrid",
    });
  };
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
  if (options.reuseReview) {
    signal.throwIfAborted();
    const previous = parseReviewTable(
      await readFile(options.reuseReview, { encoding: "utf8", signal }),
      "tsv",
    );
    const reused = reuseCliReviewRows(rows, previous);
    await writeFile(translated, serializeReviewRows(reused, "tsv"), { signal });
    return applyCliTranslations(chapter, reused);
  }
  if (!rows.some((row) => row.source_text.trim())) {
    await writeFile(translated, serializeReviewRows(rows, "tsv"));
    return applyCliTranslations(chapter, rows);
  }
  const run = (input: string, output: string, chapterSubtitle?: boolean) =>
    runCliReviewTranslation(
      repoRoot,
      options,
      signal,
      input,
      output,
      chapterSubtitle,
    );
  const prepared =
    options.source === "ja" && options.target === "ko"
      ? await seedMangaCliTitleTranslations(chapter, rows, (pending) =>
          translateTemporaryReview(pending, signal, (input, output) =>
            run(input, output, true),
          ),
        )
      : rows;
  if (prepared === rows) {
    await run(input, translated);
  } else {
    const remaining = prepared.some(
      (row) => row.source_text.trim() && !row.translated_text.trim(),
    );
    const results = remaining
      ? await translateTemporaryReview(prepared, signal, run)
      : prepared;
    await writeFile(translated, serializeReviewRows(results, "tsv"), {
      signal,
    });
  }
  const results = parseReviewTable(await readFile(translated, "utf8"), "tsv");
  return applyCliTranslations(chapter, results);
}

async function translateTemporaryReview(
  rows: ReviewRow[],
  signal: AbortSignal,
  translate: (input: string, output: string) => Promise<void>,
): Promise<ReviewRow[]> {
  const temporary = await mkdtemp(join(tmpdir(), "carrot-manga-title-"));
  try {
    const input = join(temporary, "ocr.tsv");
    const output = join(temporary, "translated.tsv");
    await writeFile(input, serializeReviewRows(rows, "tsv"), { signal });
    await translate(input, output);
    return parseReviewTable(await readFile(output, "utf8"), "tsv");
  } finally {
    await rm(temporary, { force: true, recursive: true });
  }
}

async function runCliReviewTranslation(
  repoRoot: string,
  options: MangaCliOptions,
  signal: AbortSignal,
  input: string,
  translated: string,
  chapterSubtitle?: boolean,
) {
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
      chapterSubtitle ? "--chapter-subtitle" : "--verify-dialogue",
    ],
    signal,
  );
}

function applyCliTranslations(
  chapter: ChapterSnapshot,
  rows: ReviewRow[],
): ChapterSnapshot {
  const translations = new Map(rows.map((row) => [row.block_id, row]));
  return {
    ...chapter,
    pages: chapter.pages.map((page) => ({
      ...page,
      blocks: page.blocks.map((block) => {
        const row = translations.get(block.id);
        const translatedText = row?.translated_text.trim() ?? "";
        if (block.sourceText.trim() && !translatedText)
          throw new Error(`Missing translation for ${page.name}/${block.id}`);
        const replace = Boolean(
          translatedText && translatedText !== block.sourceText.trim(),
        );
        return {
          ...block,
          translatedText: replace ? translatedText : "",
          ...(row?.review_status === "needs_review"
            ? {
                reviewStatus: "needs_review" as const,
                reviewNote: row.review_note,
              }
            : {}),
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
