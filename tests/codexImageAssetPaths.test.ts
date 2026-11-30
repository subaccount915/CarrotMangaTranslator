import { afterEach, expect, it, vi } from "vitest";
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  generateImage,
  generateCodexErasedCrop,
} from "../src/main/pipeline/codexTypesettingImageRequest";
import { PNG } from "pngjs";
import type { CodexAppServerTurnRequest } from "../src/main/codexAppServerProtocol";
import { makePngImage } from "./helpers/imageFixtures";

vi.mock("electron", () => ({
  nativeImage: {
    createFromBuffer: (bytes: Buffer) => ({ toPNG: () => bytes }),
  },
}));
const roots: string[] = [];

it("requests a near-native supported canvas for an inpainting crop", async () => {
  const root = await mkdtemp(join(tmpdir(), "image-inpaint-size-"));
  roots.push(root);
  const client = {
    runEphemeralTurn: vi.fn(async (_request: CodexAppServerTurnRequest) => ({
      threadId: "thread",
      turnId: "turn",
      itemId: "item",
      text: JSON.stringify({ result: makePngImage(8, 6).toString("base64") }),
    })),
  };
  await generateCodexErasedCrop(
    client,
    root,
    new AbortController().signal,
    "data:image/png;base64,AA==",
    new PNG({ width: 1024, height: 1117 }),
    "region",
  );
  const call = client.runEphemeralTurn.mock.calls[0][0];
  expect(call.imageGenerationSize).toBe("1024x1120");
  expect(call.input[0]).toMatchObject({
    text: expect.stringContaining("desired detail 1024x1120px"),
  });
  const evidence = JSON.parse(
    await readFile(join(root, "image-call-item.json"), "utf8"),
  );
  expect(evidence.requestedSize).toEqual({ width: 1024, height: 1120 });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0))
    await rm(root, { recursive: true, force: true });
});

it("saves failed request metadata without input prompts, media, or credentials", async () => {
  const root = await mkdtemp(join(tmpdir(), "image-failure-"));
  roots.push(root);
  vi.stubEnv("MANGA_TRANSLATOR_LOG_PATH", join(root, "app.log"));
  const failure = Object.assign(
    new Error("HTTP 400\nAuthorization: Bearer token-secret"),
    {
      threadId: "thread",
      turnId: "turn",
      itemId: "image",
      imageGenerationDiagnostics: {
        events: [{ detail: "provider-error request-123" }],
      },
    },
  );
  const client = {
    runEphemeralTurn: vi.fn(async () => {
      throw failure;
    }),
  };
  await expect(
    generateImage(
      client,
      root,
      new AbortController().signal,
      "private prompt",
      ["data:image/png;base64,private-image"],
      { width: 271, height: 203 },
      "background",
    ),
  ).rejects.toBe(failure);
  const files = (await readdir(root)).filter((name) =>
    name.startsWith("image-call-failed-"),
  );
  expect(files).toHaveLength(1);
  const text = await readFile(join(root, files[0]), "utf8");
  expect(JSON.parse(text)).toMatchObject({
    status: "failed",
    purpose: "background",
    imageCount: 1,
    nativeSize: { width: 271, height: 203 },
    requestedSize: { width: 944, height: 704 },
    elapsedMs: expect.any(Number),
    error: { threadId: "thread", turnId: "turn", itemId: "image" },
  });
  for (const privateValue of [
    "private prompt",
    "private-image",
    "token-secret",
  ])
    expect(text).not.toContain(privateValue);
  expect(text).toContain("provider-error request-123");
  expect(client.runEphemeralTurn).toHaveBeenCalledOnce();
});

it("preserves the original failure when its diagnostic file cannot be written", async () => {
  const root = await mkdtemp(join(tmpdir(), "image-failure-io-"));
  roots.push(root);
  vi.stubEnv("MANGA_TRANSLATOR_LOG_PATH", join(root, "app.log"));
  const original = new Error("upstream failed");
  const failure = await generateImage(
    {
      runEphemeralTurn: async () => {
        throw original;
      },
    },
    join(root, "missing"),
    new AbortController().signal,
    "private",
    [],
    { width: 1, height: 1 },
  ).catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(AggregateError);
  expect(failure).toMatchObject({
    message: expect.stringContaining("upstream failed"),
    errors: [original, expect.objectContaining({ code: "ENOENT" })],
  });
});

it.each([false, true])(
  "reads %s absolute generated assets from the client workspace, saving evidence separately",
  async (absolute) => {
    const root = await mkdtemp(join(tmpdir(), "image-path-"));
    roots.push(root);
    const scratch = join(root, "scratch"),
      artifacts = join(root, "artifacts");
    await mkdir(scratch);
    await mkdir(artifacts);
    const bytes = makePngImage(8, 6);
    const imagePath = join(scratch, "result.png");
    await writeFile(imagePath, bytes);
    const client = {
      runEphemeralTurn: vi.fn(async () => ({
        threadId: "thread",
        turnId: "turn",
        itemId: "turn",
        imageDirectory: scratch,
        text: JSON.stringify({
          savedPath: absolute ? imagePath : "result.png",
        }),
      })),
    };
    const result = await generateImage(
      client,
      artifacts,
      new AbortController().signal,
      "Translate supplied lettering.",
      [],
      { width: 100, height: 140 },
    );
    expect(result).toEqual(bytes);
    expect(await readFile(join(artifacts, "image-output-turn.png"))).toEqual(
      bytes,
    );
    expect(client.runEphemeralTurn).toHaveBeenCalledOnce();
    const accounting = JSON.parse(
      await readFile(join(artifacts, "image-call-turn.json"), "utf8"),
    );
    expect(accounting.nativeSize).toEqual({ width: 100, height: 140 });
    expect(accounting.targetSize).toEqual({ width: 110, height: 154 });
    expect(accounting.prompt).toContain("1.1x each edge");
  },
);

it.each(["traversal", "junction"])(
  "rejects %s escapes from generated assets",
  async (kind) => {
    const root = await mkdtemp(join(tmpdir(), "image-escape-"));
    roots.push(root);
    const scratch = join(root, "scratch"),
      outside = join(root, "outside");
    await mkdir(scratch);
    await mkdir(outside);
    await writeFile(join(outside, "result.png"), makePngImage(1, 1));
    if (kind === "junction")
      await symlink(outside, join(scratch, "linked"), "junction");
    const client = {
      runEphemeralTurn: async () => ({
        threadId: "t",
        turnId: "t",
        itemId: "t",
        imageDirectory: scratch,
        text: JSON.stringify({
          savedPath:
            kind === "junction" ? "linked/result.png" : "../outside/result.png",
        }),
      }),
    };
    await expect(
      generateImage(client, root, new AbortController().signal, "edit", [], {
        width: 1,
        height: 1,
      }),
    ).rejects.toThrow("작업 폴더 밖");
    expect(await readFile(join(outside, "result.png"))).toEqual(
      makePngImage(1, 1),
    );
    if (kind === "junction") await rm(join(scratch, "linked"));
  },
);

it.each(["exact", "wrong-width"] as const)(
  "checks the painted transport PNG before extracting original pixels (%s)",
  async (variant) => {
    const root = await mkdtemp(join(tmpdir(), "codex-pixel-grid-"));
    roots.push(root);
    const source = new PNG({ width: 1076, height: 878 });
    for (let at = 0; at < source.width * source.height; at++)
      source.data.writeUInt32BE((at * 4096 + 255) >>> 0, at * 4);
    const mask = new PNG({ width: source.width, height: source.height });
    mask.data.fill(0);
    for (let i = 3; i < mask.data.length; i += 4) mask.data[i] = 255;
    mask.data.fill(255, 0, 4);
    const turn = vi.fn(async (r: CodexAppServerTurnRequest) => {
      expect(r.imageGenerationSize).toBe("1536x1024");
      expect(r.input[0]).toMatchObject({
        text: expect.stringContaining(
          "1076 pixels wide and 878 pixels high, at (x=230, y=73)",
        ),
      });
      const imgs = r.input
        .filter((i) => i.type === "image")
        .map((i) => PNG.sync.read(Buffer.from(i.url.split(",")[1], "base64")));
      expect(imgs.map((i) => [i.width, i.height])).toEqual([
        [1536, 1024],
        [1536, 1024],
        [1536, 1024],
      ]);
      const at = (73 * 1536 + 230) * 4;
      expect([...imgs[1].data.subarray(at - 4, at + 4)]).toEqual([
        0, 0, 0, 255, 255, 255, 255, 255,
      ]);
      expect([...imgs[0].data.subarray(at, at + 4)]).toEqual([
        255, 0, 255, 255,
      ]);
      const result =
        variant === "exact" ? imgs[2] : new PNG({ width: 1535, height: 1024 });
      return {
        threadId: "t",
        turnId: "t",
        itemId: "i",
        text: JSON.stringify({
          result: PNG.sync.write(result).toString("base64"),
        }),
      };
    });
    const result = generateCodexErasedCrop(
      { runEphemeralTurn: turn, imageGenerationModel: "gpt-image-2.6-flare" },
      root,
      new AbortController().signal,
      "data:image/png;base64," + PNG.sync.write(source).toString("base64"),
      mask,
      "paint",
    );
    if (variant === "exact") {
      const decoded = PNG.sync.read(await result);
      expect([decoded.width, decoded.height]).toEqual([1076, 878]);
      expect(decoded.data.equals(source.data)).toBe(true);
    } else await expect(result).rejects.toThrow("반환 1535×1024px");
    const audit = JSON.parse(
      await readFile(join(root, "image-call-i.json"), "utf8"),
    );
    expect(audit.returnedSize.width).toBe(variant === "exact" ? 1536 : 1535);
  },
);
