import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Missing test fixture value");
  return value;
}

type Command = { executable: string; args: string[] };
const runtimePath =
  require.resolve("../src/main/runtime/ocr/extra-runtime.cjs");
const layoutPath =
  require.resolve("../src/main/runtime/ocr/runtime-layout.cjs");
const shellPath =
  require.resolve("../src/main/runtime/simple-page-shell-utils.cjs");
const managedPath =
  require.resolve("../src/main/runtime/ocr/managed-python.cjs");
const affected = [runtimePath, layoutPath, shellPath, managedPath];
for (const file of affected) require(file);
const originals = new Map(affected.map((file) => [file, require.cache[file]]));
const platformDescriptor = required(
  Object.getOwnPropertyDescriptor(process, "platform"),
);
const roots: string[] = [];

afterEach(() => {
  for (const file of affected) require.cache[file] = originals.get(file);
  Object.defineProperty(process, "platform", platformDescriptor);
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function replaceExports(file: string, exports: Record<string, unknown>) {
  const original = required(originals.get(file));
  require.cache[file] = { ...original, exports };
}

function fixture(
  options: {
    pythonExists?: boolean;
    healthy?: boolean;
    windows?: boolean;
  } = {},
) {
  const root = mkdtempSync(join(tmpdir(), "extra-ocr-install-"));
  roots.push(root);
  if (options.windows)
    Object.defineProperty(process, "platform", { value: "win32" });
  const extra = join(root, "extra-ocr-v1");
  const python = join(
    extra,
    "venv",
    options.windows ? "Scripts/python.exe" : "bin/python",
  );
  mkdirSync(extra, { recursive: true });
  const requirements = join(
    dirname(runtimePath),
    "requirements-extra-ocr.lock",
  );
  const signature = createHash("sha256")
    .update(readFileSync(requirements))
    .digest("hex");
  writeFileSync(join(extra, "installed.json"), JSON.stringify({ signature }));
  if (options.pythonExists) {
    mkdirSync(dirname(python), { recursive: true });
    writeFileSync(python, "fixture");
  }
  const commands: Command[] = [];
  let healthy = options.healthy ?? false;
  const managed = join(extra, "bootstrap-python", "python.exe");
  replaceExports(layoutPath, {
    ...required(originals.get(layoutPath)).exports,
    resolveOcrRuntimeDir: () => root,
    resolveBootstrapPython: () => "/system/python",
  });
  replaceExports(shellPath, {
    ...required(originals.get(shellPath)).exports,
    runCommand: async (command: Command) => {
      commands.push(command);
      if (command.args.includes("install")) healthy = true;
      if (command.args[0] === "-c" && !healthy)
        throw new Error("native import broken");
      return { stdout: "", stderr: "", exitCode: 0 };
    },
  });
  replaceExports(managedPath, {
    ...required(originals.get(managedPath)).exports,
    ensureManagedBootstrapPython: async () => {
      mkdirSync(dirname(managed), { recursive: true });
      writeFileSync(managed, "fixture");
      writeFileSync(
        join(dirname(managed), "python312._pth"),
        "python312.zip\n.\nimport site\n",
      );
      return managed;
    },
  });
  delete require.cache[runtimePath];
  const runtime = require(runtimePath) as {
    ensureExtraOcrRuntime: (
      value: Record<string, unknown>,
    ) => Promise<{ python: string }>;
  };
  return {
    commands,
    extra,
    managed,
    run: () => runtime.ensureExtraOcrRuntime({ ocrPipeline: "manga_ocr" }),
  };
}

describe("extra OCR isolated installer recovery", () => {
  it("reinstalls after a missing venv even with a matching old marker", async () => {
    const test = fixture();
    await test.run();
    expect(test.commands.some((command) => command.args.includes("venv"))).toBe(
      true,
    );
    expect(
      test.commands.some((command) => command.args.includes("install")),
    ).toBe(true);
    expect(
      test.commands.some((command) => command.args.includes("check")),
    ).toBe(true);
  });

  it("repairs broken native imports despite a matching marker", async () => {
    const test = fixture({ pythonExists: true });
    await test.run();
    expect(
      test.commands.find((command) => command.args.includes("install"))?.args,
    ).toContain("--force-reinstall");
    expect(
      test.commands.filter((command) => command.args[0] === "-c"),
    ).toHaveLength(2);
  });

  it("reuses a verified runtime without reinstalling", async () => {
    const test = fixture({ pythonExists: true, healthy: true });
    await test.run();
    expect(test.commands).toHaveLength(1);
    expect(test.commands[0].args[0]).toBe("-c");
  });

  it("installs Windows embedded dependencies into its owned target directory", async () => {
    const test = fixture({ windows: true });
    const result = await test.run();
    expect(result.python).toBe(test.managed);
    expect(test.commands.some((command) => command.args.includes("venv"))).toBe(
      false,
    );
    const install = required(
      test.commands.find((command) => command.args.includes("install")),
    );
    expect(install.executable).toBe(test.managed);
    expect(install.args).toContain("--target");
    expect(install.args).toContain(join(test.extra, "python-packages"));
    expect(
      readFileSync(join(dirname(test.managed), "python312._pth"), "utf8"),
    ).toContain("python-packages");
    expect(
      test.commands.some((command) => command.executable === "/system/python"),
    ).toBe(false);
  });
});
