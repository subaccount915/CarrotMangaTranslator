import type { TFunction } from "i18next";
import type { AppCommandMap } from "./appCommandTypes";
export function buildWorkShareBatchCommand(
  t: TFunction<"renderer">,
  open?: () => Promise<void>,
): Pick<AppCommandMap, "open-share-batch-import"> {
  return {
    "open-share-batch-import": {
      id: "open-share-batch-import",
      label: t("commands.importShareBatch.label"),
      keywords: t("commands.importShareBatch.keywords"),
      paletteVisible: true,
      run: () => void open?.(),
    },
  };
}
