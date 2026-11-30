import { listLibrary, openChapter } from "./library";
import {
  readMcpConfiguration,
  type McpConfiguration,
} from "./mcp/mcpConfiguration";
import { startMcpHttpServer, type McpHttpServer } from "./mcp/mcpHttpServer";
import { renderMcpPagePreview } from "./mcp/mcpPreviewImage";
import { McpServerLifecycle } from "./mcp/mcpServerLifecycle";
import { createMcpToolSet } from "./mcp/mcpToolSet";

type RuntimeOptions = {
  env: NodeJS.ProcessEnv;
  reportError: (message: string, detail?: unknown) => void;
  reportInfo: (message: string, detail?: unknown) => void;
  openLoopback: (config: McpConfiguration) => Promise<McpHttpServer>;
};

/** Composition only. The app's existing facade owns all library access and locks. */
export function createMcpRuntime(options: RuntimeOptions): McpServerLifecycle {
  return new McpServerLifecycle(async () => {
    const config = readMcpConfiguration(options.env);
    if (!config) return null;
    if (config.allowEditing) {
      const server = await options.openLoopback(config);
      options.reportInfo("MCP local editing server listening", {
        url: server.url,
        imageTransfer: config.allowImages === true,
        processing: config.allowProcessing === true,
      });
      return server;
    }
    const server = await startMcpHttpServer({
      config,
      tools: createMcpToolSet(
        { listLibrary, openChapter },
        config.allowImages ? renderMcpPagePreview : undefined,
        config.oauthPassword !== undefined,
      ),
      reportError: (error) => options.reportError("MCP read failed", error),
    });
    options.reportInfo("MCP read-only server listening", {
      url: server.url,
      publicOrigin: config.publicOrigin ?? null,
      imageTransfer: config.allowImages === true,
      oauth: config.oauthPassword !== undefined,
    });
    return server;
  });
}
