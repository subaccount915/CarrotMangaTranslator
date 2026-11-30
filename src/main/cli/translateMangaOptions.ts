import {
  INPAINTING_MODELS,
  INPAINTING_MASK_DETECTORS,
  resolveInpaintingMaskDetector,
} from "../../shared/inpaintingSettingsTypes";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const ballonsLargeInpaintingModel = "lama_large_512px";
const defaultInpaintingModel =
  process.platform === "darwin" && process.arch === "arm64"
    ? ballonsLargeInpaintingModel
    : "flux-klein";

const usage = [
  "npm run translate:manga -- --input <ZIP|image-folder> --output-dir <new-folder> --engine <plamo|gemma|qwen>",
  "  --model <id> (required), --base-url <loopback model API URL>",
  "  --ocr <hayai|hunyuan> (default: hayai)",
  `  --inpaint <${INPAINTING_MODELS.join("|")}> (default: ${defaultInpaintingModel})`,
  `  --mask-detector <${INPAINTING_MASK_DETECTORS.join("|")}> (Ballons LaMa Large defaults to hybrid; Qwen always uses hybrid)`,
  "  --reuse-review <translated.tsv> (reuse translations from matching OCR rows)",
  "  --first-page-only (process the first page with its archive chapter title)",
  "  --source-lang <code> --target-lang <code> (default: ja, ko)",
  "  --resources-dir <installed app Resources folder>",
  "Requires cwebp and dwebp. A local translation model server is required without --reuse-review.",
].join("\n");

export function readMangaCliOptions(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      input: { type: "string" },
      "output-dir": { type: "string" },
      engine: { type: "string" },
      model: { type: "string" },
      "base-url": { type: "string" },
      ocr: { type: "string", default: "hayai" },
      inpaint: { type: "string", default: defaultInpaintingModel },
      "mask-detector": { type: "string" },
      "reuse-review": { type: "string" },
      "first-page-only": { type: "boolean" },
      "source-lang": { type: "string", default: "ja" },
      "target-lang": { type: "string", default: "ko" },
      "resources-dir": { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(usage);
    return null;
  }
  return validateMangaCliOptions(values);
}

function validateMangaCliOptions(
  values: Record<string, string | boolean | undefined>,
) {
  const engine = choice(
    values.engine,
    ["plamo", "gemma", "qwen"] as const,
    "--engine",
  );
  const ocr = choice(values.ocr, ["hayai", "hunyuan"] as const, "--ocr");
  const inpaint = choice(values.inpaint, INPAINTING_MODELS, "--inpaint");
  const requestedMask = values["mask-detector"];
  const modelMask =
    inpaint === ballonsLargeInpaintingModel ? "hybrid" : undefined;
  const maskDetector = resolveInpaintingMaskDetector(
    inpaint,
    requestedMask === undefined
      ? modelMask
      : choice(requestedMask, INPAINTING_MASK_DETECTORS, "--mask-detector"),
  );
  const source = languageCode(values["source-lang"]);
  const target = languageCode(values["target-lang"]);
  return {
    engine,
    ocr,
    inpaint,
    maskDetector,
    source,
    target,
    input: resolve(requiredText(values.input, "--input")),
    outputDir: resolve(requiredText(values["output-dir"], "--output-dir")),
    model: requiredText(values.model, "--model"),
    reuseReview: optionalText(values["reuse-review"]),
    firstPageOnly: values["first-page-only"] === true,
    baseUrl: optionalText(values["base-url"]),
    resourcesDir: resolveInstalledResources(
      optionalText(values["resources-dir"]),
    ),
  };
}

function requiredText(value: unknown, name: string): string {
  if (typeof value === "string" && value.trim()) return value;
  throw new Error(`Provide ${name}. Run with --help for usage.`);
}

function optionalText(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function choice<T extends string>(
  value: unknown,
  choices: readonly T[],
  name: string,
): T {
  const selected = choices.find((entry) => entry === value);
  if (selected) return selected;
  throw new Error(`Choose ${name} from ${choices.join(", ")}.`);
}

function languageCode(value: unknown): string {
  if (typeof value === "string" && /^[a-z]{2,3}$/.test(value)) return value;
  throw new Error("Use lowercase language codes such as ja and ko.");
}

function resolveInstalledResources(explicit?: string): string | undefined {
  if (explicit) {
    const directory = resolve(explicit);
    if (!existsSync(join(directory, "tools")))
      throw new Error(
        `Installed runtime tools were not found in ${directory}.`,
      );
    return directory;
  }
  if (process.platform !== "darwin") return undefined;
  const suffix = "CarrotMangaTranslator.app/Contents/Resources";
  return [
    join("/Applications", suffix),
    join(homedir(), "Applications", suffix),
  ].find((directory) => existsSync(join(directory, "tools")));
}

export type MangaCliOptions = NonNullable<
  ReturnType<typeof readMangaCliOptions>
>;
