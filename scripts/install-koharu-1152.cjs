#!/usr/bin/env node
"use strict";

// Import a previously acquired model without storing model bytes in Git.
const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");

const expectedBytes = 148_441_529;
const expectedSha256 =
  "31b8c02da0c648c5ede0e2a1ac789ac059a492a7b6d17da4bfc101746c2ff64a";

/** @param {string} file */
function digest(file) {
  const hash = createHash("sha256");
  const fd = fs.openSync(file, "r");
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    let count;
    while ((count = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0)
      hash.update(buffer.subarray(0, count));
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

/** @param {string} file */
function verified(file) {
  try {
    const stat = fs.statSync(file);
    return (
      stat.isFile() &&
      stat.size === expectedBytes &&
      digest(file) === expectedSha256
    );
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return false;
    throw error;
  }
}

/** @param {string[]} argv */
function main(argv) {
  if (argv.includes("--help")) {
    console.log(
      "Usage: node scripts/install-koharu-1152.cjs --source <model.onnx> --data-root <app-data-directory>",
    );
    return;
  }
  if (argv.length !== 4 || argv[0] !== "--source" || argv[2] !== "--data-root")
    throw new Error(
      "Expected --source <model.onnx> --data-root <app-data-directory>",
    );
  const source = path.resolve(argv[1]);
  const directory = path.join(
    path.resolve(argv[3]),
    "models",
    "bubble-layout",
    "koharu-layout-highres-1152",
  );
  const destination = path.join(directory, "model.onnx");
  if (!verified(source))
    throw new Error(
      "Source model size or SHA-256 does not match the verified 1152 model.",
    );
  fs.mkdirSync(directory, { recursive: true });
  if (
    fs.existsSync(destination) ||
    fs.lstatSync(destination, { throwIfNoEntry: false })
  ) {
    if (!verified(destination))
      throw new Error(
        `Existing model differs; preserve and inspect it: ${destination}`,
      );
    console.log(`Already installed and verified: ${destination}`);
    return;
  }
  const temp = path.join(directory, `.install-${randomUUID()}.partial`);
  let owned = false;
  try {
    fs.copyFileSync(source, temp, fs.constants.COPYFILE_EXCL);
    owned = true;
    if (!verified(temp))
      throw new Error("Copied model failed SHA-256 verification.");
    // Hard-link publication is atomic and never replaces a concurrently created destination.
    fs.linkSync(temp, destination);
    if (!verified(destination))
      throw new Error("Installed model failed SHA-256 verification.");
    console.log(`Installed and verified: ${destination}`);
  } finally {
    if (owned) fs.unlinkSync(temp);
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
