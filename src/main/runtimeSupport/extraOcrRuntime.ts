import type { TranslationOptions } from "../appSettings";
import { loadAppRuntimeModule } from "../runtimeModuleLoader";
export type ExtraOcrLayout = {
  python: string;
  script: string;
  cache: string;
  env: NodeJS.ProcessEnv;
};

export async function prepareExtraOcrRuntime(
  options: TranslationOptions,
  verifyModel = false,
): Promise<ExtraOcrLayout> {
  const module = loadAppRuntimeModule("extraOcr") as {
    ensureExtraOcrRuntime: (
      options: TranslationOptions,
    ) => Promise<ExtraOcrLayout>;
    verifyExtraOcrModel: (
      options: TranslationOptions,
    ) => Promise<ExtraOcrLayout>;
  };
  return verifyModel
    ? module.verifyExtraOcrModel(options)
    : module.ensureExtraOcrRuntime(options);
}
