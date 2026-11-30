import React from "react";
import { useTranslation } from "react-i18next";
import type { CodexBoundaryPreview } from "../../../shared/inpaintingTypes";
import { openCodexBoundaryDialog } from "../lib/codexBoundaryDialog";
import { Button } from "./ui/Button";

export function BoundaryPreviewAction({
  preview,
}: {
  preview: CodexBoundaryPreview;
}) {
  const { t } = useTranslation("renderer");
  return (
    <Button size="sm" onClick={() => openCodexBoundaryDialog(preview)}>
      {t("codexBoundary.open")}
    </Button>
  );
}
