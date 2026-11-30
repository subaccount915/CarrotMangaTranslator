import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { expect, it, vi } from "vitest";
import { typographyAnalysisAppFixture } from "./mcpTypographyAnalysisApp.fixture";
import { mcpTestEncryption } from "./mcpEncryption.fixture";
import { readMcpConfiguration } from "../src/main/mcp/mcpConfiguration";

async function availablePort(): Promise<number> {
  const socket = createServer();
  await new Promise<void>((resolve) => socket.listen(0, "127.0.0.1", resolve));
  const address = socket.address();
  await new Promise<void>((resolve) => socket.close(() => resolve()));
  if (!address || typeof address === "string") throw new Error("Missing port");
  return address.port;
}

it("authenticates direct localhost edits and image transfer through the native app tools", async () => {
  const image = {
    isEmpty: () => false,
    getSize: () => ({ width: 100, height: 100 }),
    resize: () => image,
    toPNG: () => fixture.bytes,
  };
  const fixture = await typographyAnalysisAppFixture({
    createFromPath: () => image,
  });
  const { McpSecureStore } = await import("../src/main/mcp/mcpSecureStore");
  const { McpLocalHost } = await import("../src/main/mcp/mcpLocalHost");
  const host = new McpLocalHost(
    new McpSecureStore(fixture.env.root, mcpTestEncryption()),
    {
      processing: () => fixture.app,
      requestProbe: (probeId) =>
        host.guard.report({
          probeId,
          chapterId: null,
          dirtyPageIds: [],
          hasPendingInpaintingMask: false,
        }),
      isBusy: () => false,
      notifySaved: () => {},
    },
    vi.fn(),
  );
  const token = randomBytes(32).toString("base64url");
  const direct = {
    CARROT_MCP_ENABLED: "1",
    CARROT_MCP_TOKEN: token,
    CARROT_MCP_PORT: String(await availablePort()),
    CARROT_MCP_ALLOW_EDITING: "1",
    CARROT_MCP_ALLOW_IMAGES: "1",
  };
  expect(() =>
    readMcpConfiguration({
      ...direct,
      CARROT_MCP_PUBLIC_ORIGIN: "https://other.example",
    }),
  ).toThrow("localhost-only");
  const config = readMcpConfiguration(direct);
  if (!config) throw new Error("Expected a direct MCP configuration.");
  const server = await host.openLoopback(config);
  try {
    const post = (method: string, params: object, authorization = token) =>
      fetch(server.url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${authorization}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "MCP-Protocol-Version": "2025-11-25",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
    expect((await post("tools/list", {}, "bad")).status).toBe(401);
    const listing = await (await post("tools/list", {})).json();
    expect(
      listing.result.tools.some(
        ({ name }: { name: string }) => name === "carrot_update_translations",
      ),
    ).toBe(true);
    expect(
      listing.result.tools.some(
        ({ name }: { name: string }) => name === "carrot_run_page_erasure",
      ),
    ).toBe(false);
    const call = async (name: string, args: object) => {
      const response = await post("tools/call", { name, arguments: args });
      expect(response.status).toBe(200);
      const reply = await response.json();
      expect(reply.error).toBeUndefined();
      expect(reply.result.isError).not.toBe(true);
      return reply.result;
    };
    const target = { chapterId: "chapter", pageId: "page" };
    const page = await call("carrot_get_page_blocks", target);
    const blockId = fixture.chapter.pages[0].blocks[0].id;
    await call("carrot_update_translations", {
      ...target,
      revision: page.structuredContent.revision,
      edits: [{ blockId, translatedText: "Updated via local MCP" }],
    });
    const stored = await fixture.library.openChapter(target.chapterId);
    expect(stored.pages[0].blocks[0].translatedText).toBe(
      "Updated via local MCP",
    );
    const preview = await call("carrot_get_page_preview", target);
    expect(preview.content).toContainEqual({
      type: "image",
      mimeType: "image/png",
      data: fixture.bytes.toString("base64"),
    });
  } finally {
    await server.close();
    await host.dispose();
    await fixture.close();
  }
}, 20_000);
