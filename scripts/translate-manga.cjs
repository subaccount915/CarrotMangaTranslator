const { spawn } = require("node:child_process");
const { existsSync, mkdtempSync } = require("node:fs");
const { rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { ensureElectronExecutable } = require("./electron-executable.cjs");

const root = resolve(__dirname, "..");
const entry = join(root, "out/main/cli/translateManga.js");

async function main() {
  if (
    ![
      entry,
      join(root, "out/page-export/runtime.js"),
      join(root, "out/app-runtime/runtime-integrity.cjs"),
    ].every((file) => existsSync(file))
  )
    throw new Error("Run npm run build first.");
  const executable = ensureElectronExecutable(root);
  const workspace = mkdtempSync(join(tmpdir(), "carrot-manga-cli-"));
  try {
    process.exitCode = await runElectron(executable, workspace);
  } finally {
    await rm(workspace, { recursive: true, force: true, maxRetries: 5 });
  }
}

/** @param {string} executable @param {string} workspace */
function runElectron(executable, workspace) {
  /** @type {NodeJS.ProcessEnv} */
  const env = {
    ...process.env,
    MGT_BATCH_NODE: process.execPath,
    MGT_BATCH_WORKSPACE: workspace,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(executable, [entry, ...process.argv.slice(2)], {
    env,
    detached: process.platform !== "win32",
    stdio: ["pipe", "inherit", "inherit"],
  });
  /** @type {number | undefined} */
  let cancelled;
  child.stdin.on("error", (error) => {
    if (!child.killed && !cancelled) console.error(error.message);
  });
  const onInterrupt = () => {
    cancelled ??= 130;
    child.stdin.end();
  };
  const onTerminate = () => {
    cancelled ??= 143;
    child.stdin.end();
  };
  process.on("SIGINT", onInterrupt);
  process.on("SIGTERM", onTerminate);
  return new Promise((resolve) => {
    child.on("error", (error) => console.error(error.message));
    child.once("close", (code, signal) => {
      process.removeListener("SIGINT", onInterrupt);
      process.removeListener("SIGTERM", onTerminate);
      resolve(cancelled ?? code ?? (signal === "SIGINT" ? 130 : 1));
    });
  });
}

main().catch((error) => {
  console.error(String(error));
  process.exitCode = 1;
});
