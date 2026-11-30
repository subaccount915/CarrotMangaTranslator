import React from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui/Button";
import { Modal } from "./ui/Modal";
import { ModalActionBar, ModalActionButtons } from "./ui/ModalActionBar";
import {
  StyleGuideAnalysisActions,
  StyleGuideBudgetSummary,
  StyleGuideTabContent,
  StyleGuideTabs,
} from "./styleGuide/StyleGuideChrome";
import {
  StyleGuideFileActions,
  StyleGuideTabBar,
} from "./styleGuide/StyleGuideFileExchange";
import type { useStyleGuideModalModel } from "./styleGuide/useStyleGuideModalModel";

// eslint-disable-next-line max-lines-per-function -- Keeps the production modal and its existing tab bar together.
export function StyleGuidePrimaryModal({
  onApplyExisting,
  onImport,
  focusImport,
  jobActive,
  model,
  onAnalyze,
  onClose,
  onReset,
}: {
  onApplyExisting?: () => void;
  onImport: () => void;
  focusImport: boolean;
  jobActive: boolean;
  model: ReturnType<typeof useStyleGuideModalModel>;
  onAnalyze: () => void;
  onClose: () => void;
  onReset: () => Promise<void>;
}): React.JSX.Element {
  const { t } = useTranslation("components");
  return (
    <Modal
      title={t("styleGuide.title")}
      size="xl"
      onClose={onClose}
      closeDisabled={model.resetting}
      bodyClassName="style-guide-body"
      footer={
        <StyleGuideFooter
          jobActive={jobActive}
          model={model}
          onClose={onClose}
          onReset={onReset}
        />
      }
    >
      {model.chapterAvailable ? (
        <StyleGuideAnalysisActions
          analyzing={model.analyzing}
          disabled={model.working || !model.chapterAvailable}
          engine={model.researchEngine}
          onEngineChange={model.setResearchEngine}
          onAnalyze={onAnalyze}
        />
      ) : null}

      <StyleGuideTabBar
        tabs={
          <StyleGuideTabs
            active={model.tab}
            onChange={model.setTab}
            chapterAvailable={model.chapterAvailable}
          />
        }
        actions={
          <StyleGuideFileActions
            focusImport={focusImport}
            busy={model.exchange.fileBusy}
            disabled={!model.guide || model.working}
            exportDisabled={
              !model.guide?.glossary.length && !model.guide?.characters.length
            }
            onExport={() => void model.exchange.exportFile()}
            onImport={onImport}
          />
        }
      />
      {model.tab === "glossary" && onApplyExisting ? (
        <Button
          onClick={onApplyExisting}
          disabled={
            jobActive ||
            model.working ||
            !model.guide?.glossary.some(
              (entry) =>
                entry.enabled && entry.source.trim() && entry.target.trim(),
            )
          }
        >
          {t("styleGuide.applyExisting.open")}
        </Button>
      ) : null}
      <StyleGuideTabContent
        busy={model.busy}
        guide={model.guide}
        memory={model.memory}
        onGuideChange={model.setGuide}
        onMemoryChange={model.setMemory}
        tab={model.tab}
        usage={model.usage}
        usageStatus={model.usageStatus}
      />
    </Modal>
  );
}

function StyleGuideFooter({
  jobActive,
  model,
  onClose,
  onReset,
}: {
  jobActive: boolean;
  model: ReturnType<typeof useStyleGuideModalModel>;
  onClose: () => void;
  onReset: () => Promise<void>;
}): React.JSX.Element {
  const { t } = useTranslation("components");
  return (
    <ModalActionBar
      className="style-guide-footer"
      leading={
        <StyleGuideBudgetSummary budget={model.budget} locale={model.locale} />
      }
      actions={
        <>
          {model.chapterAvailable ? (
            <Button
              variant="danger"
              onClick={() => void onReset()}
              disabled={
                !model.guide ||
                model.working ||
                jobActive ||
                !model.chapterAvailable
              }
              aria-busy={model.resetting}
            >
              {t(
                model.resetting
                  ? "styleGuide.reset.running"
                  : "styleGuide.reset.button",
              )}
            </Button>
          ) : null}
          <ModalActionButtons
            cancel={{
              label: t("common.cancel"),
              onClick: onClose,
              disabled: model.resetting,
            }}
            confirm={{
              label: t("common.save"),
              onClick: () => void model.saveGuide(),
              disabled: !model.guide || model.working,
            }}
          />
        </>
      }
    />
  );
}
