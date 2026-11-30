const { spawn } = require("node:child_process");
const { existsSync } = require("node:fs");
const { mkdir, readdir, readFile, writeFile } = require("node:fs/promises");
const { basename, extname, resolve } = require("node:path");
const { parseArgs } = require("node:util");
const {
  buildFaithfulTranslationRules,
} = require("../src/main/runtime/prompts/translation-rules.cjs");
const {
  translateJapaneseChapterSubtitle,
} = require("./manga-chapter-subtitle.cjs");
const { verifyMangaDialogue } = require("./manga-ocr-fidelity.cjs");
const {
  escapeHtml,
  wrapChapter,
  readTranslation,
} = require("./ocr-translation-html.cjs");

/** @typedef {NonNullable<ReturnType<typeof readOptions>>[number]} TranslationConfig */
/** @typedef {import("../src/shared/reviewTable").ReviewRow} ReviewRow */

const engines = {
  plamo: {
    url: "http://127.0.0.1:1234/v1",
    model: "plamo-3-translate-8b",
  },
  gemma: {
    url: "http://127.0.0.1:18182/v1",
    model: "gemma-4-31b-qat",
  },
  qwen: {
    url: "http://127.0.0.1:1234/api/v1",
    model: "huihui-qwen3.8-27b-abliterated",
  },
  raon: { url: "http://127.0.0.1:18183/v1", model: "Raon-1-nano" },
  deeplx: { url: "http://127.0.0.1:1188", model: "" },
  m2m100: { url: "", model: "facebook/m2m100_418M" },
  sugoi: { url: "", model: "" },
  chatgpt: { url: "", model: "" },
};

const defaultComparison = [
  { engine: "chatgpt", name: "ChatGPT" },
  { engine: "gemma", name: "Gemma" },
  { engine: "deeplx", name: "DLX" },
  { engine: "qwen", name: "Qwen" },
];

const languageNames = new Intl.DisplayNames(["en"], { type: "language" });
const translationTokenLimit = 4096;
const usage = [
  "npm run translate:ocr -- --engine plamo|gemma|qwen|raon|deeplx|m2m100|sugoi|chatgpt --input ocr.tsv --output translated.tsv",
  "npm run translate:ocr -- --engine qwen --input-dir ./ocr --output-dir ./translated",
  "npm run translate:ocr -- --input ocr.tsv --output-dir ./translated --compare",
  "Repeat --input or --engine with --output-dir. Use --retranslate to compare existing rows.",
  "Use --note FILE to include project terminology and notes.",
  `Without --engine, --compare runs ${defaultComparison.map(({ name }) => name).join(", ")} in ranked order.`,
  "Optional: --base-url URL --model ID --source-lang ja --target-lang ko",
  "Use a CarrotMangaTranslator CSV/TSV review export. Run npm run compile:electron first.",
].join("\n");

function readOptions() {
  const { values } = parseArgs({
    options: {
      engine: { type: "string", multiple: true },
      note: { type: "string" },
      "chapter-subtitle": { type: "boolean" },
      "verify-dialogue": { type: "boolean" },
      retranslate: { type: "boolean" },
      compare: { type: "boolean" },
      input: { type: "string", multiple: true },
      "input-dir": { type: "string" },
      output: { type: "string" },
      "output-dir": { type: "string" },
      "base-url": { type: "string" },
      model: { type: "string" },
      "source-lang": { type: "string", default: "ja" },
      "target-lang": { type: "string", default: "ko" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(usage);
    return null;
  }
  const {
    engine: selected = values.compare
      ? defaultComparison.map(({ engine }) => engine)
      : [],
    input: inputs = [],
    output,
  } = values;
  const inputDir = values["input-dir"];
  const outputDir = values["output-dir"];
  if (
    !selected.length ||
    (values.compare && !outputDir) ||
    selected.some((engine) => !Object.hasOwn(engines, engine)) ||
    new Set(selected).size !== selected.length ||
    Boolean(inputs.length) === Boolean(inputDir) ||
    Boolean(output) === Boolean(outputDir) ||
    (output && inputs.length !== 1)
  ) {
    throw new Error(usage);
  }
  if (inputDir && outputDir && resolve(inputDir) === resolve(outputDir)) {
    throw new Error("Use a different directory for batch output.");
  }
  const source = values["source-lang"];
  const target = values["target-lang"];
  if (![source, target].every((code) => /^[a-z]{2,3}$/.test(code))) {
    throw new Error("Use lowercase language codes such as ja and ko.");
  }
  if (
    selected.length > 1 &&
    [output, values.model, values["base-url"]].some(Boolean)
  ) {
    throw new Error(
      "Use --output-dir and engine defaults when selecting multiple engines.",
    );
  }
  return selected.map((value, index) => {
    const engine = /** @type {keyof typeof engines} */ (value);
    const defaults = engines[engine];
    const address = values["base-url"] ?? defaults.url;
    return {
      engine,
      inputs,
      inputDir,
      output,
      outputDir,
      source,
      target,
      model: values.model ?? defaults.model,
      note: values.note,
      verifyDialogue:
        values["verify-dialogue"] &&
        engine === "gemma" &&
        source === "ja" &&
        target === "ko",
      chapterSubtitle:
        values["chapter-subtitle"] &&
        source === "ja" &&
        target === "ko" &&
        !["plamo", "deeplx", "m2m100"].includes(engine),
      retranslate: values.retranslate,
      compare: values.compare,
      comparisonLabel: values.engine
        ? engine
        : `${index + 1}위 ${defaultComparison[index].name}`,
      endpoint: address ? resolveEndpoint(address, engine) : "",
    };
  });
}

/** @param {string} address @param {keyof typeof engines} engine */
function resolveEndpoint(address, engine) {
  const baseUrl = new URL(address);
  if (
    !["127.0.0.1", "localhost", "[::1]"].includes(baseUrl.hostname) ||
    !["http:", "https:"].includes(baseUrl.protocol) ||
    baseUrl.username ||
    baseUrl.password ||
    baseUrl.search ||
    baseUrl.hash
  ) {
    throw new Error("Use a loopback model API address.");
  }
  const endpoint =
    engine === "qwen"
      ? "/chat"
      : engine === "deeplx"
        ? "/translate"
        : "/chat/completions";
  return baseUrl.href.replace(/\/+$/, "") + endpoint;
}

/** @param {TranslationConfig} config */
async function planFiles(config) {
  let inputs = config.inputs;
  if (config.inputDir) {
    const dir = config.inputDir;
    const entries = await readdir(dir, { withFileTypes: true });
    inputs = entries
      .filter((entry) => entry.isFile() && /\.(csv|tsv)$/i.test(entry.name))
      .map((entry) => resolve(dir, entry.name))
      .sort();
  }
  if (!inputs.length) throw new Error("No CSV/TSV review files were found.");

  const files = inputs.map((input) => {
    const name = basename(input, extname(input));
    const output =
      config.output ??
      resolve(
        config.outputDir ?? ".",
        `${name}-${config.engine}-${config.target}.tsv`,
      );
    return { input: resolve(input), output: resolve(output) };
  });
  const inputPaths = new Set(files.map((file) => file.input));
  const outputPaths = new Set();
  for (const file of files) {
    if (inputPaths.has(file.output)) {
      throw new Error(`Use a different path for the output: ${file.output}`);
    }
    const key = file.output.normalize("NFC").toLowerCase();
    if (outputPaths.has(key)) {
      throw new Error(`Inputs map to the same output file: ${file.output}`);
    }
    outputPaths.add(key);
  }
  if (config.outputDir) await mkdir(config.outputDir, { recursive: true });
  return files;
}

/** @param {string} output @param {string[]} ids */
function restoreM2mDocument(output, ids) {
  const segments = /** @type {string[]} */ (JSON.parse(output));
  if (segments.length !== ids.length) {
    throw new Error(
      `M2M100 returned ${segments.length} blocks instead of ${ids.length}.`,
    );
  }
  return wrapChapter(
    segments
      .map((segment, index) => {
        if (!segment.trim())
          throw new Error(
            `M2M100 returned an empty translation for block ${ids[index]}.`,
          );
        return `<p id="${ids[index]}">${escapeHtml(segment)}</p>`;
      })
      .join("\n"),
    "번역",
  );
}

/** @param {string} command @param {string[]} args @param {string} input */
function runLocal(command, args, input) {
  return new Promise((resolveResult, reject) => {
    const child = spawn(command, args, { timeout: 900_000 });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (text) => {
      stdout += text;
    });
    child.stderr.setEncoding("utf8").on("data", (text) => {
      stderr += text;
    });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (code === 0) resolveResult(stdout.trim());
      else
        reject(
          new Error(
            `${command} exited with ${code ?? signal}: ${stderr.trim().slice(-1500)}`,
          ),
        );
    });
    child.stdin.on("error", (error) => {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== "EPIPE")
        reject(error);
    });
    child.stdin.end(input);
  });
}

/** @param {TranslationConfig} config @param {string} instruction @param {string} input */
async function translateDocument(config, instruction, input) {
  if (config.engine === "m2m100") {
    return runLocal(
      process.env.CARROT_M2M100_PYTHON ?? "python3",
      [
        resolve(__dirname, "translate-m2m100.py"),
        config.model,
        config.source,
        config.target,
      ],
      input,
    );
  }
  if (config.engine === "chatgpt") {
    return runLocal(
      "codex",
      [
        "-a",
        "never",
        "exec",
        "--ephemeral",
        "--ignore-user-config",
        "--ignore-rules",
        "--skip-git-repo-check",
        "--sandbox",
        "read-only",
        ...(config.model ? ["--model", config.model] : []),
        "-",
      ],
      `Translate directly. Do not use tools.\n\n${instruction}\n\n${input}`,
    );
  }
  return translateRemoteDocument(config, instruction, input);
}

/** @param {TranslationConfig} config @param {string} instruction @param {string} input */
function buildRemoteRequest(config, instruction, input) {
  const messages = [
    { role: "system", content: instruction },
    { role: "user", content: input },
  ];
  if (config.engine === "raon") {
    return {
      model: config.model,
      messages,
      temperature: 0.1,
      presence_penalty: 1.5,
      max_tokens: 8192,
      chat_template_kwargs: { enable_thinking: true },
    };
  }
  return config.engine === "qwen"
    ? {
        model: config.model,
        input,
        system_prompt: instruction,
        temperature: 0,
        max_output_tokens: translationTokenLimit,
        reasoning: "off",
        store: false,
      }
    : config.engine === "deeplx"
      ? {
          text: input,
          source_lang: config.source.toUpperCase(),
          target_lang: config.target.toUpperCase(),
        }
      : {
          model: config.model,
          messages,
          temperature: 0,
          max_tokens: translationTokenLimit,
          ...(config.engine === "plamo"
            ? { stop: ["<|plamo:tag|>", "<|plamo:bos|>"] }
            : { chat_template_kwargs: { enable_thinking: false } }),
        };
}

/** @param {TranslationConfig} config @param {string} instruction @param {string} input */
async function translateRemoteDocument(config, instruction, input) {
  if (!config.endpoint || (config.engine === "sugoi" && !config.model)) {
    throw new Error(
      "Provide --base-url and --model for your Japanese-to-Korean custom Sugoi server.",
    );
  }
  const apiKey =
    config.engine === "deeplx"
      ? process.env.CARROT_DEEPLX_TOKEN
      : process.env.CARROT_OCR_API_KEY;
  const request = buildRemoteRequest(config, instruction, input);
  const response = await fetch(config.endpoint, {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(900_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  if (config.engine === "deeplx") return readDeepLxTranslation(data);
  const result = data.choices?.[0];
  const output =
    config.engine === "qwen"
      ? /** @type {{type: string, content: string}[]} */ (data.output ?? [])
          .filter((item) => item.type === "message")
          .map((item) => item.content)
          .join("\n")
      : result?.message?.content;
  if (
    !output?.trim() ||
    result?.finish_reason === "length" ||
    data.stats?.total_output_tokens >=
      (request.max_tokens ?? translationTokenLimit)
  ) {
    throw new Error("The model returned an empty or truncated chapter.");
  }
  return output;
}

/** @param {{code?: number, message?: string, data?: string}} data */
function readDeepLxTranslation(data) {
  if (data.code !== 200 || typeof data.data !== "string") {
    throw new Error(
      `DeepLX ${data.code}: ${data.message ?? "No translation returned"}`,
    );
  }
  return data.data;
}

/** @param {TranslationConfig} config @param {ReviewRow[]} rows */
async function translateAndVerifyRows(config, rows) {
  const unchanged = new Set(
    config.retranslate
      ? []
      : rows.filter(({ translated_text }) => translated_text.trim()),
  );
  const completed = await translateRows(config, rows);
  if (config.verifyDialogue)
    await verifyMangaDialogue(rows, unchanged, (instruction, input) =>
      translateDocument(config, instruction, input),
    );
  return completed;
}

/** @param {TranslationConfig} config @param {ReviewRow[]} rows */
async function translateRows(config, rows) {
  /** @type {Map<string, ReviewRow[]>} */
  const chapters = new Map();
  for (const row of rows) {
    if (!row.source_text.trim()) continue;
    const chapterRows = chapters.get(row.chapter_id);
    if (chapterRows) chapterRows.push(row);
    else chapters.set(row.chapter_id, [row]);
  }
  const translatesOnly = ["plamo", "deeplx", "m2m100"].includes(config.engine);
  const prompt = translatesOnly
    ? ""
    : await readFile(
        resolve(__dirname, "ocr-translation-faithful-prompt.txt"),
        "utf8",
      );
  const note =
    !translatesOnly && config.note ? await readFile(config.note, "utf8") : "";
  const instruction =
    config.engine === "plamo"
      ? `[plamo-translate]\nsource_lang=${config.source}\ntarget_lang=${config.target}`
      : `Translate from ${languageNames.of(config.source)} to ${languageNames.of(config.target)}.\n${buildFaithfulTranslationRules({ sourceLanguage: config.source, targetLanguage: config.target })}\n\n${prompt.replace("{{note}}", () => note)}`;
  let completed = 0;
  for (const [chapter, chapterRows] of chapters) {
    const pending = chapterRows.filter(
      (row) => config.retranslate || !row.translated_text.trim(),
    );
    if (!pending.length) continue;
    const blockIds = chapterRows.map((row) => row.block_id);
    if (
      blockIds.some((id) => !id.trim()) ||
      new Set(blockIds).size !== blockIds.length
    ) {
      throw new Error(
        `Chapter ${chapter} has missing or duplicate OCR block IDs.`,
      );
    }
    // Use short document IDs so models spend their context on dialogue.
    // The validated positions map back to the untouched review-table IDs.
    const ids = chapterRows.map((_, index) => `b${index + 1}`);
    const blocks = chapterRows
      .map((row, i) => `<p id="${ids[i]}">${escapeHtml(row.source_text)}</p>`)
      .join("\n");
    const existing = chapterRows.flatMap((row, i) =>
      !config.retranslate && row.translated_text.trim()
        ? [`<p id="${ids[i]}">${escapeHtml(row.translated_text)}</p>`]
        : [],
    );
    const source = wrapChapter(blocks, translatesOnly ? "번역" : "원문");
    const input =
      config.engine === "m2m100"
        ? JSON.stringify({
            blocks: chapterRows.map((row) => row.source_text),
            keep: chapterRows.map(
              (row) =>
                config.source === "ja" &&
                !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(
                  row.source_text,
                ),
            ),
          })
        : translatesOnly
          ? source
          : `${source}\n<main id="번역">\n${existing.join("\n")}`;
    console.log(
      `${config.engine}: sending chapter ${chapter} (${ids.length} OCR blocks)`,
    );
    const output = await translateDocument(config, instruction, input);
    const translatedDocument =
      config.engine === "m2m100" ? restoreM2mDocument(output, ids) : output;
    const translations = readTranslation(translatedDocument, ids);
    const pendingSet = new Set(pending);
    chapterRows.forEach((row, i) => {
      if (pendingSet.has(row)) row.translated_text = translations[i];
    });
    completed += pending.length;
  }
  if (!completed)
    throw new Error(
      "No OCR rows to translate. Use --retranslate for an existing translation.",
    );
  return completed;
}

/**
 * @param {string} output
 * @param {ReviewRow[]} source
 * @param {Array<{label: string, rows: ReviewRow[]}>} models
 */
async function writeComparison(output, source, models) {
  const heads = models
    .map(({ label }) => `<th scope="col">${escapeHtml(label)}</th>`)
    .join("");
  const body = source
    .map((row, index) => {
      const translations = models
        .map(
          ({ rows }) => `<td>${escapeHtml(rows[index].translated_text)}</td>`,
        )
        .join("");
      return `<tr><td>${escapeHtml(row.page_name)}</td><td lang="ja">${escapeHtml(row.source_text)}</td>${translations}</tr>`;
    })
    .join("\n");
  const html = `<!doctype html><html lang="ko"><meta charset="utf-8">
<title>OCR 번역 비교</title>
<style>
body{font:1rem/1.5 system-ui,sans-serif;margin:1.5rem}
table{border-collapse:collapse;width:100%}
th,td{border:1px solid #ccc;padding:.6rem;text-align:left;vertical-align:top}
th{position:sticky;top:0;background:#f1f3f5}
td{white-space:pre-wrap;min-width:8rem}
td:first-child{min-width:0}
</style>
<h1>OCR 번역 비교</h1>
<table><thead><tr><th scope="col">페이지</th><th scope="col">원문</th>${heads}</tr></thead>
<tbody>${body}</tbody></table></html>\n`;
  await writeFile(output, html, { flag: "wx" });
}

/** @param {ReviewRow[]} source @param {ReviewRow[]} result */
function isSameReviewSource(source, result) {
  return (
    result.length === source.length &&
    source.every((row, index) => {
      const other = result[index];
      return (
        row.chapter_id === other.chapter_id &&
        row.page_id === other.page_id &&
        row.block_id === other.block_id &&
        row.source_text === other.source_text
      );
    })
  );
}

/**
 * @param {TranslationConfig} config
 * @param {ReviewRow[]} rows
 * @param {string} output
 * @param {typeof import("../src/shared/reviewTable").parseReviewTable} parseReviewTable
 * @param {typeof import("../src/shared/reviewTable").serializeReviewRows} serializeReviewRows
 */
async function prepareReviewOutput(
  config,
  rows,
  output,
  parseReviewTable,
  serializeReviewRows,
) {
  if (existsSync(output)) {
    if (!config.compare) throw new Error(`Output already exists: ${output}`);
    const result = parseReviewTable(await readFile(output, "utf8"), "auto");
    if (!isSameReviewSource(rows, result)) {
      throw new Error(`Existing output has a different OCR source: ${output}`);
    }
    console.log(`Using existing output ${output}`);
    return result;
  }
  const completed = config.chapterSubtitle
    ? await translateJapaneseChapterSubtitle(
        (instruction, source) => translateDocument(config, instruction, source),
        rows,
      )
    : await translateAndVerifyRows(config, rows);
  await writeFile(output, serializeReviewRows(rows, "tsv"), { flag: "wx" });
  console.log(`Saved ${completed} translations to ${output}`);
  return rows;
}

async function main() {
  const configs = readOptions();
  if (!configs) return;
  const reviewModulePath = resolve(__dirname, "../out/shared/reviewTable.js");
  if (!existsSync(reviewModulePath)) {
    throw new Error(
      "Run npm run compile:electron to prepare the review table reader.",
    );
  }
  const { parseReviewTable, serializeReviewRows } =
    /** @type {typeof import("../src/shared/reviewTable")} */ (
      require(reviewModulePath)
    );
  /** @type {Map<string, Array<{label: string, rows: ReviewRow[]}>>} */
  const comparisons = new Map();
  for (const config of configs) {
    const files = await planFiles(config);
    for (const { input, output } of files) {
      try {
        const rows = parseReviewTable(await readFile(input, "utf8"), "auto");
        const result = await prepareReviewOutput(
          config,
          rows,
          output,
          parseReviewTable,
          serializeReviewRows,
        );
        if (config.compare) {
          const models = comparisons.get(input) ?? [];
          models.push({ label: config.comparisonLabel, rows: result });
          comparisons.set(input, models);
        }
      } catch (error) {
        console.error(`${config.engine} / ${input}: ${String(error)}`);
        process.exitCode = 1;
      }
    }
  }
  for (const [input, models] of comparisons) {
    const output = resolve(
      configs[0].outputDir ?? ".",
      `${basename(input, extname(input))}-comparison.html`,
    );
    await writeComparison(output, models[0].rows, models);
    console.log(`Saved comparison to ${output}`);
  }
}

main().catch((error) => {
  console.error(String(error));
  process.exitCode = 1;
});
