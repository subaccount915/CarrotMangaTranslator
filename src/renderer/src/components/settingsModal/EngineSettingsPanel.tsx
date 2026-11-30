import React from "react";
import { useTranslation } from "react-i18next";
import type { CodexAccountSnapshot } from "../../../../shared/codexAccountTypes";
import { MODEL_PROVIDER_OPTIONS } from "../settingsOptions";
import { ApiSettingsFields } from "./ApiSettingsFields";
import { CodexSettingsFields } from "./CodexSettingsFields";
import { ClaudeSettingsFields } from "./ClaudeSettingsFields";
import {
  GenerationLimitsFields,
  TranslationEngineSelector,
} from "./EngineCommonFields";
import type { EngineSettingsPanelProps } from "./EngineSettingsPanelTypes";
import { GemmaSettingsFields } from "./GemmaSettingsFields";
import { TranslationLanguageFields } from "./TranslationLanguageFields";
import { SettingsSection } from "./SettingsSection";
import { Input } from "../ui/Field";

export function EngineSettingsPanel(
  props: EngineSettingsPanelProps,
): React.JSX.Element {
  const { t } = useTranslation("components");
  return (
    <div className="settings-panel-stack">
      <SettingsSection title={t("settings.engine.provider.label")}>
        <TranslationEngineSelector {...props} />
      </SettingsSection>
      <SettingsSection title={t("settings.translation.title")}>
        <TranslationLanguageFields {...props} />
      </SettingsSection>
      <ProviderAndLimitsSections {...props} />
    </div>
  );
}

function ProviderAndLimitsSections(
  props: EngineSettingsPanelProps,
): React.JSX.Element {
  const { t } = useTranslation("components");
  const activeProvider = MODEL_PROVIDER_OPTIONS.find(
    (option) => option.id === props.modelProvider,
  );
  const isDlx =
    props.modelProvider === "openai-api" && props.apiProvider === "dlx";
  const isQwen =
    props.modelProvider === "openai-api" && props.apiProvider === "qwen-local";
  const title = isDlx
    ? t("settings.options.providers.dlx.label")
    : isQwen
      ? t("settings.options.providers.qwen.label")
      : activeProvider
        ? t(activeProvider.labelKey)
        : null;

  if (props.modelProvider === "openai-codex") {
    return <CodexProviderAndLimits {...props} title={title} />;
  }
  return (
    <>
      <SettingsSection className="settings-provider-section" title={title}>
        <NonCodexProviderSettingsFields {...props} />
      </SettingsSection>
      {!isDlx ? (
        <SettingsSection title={t("settings.engine.limits.title")}>
          <GenerationLimitsFields {...props} />
        </SettingsSection>
      ) : null}
    </>
  );
}

function CodexProviderAndLimits(
  props: EngineSettingsPanelProps & {
    title: React.ReactNode;
  },
): React.JSX.Element {
  const { t } = useTranslation("components");
  const [account, setAccount] = React.useState<CodexAccountSnapshot | null>(
    null,
  );
  const catalogReady =
    account?.authenticated === true && account.models.length > 0;
  const selectedModel = account?.models.find(
    (model) => model.id === props.codexModel,
  );
  return (
    <>
      <SettingsSection
        className="settings-provider-section"
        title={props.title}
      >
        <CodexSettingsFields {...props} onAccountSnapshotChange={setAccount} />
      </SettingsSection>
      {catalogReady ? (
        <SettingsSection title={t("settings.engine.limits.title")}>
          <GenerationLimitsFields
            {...props}
            codexModelLabel={selectedModel?.displayName}
          />
        </SettingsSection>
      ) : null}
    </>
  );
}

function NonCodexProviderSettingsFields(
  props: EngineSettingsPanelProps,
): React.JSX.Element {
  const { t } = useTranslation("components");
  if (props.modelProvider === "openai-api" && props.apiProvider === "dlx") {
    return <DlxSettingsFields {...props} />;
  }
  if (props.modelProvider === "claude-code")
    return (
      <ClaudeSettingsFields
        model={props.claudeModel ?? "default"}
        effort={props.claudeEffort ?? "high"}
        disabled={props.controlsBusy}
        onModel={(value) => props.setClaudeModel?.(value)}
        onEffort={(value) => props.setClaudeEffort?.(value)}
      />
    );
  if (props.modelProvider === "gemma") {
    return <GemmaSettingsFields {...props} />;
  }
  if (
    props.modelProvider === "openai-api" &&
    props.apiProvider === "qwen-local"
  ) {
    return (
      <>
        <p className="settings-note">
          {t("settings.options.providers.qwen.description")}
        </p>
        <ApiSettingsFields {...props} />
      </>
    );
  }
  return <ApiSettingsFields {...props} />;
}

function DlxSettingsFields(props: EngineSettingsPanelProps): React.JSX.Element {
  const { t } = useTranslation("components");
  return (
    <div className="settings-subsection-stack">
      <label>
        {t("settings.api.baseUrl")}
        <Input
          value={props.apiBaseUrl}
          disabled={props.controlsBusy}
          onChange={(event) => {
            props.clearTestState();
            props.setApiBaseUrl(event.target.value);
          }}
        />
      </label>
      <p className="settings-note">
        {t("settings.options.providers.dlx.description")}
      </p>
    </div>
  );
}
