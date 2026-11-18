import { app } from "electron";
import { getAppPaths } from "../appPaths";
import { CodexAppServerClient } from "../codexAppServerClient";
import type { TranslationOptions } from "../appSettings";
import { mkdir, readFile, writeFile, access } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";

/** Import only an existing ChatGPT login, never global configuration or API keys. */
export async function reuseExistingChatGptOcrAuthentication(
  destinationHome: string,
  sourceHome = join(homedir(), ".codex"),
): Promise<boolean> {
  const destination = join(destinationHome, "auth.json");
  if (await exists(destination)) return false;
  let bytes: Buffer;
  try {
    bytes = await readFile(join(sourceHome, "auth.json"));
  } catch (error) {
    if (hasCode(error, "ENOENT")) return false;
    throw error;
  }
  let credential: unknown;
  try {
    credential = JSON.parse(bytes.toString("utf8"));
  } catch (_error) {
    // error-policy-allow: never expose credential bytes through JSON parse errors.
    return false;
  }
  if (!isChatGptCredential(credential)) return false;
  await mkdir(destinationHome, { recursive: true });
  try {
    await writeFile(destination, bytes, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (hasCode(error, "EEXIST")) return false;
    throw error;
  }
  return true;
}
function isChatGptCredential(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const object = value as Record<string, unknown>;
  if (object.auth_mode !== "chatgpt" || object.OPENAI_API_KEY) return false;
  const tokens = object.tokens;
  return Boolean(
    tokens &&
    typeof tokens === "object" &&
    typeof (tokens as Record<string, unknown>).access_token === "string",
  );
}
async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (error) {
    if (hasCode(error, "ENOENT")) return false;
    throw error;
  }
}
function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

export type ChatGptOcrClient = Pick<
  CodexAppServerClient,
  "readAccount" | "runEphemeralTurn" | "dispose"
>;
const productionRuntime = {
  reuseAuthentication: () => {
    const paths = getAppPaths();
    return reuseExistingChatGptOcrAuthentication(
      paths.codexHomeDir ?? join(paths.dataRoot, "codex"),
    );
  },
  start: (options: TranslationOptions) =>
    CodexAppServerClient.start({
      paths: getAppPaths(),
      appVersion: app.getVersion(),
      signal: options.abortSignal,
    }),
};

export type ChatGptOcrRuntime = {
  start: (options: TranslationOptions) => Promise<ChatGptOcrClient>;
  reuseAuthentication?: () => Promise<boolean>;
};
export async function openChatGptOcrConnection(
  options: TranslationOptions,
  runtime: ChatGptOcrRuntime = productionRuntime,
) {
  if (options.ocrPipeline !== "chatgpt" || !options.codexModel?.trim())
    throw new Error(
      "ChatGPT OCR requires the model selected in ChatGPT settings.",
    );
  let client = await runtime.start(options);
  try {
    let account = await client.readAccount(true);
    if (
      !account.account &&
      runtime.reuseAuthentication &&
      (await runtime.reuseAuthentication())
    ) {
      await client.dispose();
      client = await runtime.start(options);
      account = await client.readAccount(true);
    }
    if (account.account?.type !== "chatgpt")
      throw new Error("ChatGPT OCR: sign in with ChatGPT in Settings > LLM.");
  } catch (error) {
    await client.dispose();
    throw error;
  }
  return client;
}
export async function verifyChatGptOcrConnection(options: TranslationOptions) {
  const client = await openChatGptOcrConnection(options);
  await client.dispose();
}
