import React from "react";
import { useTranslation } from "react-i18next";
import { IconPlus } from "@tabler/icons-react";
import {
  resolveAppCommandLabel,
  type AppCommandLabels,
} from "../lib/appCommandTypes";
import { ActionMenu } from "./ui/ActionMenu";
export function SidebarAddMenu({
  commandLabels,
  jobActive,
  onOpenTranslationSource,
  onOpenBatchImport,
  onOpenShareImport,
  onOpenShareBatchImport,
}: {
  commandLabels?: AppCommandLabels;
  jobActive: boolean;
  onOpenTranslationSource: () => void;
  onOpenBatchImport: () => void;
  onOpenShareImport: () => void;
  onOpenShareBatchImport?: () => void;
}): React.JSX.Element {
  const { t } = useTranslation("components");
  return (
    <ActionMenu
      label={t("sidebar.addSource")}
      triggerIcon={<IconPlus size={16} aria-hidden="true" />}
      disabled={jobActive}
      items={[
        {
          label: resolveAppCommandLabel(
            commandLabels,
            "open-translate-source",
            t("sidebar.translate"),
          ),
          run: onOpenTranslationSource,
        },
        {
          label: resolveAppCommandLabel(
            commandLabels,
            "open-batch",
            t("sidebar.batchTranslate"),
          ),
          run: onOpenBatchImport,
        },
        {
          label: resolveAppCommandLabel(
            commandLabels,
            "open-share-import",
            t("sidebar.importWork"),
          ),
          run: onOpenShareImport,
        },
        ...(onOpenShareBatchImport
          ? [
              {
                label: resolveAppCommandLabel(
                  commandLabels,
                  "open-share-batch-import",
                  t("sidebar.importWorkBatch"),
                ),
                run: onOpenShareBatchImport,
              },
            ]
          : []),
      ]}
    />
  );
}
