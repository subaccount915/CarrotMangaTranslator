import { afterEach, describe, expect, it, vi } from "vitest";

const { requestDlxTranslation, resolveDlxLanguage } =
  require("../src/main/runtime/transport/dlx-translation.cjs") as {
    requestDlxTranslation: (
      server: { baseUrl: string },
      options: Record<string, unknown>,
    ) => Promise<{ outputText: string }>;
    resolveDlxLanguage: (value: string, source: boolean) => string;
  };
const { requestTranslation } =
  require("../src/main/runtime/transport/translation-request.cjs") as {
    requestTranslation: (
      server: { baseUrl: string },
      options: Record<string, unknown>,
    ) => Promise<{
      outputText: string;
      requestBody: {
        ocrBboxHints: Array<{ id: number }>;
        fixedBlockCandidateIds: number[][];
      };
    }>;
  };
const { testModelReply } =
  require("../src/main/runtime/transport/model-probe.cjs") as {
    testModelReply: (
      server: { baseUrl: string },
      options: Record<string, unknown>,
    ) => Promise<{ outputText: string }>;
  };
const { parseRegionSingleItem, normalizeRegionSingleItem } =
  require("../src/main/runtime/overlay-parser.cjs") as {
    parseRegionSingleItem: (text: string) => unknown;
    normalizeRegionSingleItem: (parsed: unknown) => Array<{
      id: number;
      jp: string;
      ko: string;
    }>;
  };

const server = { baseUrl: "http://127.0.0.1:1188" };
function request() {
  return {
    sourceLanguage: "ja",
    targetLanguage: "ko",
    ocrPipeline: "hayai",
    keepBlocksMode: true,
    imageWidth: 1000,
    imageHeight: 1000,
    ocrBboxHints: [
      {
        id: 1,
        x1: 10,
        y1: 20,
        x2: 110,
        y2: 120,
        ocrText: "おはよう。",
        geometryLocked: true,
        score: 0.99,
      },
      {
        id: 2,
        x1: 200,
        y1: 20,
        x2: 300,
        y2: 120,
        ocrText: "ありがとう。",
        geometryLocked: true,
        score: 0.99,
      },
    ],
  };
}

afterEach(() => vi.unstubAllGlobals());
describe("DLX OCR translation", () => {
  it("sends only OCR text and retains the fixed block identities and order", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ code: 200, data: ["안녕.", "고마워."] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const result = await requestDlxTranslation(server, request());
    const payload = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(payload).toEqual({
      text: ["おはよう。", "ありがとう。"],
      source_lang: "JA",
      target_lang: "KO",
    });
    const items = JSON.parse(result.outputText).items;
    expect(
      items.map((item: { id: number; jp: string; ko: string }) => [
        item.id,
        item.jp,
        item.ko,
      ]),
    ).toEqual([
      [1, "おはよう。", "안녕."],
      [2, "ありがとう。", "고마워."],
    ]);
  });
  it("rejects missing OCR text or a missing translated slot", async () => {
    const invalid = request();
    invalid.ocrBboxHints[1].ocrText = "";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(requestDlxTranslation(server, invalid)).rejects.toThrow(
      "OCR 원문",
    );
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ code: 200, data: ["안녕."] }), {
        status: 200,
      }),
    );
    await expect(requestDlxTranslation(server, request())).rejects.toThrow(
      "일치하지",
    );
  });
  it("does not invent visual readings for image-only effects", async () => {
    await expect(
      requestDlxTranslation(server, {
        ...request(),
        soundEffectTranslationMode: true,
      }),
    ).rejects.toThrow("효과음");
    expect(resolveDlxLanguage("zh-Hant", false)).toBe("ZH-HANT");
    expect(resolveDlxLanguage("auto", true)).toBe("AUTO");
  });
  it("returns the existing single-region contract after translating OCR text", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: 200, data: ["안녕."] }), {
        status: 200,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const input = request();
    const prepareExternalImage = vi.fn();
    const result = await requestTranslation(server, {
      ...input,
      ocrBboxHints: input.ocrBboxHints.slice(0, 1),
      keepBlocksMode: false,
      regionCropMode: true,
      modelProvider: "openai-api",
      apiProviderKind: "dlx",
      prepareExternalImage,
    });
    expect(prepareExternalImage).not.toHaveBeenCalled();
    expect(
      normalizeRegionSingleItem(parseRegionSingleItem(result.outputText)),
    ).toMatchObject([{ id: 1, jp: "おはよう。", ko: "안녕." }]);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body)).text).toEqual([
      "おはよう。",
    ]);
  });
  it("routes the app translation and connection test to the DLX endpoint", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ code: 200, data: ["안녕.", "고마워."] }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 200, data: ["안녕하세요."] }), {
          status: 200,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const options = {
      ...request(),
      modelProvider: "openai-api",
      apiProviderKind: "dlx",
      apiBaseUrl: server.baseUrl,
      apiModel: "dlx",
    };
    const result = await requestTranslation(server, options);
    expect(
      result.requestBody.ocrBboxHints.map((hint: { id: number }) => hint.id),
    ).toEqual([1, 2]);
    expect(result.requestBody.fixedBlockCandidateIds).toEqual([[1], [2]]);
    expect(
      JSON.parse(result.outputText).items.map(
        (item: { id: number }) => item.id,
      ),
    ).toEqual([1, 2]);
    expect((await testModelReply(server, options)).outputText).toBe(
      "안녕하세요.",
    );
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      `${server.baseUrl}/translate`,
      `${server.baseUrl}/translate`,
    ]);
  });
});
