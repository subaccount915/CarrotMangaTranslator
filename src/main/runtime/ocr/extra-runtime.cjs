// @ts-check
/** @typedef {import('../runtime-jsdoc-types').RuntimeOptions & {onProgress?: (event: Record<string, unknown>) => void}} RuntimeOptions */
const { existsSync, constants } = require("node:fs");
const { access, mkdir, readFile, writeFile } = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const {
  resolveBootstrapPython,
  resolveOcrRuntimeDir,
} = require("./runtime-layout.cjs");
const { runCommand } = require("../simple-page-shell-utils.cjs");
const {
  buildIsolatedPipEnvironment,
} = require("../python-pip-environment.cjs");
const { buildUtilityChildEnv } = require("../simple-page-child-env.cjs");
const { ensureManagedBootstrapPython } = require("./managed-python.cjs");
const {
  ensureEmbeddedPythonPackagePath,
} = require("./runtime-preparation.cjs");
const pending = new Map();
const IMPORT_CHECK = [
  "import torch, torchvision, transformers, einops, onnxruntime, PIL, cv2, yaml, jaconv, fugashi",
  "from transformers import AutoImageProcessor, AutoModel, PaddleOCRVLForConditionalGeneration",
  "import google.protobuf",
  "import sys",
  "if sys.platform == 'darwin': import Vision",
].join("\n");

/** @param {RuntimeOptions} options */
function extraRuntimePaths(options) {
  const root = path.join(resolveOcrRuntimeDir(options), "extra-ocr-v1");
  const venv = path.join(root, "venv");
  return {
    root,
    venv,
    python: path.join(
      venv,
      process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
    ),
    cache: path.join(root, "models"),
    script: path.join(__dirname, "..", "extra-ocr.py"),
  };
}

/** @param {RuntimeOptions} options */
async function ensureExtraOcrRuntime(options) {
  if (options.ocrPipeline === "macos_ocr" && process.platform !== "darwin")
    throw new Error("macOS OCR requires macOS.");
  const paths = extraRuntimePaths(options);
  if (options.ocrPipeline === "manga_ocr_nar_small" || options.ocrPipeline === "baberu_ocr") {
    options.abortSignal?.throwIfAborted();
    const model = options.ocrPipeline;
    const rootKey = model === "baberu_ocr" ? "MGT_BABERU_OCR_ROOT" : "MGT_NAR_SMALL_ROOT";
    const configPath = path.join(paths.root, model, "runtime.json");
    let python = process.env.MGT_LOCAL_OCR_PYTHON;
    let root = process.env[rootKey];
    try {
      if (!python || !root) {
        const config = JSON.parse(await readFile(configPath, "utf8"));
        python ||= typeof config?.python === "string" ? config.python : undefined;
        root ||= typeof config?.root === "string" ? config.root : undefined;
      }
      if (!python || !path.isAbsolute(python) || !root || !path.isAbsolute(root))
        throw new Error("Python and model root must be absolute paths.");
      await access(python, constants.X_OK);
      await access(root, constants.R_OK);
      options.abortSignal?.throwIfAborted();
    } catch (error) {
      options.abortSignal?.throwIfAborted();
      throw new Error(`${model}: set up ${configPath} (docs/local-extra-models.md).`, { cause: error });
    }
    return {
      ...paths,
      python,
      env: {
        ...buildExtraOcrEnv(options, paths.root),
        [rootKey]: root,
        PYTHONNOUSERSITE: "1",
        PYTHONDONTWRITEBYTECODE: "1",
        HF_HUB_OFFLINE: "1",
        TRANSFORMERS_OFFLINE: "1",
      },
    };
  }
  if (pending.has(paths.root)) return pending.get(paths.root);
  const task = prepare(options, paths);
  pending.set(paths.root, task);
  try {
    return await task;
  } finally {
    pending.delete(paths.root);
  }
}

/** @param {RuntimeOptions} options @param {ReturnType<typeof extraRuntimePaths>} paths */
async function prepare(options, paths) {
  options.abortSignal?.throwIfAborted();
  await mkdir(paths.root, { recursive: true });
  const requirements = path.join(__dirname, "requirements-extra-ocr.lock");
  const signature = createHash("sha256")
    .update(await readFile(requirements))
    .digest("hex");
  const marker = path.join(paths.root, "installed.json");
  const env = buildExtraOcrEnv(options, paths.root);
  let installed = "";
  try {
    installed = JSON.parse(await readFile(marker, "utf8")).signature;
  } catch (error) {
    // Missing or stale optional install marker triggers verification and install.
    void error;
  }
  const run = extraRuntimeCommandRunner(options, env);
  const interpreter = await prepareExtraInterpreter(options, paths, run);
  if (interpreter.created) installed = "";
  const healthy = await importsHealthy(interpreter.python, options, run);
  if (installed !== signature || !healthy) {
    const targetArgs = interpreter.packageDir
      ? ["--upgrade", "--target", interpreter.packageDir]
      : healthy
        ? []
        : ["--force-reinstall"];
    await run(interpreter.python, [
      "-m",
      "pip",
      "install",
      ...targetArgs,
      "--requirement",
      requirements,
    ]);
    await run(interpreter.python, ["-m", "pip", "check"]);
    await run(interpreter.python, ["-c", IMPORT_CHECK]);
    await writeFile(marker, JSON.stringify({ signature }), "utf8");
  }
  return { ...paths, python: interpreter.python, env };
}

/** @param {RuntimeOptions} options @param {NodeJS.ProcessEnv} env */
function extraRuntimeCommandRunner(options, env) {
  return (/** @type {string} */ executable, /** @type {string[]} */ args) =>
    runCommand(
      { executable, args },
      {
        env,
        signal: options.abortSignal,
        timeoutMs: 30 * 60 * 1000,
        onOutput: (line) =>
          options.onProgress?.({
            phase: "ocr_preparing",
            progressText: "OCR 실행 환경 준비",
            detail: line,
            progressMode: "log-only",
          }),
      },
    );
}

/** @param {RuntimeOptions} options @param {ReturnType<typeof extraRuntimePaths>} paths @param {ReturnType<typeof extraRuntimeCommandRunner>} run */
async function prepareExtraInterpreter(options, paths, run) {
  if (existsSync(paths.python))
    return { python: paths.python, packageDir: null, created: false };
  if (process.platform === "win32") {
    // The managed Windows distribution is embeddable: it has no venv module.
    // Own a dedicated bootstrap and target directory; never mutate the app's
    // bundled interpreter or install packages into a system interpreter.
    const python = await ensureManagedBootstrapPython(options, paths.root);
    const packageDir = path.join(paths.root, "python-packages");
    const created = !existsSync(packageDir);
    await mkdir(packageDir, { recursive: true });
    ensureEmbeddedPythonPackagePath(python, packageDir, paths.root);
    return { python, packageDir, created };
  }
  const bootstrap = resolveBootstrapPython(options);
  if (!bootstrap)
    throw new Error(
      "Additional OCR engines require Python 3.12+ or the bundled Python runtime.",
    );
  await run(bootstrap, ["-m", "venv", paths.venv]);
  return { python: paths.python, packageDir: null, created: true };
}

/** @param {string} python @param {RuntimeOptions} options @param {ReturnType<typeof extraRuntimeCommandRunner>} run */
async function importsHealthy(python, options, run) {
  try {
    await run(python, ["-c", IMPORT_CHECK]);
    return true;
  } catch (error) {
    options.abortSignal?.throwIfAborted();
    // An existing marker is not proof that native packages still import.
    void error;
    return false;
  }
}

/** @param {RuntimeOptions} options @param {string} root */
function buildExtraOcrEnv(options, root) {
  return buildIsolatedPipEnvironment(buildUtilityChildEnv(options), {
    PYTHONNOUSERSITE: "1",
    PYTHONPATH: "",
    HF_HOME: path.join(root, "hf-cache"),
    HF_HUB_CACHE: path.join(root, "hf-cache", "hub"),
    PIP_CACHE_DIR: path.join(root, "pip-cache"),
    PYTHONPYCACHEPREFIX: path.join(root, "pycache"),
    TOKENIZERS_PARALLELISM: "false",
    HF_MODULES_CACHE: path.join(root, "models", "modules"),
  });
}
/** @param {RuntimeOptions} options */
async function verifyExtraOcrModel(options) {
  const layout = await ensureExtraOcrRuntime(options);
  await runCommand(
    {
      executable: layout.python,
      args: [
        "-u",
        layout.script,
        "--check",
        "--engine",
        String(options.ocrPipeline),
        "--device",
        String(options.ocrDevice || "cpu"),
        "--cache-dir",
        layout.cache,
      ],
    },
    {
      env: layout.env,
      signal: options.abortSignal,
      timeoutMs: 30 * 60 * 1000,
      onOutput: (line) =>
        options.onProgress?.({
          phase: "ocr_preparing",
          progressText: "OCR 모델 준비",
          detail: line,
          progressMode: "log-only",
        }),
    },
  );
  return layout;
}
module.exports = {
  ensureExtraOcrRuntime,
  extraRuntimePaths,
  verifyExtraOcrModel,
};
