import { afterEach, describe, expect, it, vi } from "vitest";
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  parseChatGptOcrItems,
  prepareChatGptOcrPage,
  buildChatGptOcrResult,
} from "../src/main/pipeline/chatGptOcrProtocol";
import { reuseExistingChatGptOcrAuthentication } from "../src/main/runtimeSupport/chatGptOcrAuthentication";
import { startChatGptOcrRecognitionSession } from "../src/main/pipeline/chatGptOcrRecognitionSession";
import {
  isRegionOcrPipeline,
  isExtraOcrPipeline,
  OCR_PIPELINES,
} from "../src/shared/ocrEngines";
import type { TranslationOptions } from "../src/main/appSettings";

vi.mock("electron", () => ({ app: { getVersion: () => "test" } }));
const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0))
    await rm(dir, { recursive: true, force: true });
});
const options = {
  ocrPipeline: "chatgpt",
  codexModel: "configured-model",
  codexReasoningEffort: "low",
} as TranslationOptions;

describe("ChatGPT OCR boundary", () => {
  it("registers a cloud region engine outside the Python engine list", () => {
    expect(OCR_PIPELINES).toContain("chatgpt");
    expect(isRegionOcrPipeline("chatgpt")).toBe(true);
    expect(isExtraOcrPipeline("chatgpt")).toBe(false);
  });
  it.each(
    [["1", "0"], ["0", "0"], ["0"], ["0", "1", "2"]].map((ids) => ({ ids })),
  )("rejects changed membership/order %j", ({ ids }) => {
    expect(() =>
      parseChatGptOcrItems(
        JSON.stringify({ items: ids.map((id) => ({ id, text: "x" })) }),
        ["0", "1"],
      ),
    ).toThrow();
  });
  it("preserves empty recognition and refuses model-supplied geometry", () => {
    expect(
      parseChatGptOcrItems('{"items":[{"id":"0","text":""}]}', ["0"])[0].text,
    ).toBe("");
    expect(() =>
      parseChatGptOcrItems(
        '{"items":[{"id":"0","text":"x","bbox":[0,0,1,1]}]}',
        ["0"],
      ),
    ).toThrow();
  });
  it("reads child regions in contract order and restores their logical parent", () => {
    const source = {
      manifest: {
        schemaVersion: "hayai-dialogue-effect-separated-v1" as const,
        width: 100,
        height: 100,
        dialogueRegions: [
          {
            id: 7,
            regionId: "D007",
            kind: "dialogue" as const,
            bbox: [10, 10, 90, 90] as [number, number, number, number],
            recognitionBboxes: [
              [60, 10, 90, 90],
              [10, 10, 40, 90],
            ] as [number, number, number, number][],
            detectorConfidence: 0.9,
            sourceDetectionIds: ["T1"],
          },
        ],
        effectRegions: [],
      },
      crop: vi.fn(() => "data:image/png;base64,test"),
    };
    const prepared = prepareChatGptOcrPage(source);
    expect(source.crop.mock.calls).toEqual([
      [[60, 10, 90, 90]],
      [[10, 10, 40, 90]],
    ]);
    const output = buildChatGptOcrResult(
      source,
      prepared.slots,
      {
        text: '{"items":[{"id":"0:0","text":"右"},{"id":"0:1","text":"左"}]}',
        threadId: "t",
        turnId: "u",
        itemId: null,
      },
      "model",
      "low",
    );
    expect(output.hints[0]).toMatchObject({
      id: 7,
      x1: 10,
      y1: 10,
      x2: 90,
      y2: 90,
      ocrText: "右\n左",
      geometryLocked: true,
    });
    source.manifest.dialogueRegions[0].recognitionBboxes[0][0] = 0;
    expect(() => prepareChatGptOcrPage(source)).toThrow("outside");
  });
  it("cleans up unauthenticated clients and never falls back to API-key accounts", async () => {
    const dispose = vi.fn(async () => {}),
      reuseAuthentication = vi.fn(async () => true);
    const start = vi.fn(async () => ({
      readAccount: async () => ({
        requiresOpenaiAuth: false,
        account: { type: "apiKey" as const },
      }),
      runEphemeralTurn: vi.fn(),
      dispose,
    }));
    await expect(
      startChatGptOcrRecognitionSession(options, {
        start,
        reuseAuthentication,
      }),
    ).rejects.toThrow("sign in");
    expect(dispose).toHaveBeenCalledOnce();
    expect(reuseAuthentication).not.toHaveBeenCalled();
  });
  it("requires the selected model instead of choosing a fallback", async () => {
    const start = vi.fn();
    await expect(
      startChatGptOcrRecognitionSession(
        { ...options, codexModel: "" },
        { start },
      ),
    ).rejects.toThrow("selected");
    expect(start).not.toHaveBeenCalled();
  });
});

describe("existing ChatGPT authentication reuse", () => {
  async function setup(value: unknown) {
    const dir = await mkdtemp(join(tmpdir(), "chatgpt-auth-test-"));
    dirs.push(dir);
    const source = join(dir, "source"),
      dest = join(dir, "dest");
    await mkdir(source);
    await writeFile(join(source, "auth.json"), JSON.stringify(value));
    return { source, dest };
  }
  const credential = {
    auth_mode: "chatgpt",
    tokens: { access_token: "test-only-not-a-real-token" },
  };
  it("imports only credentials with private permissions, never configuration", async () => {
    const { source, dest } = await setup(credential);
    await writeFile(join(source, "config.toml"), "untrusted config");
    expect(await reuseExistingChatGptOcrAuthentication(dest, source)).toBe(
      true,
    );
    expect(JSON.parse(await readFile(join(dest, "auth.json"), "utf8"))).toEqual(
      credential,
    );
    if (process.platform !== "win32")
      expect((await stat(join(dest, "auth.json"))).mode & 0o777).toBe(0o600);
    await expect(stat(join(dest, "config.toml"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
  it("does not overwrite existing app credentials", async () => {
    const { source, dest } = await setup(credential);
    await mkdir(dest);
    await writeFile(join(dest, "auth.json"), "existing");
    expect(await reuseExistingChatGptOcrAuthentication(dest, source)).toBe(
      false,
    );
    expect(await readFile(join(dest, "auth.json"), "utf8")).toBe("existing");
  });
  it.each([
    { auth_mode: "apikey", OPENAI_API_KEY: "test" },
    {
      auth_mode: "chatgpt",
      OPENAI_API_KEY: "test",
      tokens: { access_token: "test" },
    },
    {},
  ])("does not import non-ChatGPT credential %j", async (value) => {
    const { source, dest } = await setup(value);
    expect(await reuseExistingChatGptOcrAuthentication(dest, source)).toBe(
      false,
    );
    await expect(stat(join(dest, "auth.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
});
