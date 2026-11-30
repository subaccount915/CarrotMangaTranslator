import React from "react";
import { ControlTooltip } from "../ui/ControlTooltip";
import { useTranslation } from "react-i18next";
import {
  MODEL_PROVIDER_OPTIONS,
  findCodexModelOption,
} from "../settingsOptions";
import {
  MAX_MAX_TOKENS,
  MIN_CONTEXT_TOKENS,
  MIN_MAX_TOKENS,
  resolveRecommendedGenerationLimits,
} from "../../../../shared/modelPresets";
import type { ModelProvider } from "../../../../shared/settingsTypes";
import type { EngineSettingsPanelProps } from "./EngineSettingsPanelTypes";
import { SettingsNumberField } from "./SettingsNumberField";
import { SelectionSurface } from "../ui/SelectionCard";
import { Button } from "../ui/Button";

type TranslationEngineSelectorProps = Pick<
  EngineSettingsPanelProps,
  | "apiProvider"
  | "clearTestState"
  | "controlsBusy"
  | "modelProvider"
  | "setApiProvider"
  | "setModelProvider"
>;

export function TranslationEngineSelector({
  clearTestState,
  controlsBusy,
  apiProvider,
  modelProvider,
  setApiProvider,
  setModelProvider,
}: TranslationEngineSelectorProps): React.JSX.Element {
  const { t } = useTranslation("components");
  const selected =
    modelProvider === "openai-api" &&
    (apiProvider === "qwen-local" || apiProvider === "dlx")
      ? apiProvider
      : modelProvider;
  return (
    <ModelProviderCards
      ariaLabel={t("settings.engine.provider.label")}
      controlsBusy={controlsBusy}
      providers={[
        ...MODEL_PROVIDER_OPTIONS.map((option) => option.id),
        "qwen-local",
        "dlx",
      ]}
      selectedProvider={selected}
      onProviderChange={(provider) => {
        clearTestState();
        if (provider === "qwen-local" || provider === "dlx") {
          setApiProvider(provider);
          setModelProvider("openai-api");
        } else {
          if (
            provider === "openai-api" &&
            (apiProvider === "qwen-local" || apiProvider === "dlx")
          )
            setApiProvider("custom");
          setModelProvider(provider);
        }
      }}
    />
  );
}

type ProviderChoice = ModelProvider | "qwen-local" | "dlx";
type ModelProviderCardsProps<T extends ProviderChoice> = {
  ariaLabel: string;
  controlsBusy: boolean;
  onProviderChange: (provider: T) => void;
  providers: readonly T[];
  selectedProvider: T;
};

export function ModelProviderCards<T extends ProviderChoice>({
  ariaLabel,
  controlsBusy,
  onProviderChange,
  providers,
  selectedProvider,
}: ModelProviderCardsProps<T>): React.JSX.Element {
  const { t } = useTranslation("components");
  const visibleOptions = [
    ...MODEL_PROVIDER_OPTIONS,
    {
      id: "qwen-local" as const,
      labelKey: "settings.options.providers.qwen.label",
    },
    { id: "dlx" as const, labelKey: "settings.options.providers.dlx.label" },
  ].filter((option): option is typeof option & { id: T } =>
    (providers as readonly ProviderChoice[]).includes(option.id),
  );
  return (
    <div
      className="settings-provider-grid"
      data-option-count={visibleOptions.length}
      role="radiogroup"
      aria-label={ariaLabel}
    >
      {visibleOptions.map((option) => {
        const control = (
          <SelectionSurface
            key={option.id}
            as="button"
            type="button"
            role="radio"
            className="settings-provider-card"
            data-provider-id={option.id}
            selected={selectedProvider === option.id}
            tabIndex={selectedProvider === option.id ? 0 : -1}
            onClick={() => onProviderChange(option.id)}
            onKeyDown={(event) =>
              moveProviderFocus(
                event,
                option.id,
                visibleOptions,
                onProviderChange,
              )
            }
            disabled={controlsBusy}
            aria-checked={selectedProvider === option.id}
          >
            <span className="settings-provider-card-head">
              <strong>{t(option.labelKey)}</strong>
              <span className="settings-provider-marker" aria-hidden="true" />
            </span>
          </SelectionSurface>
        );
        return option.id === "openai-api" ? (
          <ControlTooltip
            floating
            key={option.id}
            content={t("settings.options.providers.api.description")}
          >
            {control}
          </ControlTooltip>
        ) : (
          control
        );
      })}
    </div>
  );
}

function moveProviderFocus<T extends ProviderChoice>(
  event: React.KeyboardEvent<HTMLElement>,
  provider: T,
  options: readonly { id: T }[],
  onProviderChange: (provider: T) => void,
): void {
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key))
    return;
  event.preventDefault();
  const currentIndex = options.findIndex((option) => option.id === provider);
  const direction =
    event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
  const nextProvider =
    options[(currentIndex + direction + options.length) % options.length].id;
  onProviderChange(nextProvider);
  event.currentTarget
    .closest('[role="radiogroup"]')
    ?.querySelector<HTMLButtonElement>(`[data-provider-id="${nextProvider}"]`)
    ?.focus();
}

type GenerationLimitsFieldsProps = Pick<
  EngineSettingsPanelProps,
  | "apiModel"
  | "clearTestState"
  | "codexModel"
  | "contextTokens"
  | "controlsBusy"
  | "maxTokens"
  | "modelProvider"
  | "setContextTokens"
  | "setMaxTokens"
  | "submit"
> & {
  codexModelLabel?: string;
  contextFieldMode?: "provider" | "model";
};

export function GenerationLimitsFields(
  props: GenerationLimitsFieldsProps,
): React.JSX.Element {
  const { i18n, t } = useTranslation("components");
  const recommendation = resolveLimitRecommendation(props);
  const numberFormatter = React.useMemo(
    () => new Intl.NumberFormat(i18n.resolvedLanguage ?? i18n.language),
    [i18n.language, i18n.resolvedLanguage],
  );
  const alreadyRecommended =
    Number(props.maxTokens) === recommendation.maxTokens &&
    Number(props.contextTokens) === recommendation.contextTokens;
  const modelLimits =
    props.modelProvider === "openai-codex"
      ? null
      : resolveModelLimitsCopy({
          contextWindowTokens: recommendation.contextWindowTokens,
          maxOutputTokens: recommendation.maxOutputTokens,
          numberFormatter,
          t,
        });

  return (
    <div className="settings-limit-stack">
      {props.modelProvider === "openai-codex" ? null : (
        <div className="settings-limit-toolbar">
          <div className="settings-limit-recommendation">
            <strong>
              {t("settings.engine.limits.recommendedFor", {
                model: recommendation.modelLabel,
              })}
            </strong>
            <span>
              {t(
                props.modelProvider === "gemma"
                  ? "settings.engine.limits.recommendedValuesGemma"
                  : "settings.engine.limits.recommendedValuesRemote",
                {
                  contextTokens: numberFormatter.format(
                    recommendation.contextTokens,
                  ),
                  maxTokens: numberFormatter.format(recommendation.maxTokens),
                },
              )}
            </span>
            {modelLimits ? <small>{modelLimits}</small> : null}
          </div>
          <Button
            type="button"
            className="settings-limit-apply"
            disabled={props.controlsBusy || alreadyRecommended}
            onClick={() => {
              props.clearTestState();
              props.setMaxTokens(String(recommendation.maxTokens));
              props.setContextTokens(String(recommendation.contextTokens));
            }}
            variant="bare"
          >
            {alreadyRecommended
              ? t("settings.engine.limits.recommendedApplied")
              : t("settings.engine.limits.applyRecommended")}
          </Button>
        </div>
      )}
      <div className="settings-limit-grid">
        <MaxTokensField {...props} />
        <ContextTokensField {...props} />
      </div>
    </div>
  );
}

type MaxTokensFieldProps = Pick<
  EngineSettingsPanelProps,
  | "clearTestState"
  | "controlsBusy"
  | "maxTokens"
  | "modelProvider"
  | "setMaxTokens"
  | "submit"
>;

function MaxTokensField({
  clearTestState,
  controlsBusy,
  maxTokens,
  modelProvider,
  setMaxTokens,
  submit,
}: MaxTokensFieldProps): React.JSX.Element {
  const { t } = useTranslation("components");
  return (
    <div className="settings-field-stack settings-limit-field">
      <SettingsNumberField
        tooltip={t(
          modelProvider === "gemma"
            ? "settings.engine.maxTokens.gemmaDescription"
            : "settings.engine.maxTokens.remoteDescription",
        )}
        ariaLabel={t("settings.engine.maxTokens.label")}
        min={MIN_MAX_TOKENS}
        max={MAX_MAX_TOKENS}
        step={100}
        value={maxTokens}
        disabled={controlsBusy}
        onSubmit={submit}
        onValueChange={(next) => {
          clearTestState();
          setMaxTokens(next);
        }}
      />
    </div>
  );
}

type ContextTokensFieldProps = Pick<
  EngineSettingsPanelProps,
  | "clearTestState"
  | "contextTokens"
  | "controlsBusy"
  | "modelProvider"
  | "setContextTokens"
  | "submit"
> &
  Pick<GenerationLimitsFieldsProps, "contextFieldMode">;

function ContextTokensField({
  clearTestState,
  contextTokens,
  contextFieldMode,
  controlsBusy,
  modelProvider,
  setContextTokens,
  submit,
}: ContextTokensFieldProps): React.JSX.Element {
  const { t } = useTranslation("components");
  const contextCopy =
    contextFieldMode === "model"
      ? "model"
      : modelProvider === "gemma"
        ? "gemma"
        : "remote";
  return (
    <div className="settings-field-stack settings-limit-field">
      <SettingsNumberField
        tooltip={t(`settings.engine.contextTokens.${contextCopy}Description`)}
        ariaLabel={t(`settings.engine.contextTokens.${contextCopy}Label`)}
        min={MIN_CONTEXT_TOKENS}
        step={1024}
        value={contextTokens}
        disabled={controlsBusy}
        onSubmit={submit}
        onValueChange={(next) => {
          clearTestState();
          setContextTokens(next);
        }}
      />
    </div>
  );
}

function resolveLimitRecommendation({
  apiModel,
  codexModelLabel,
  codexModel,
  modelProvider,
}: Pick<
  GenerationLimitsFieldsProps,
  "apiModel" | "codexModel" | "codexModelLabel" | "modelProvider"
>) {
  const model = resolveModelForProvider(modelProvider, codexModel, apiModel);
  const limits = resolveRecommendedGenerationLimits(modelProvider, model);
  const preset = findCodexModelOption(model ?? "");
  return {
    ...limits,
    modelLabel:
      modelProvider === "gemma"
        ? "Gemma"
        : modelProvider === "claude-code"
          ? "Claude Code"
          : (codexModelLabel ?? preset?.label ?? (model?.trim() || "Custom")),
  };
}

function resolveModelForProvider(
  provider: ModelProvider,
  codexModel: string,
  apiModel: string,
): string | null {
  if (provider === "openai-codex") {
    return codexModel;
  }
  if (provider === "openai-api") {
    return apiModel;
  }
  return null;
}

function resolveModelLimitsCopy({
  contextWindowTokens,
  maxOutputTokens,
  numberFormatter,
  t,
}: {
  contextWindowTokens: number | null;
  maxOutputTokens: number | null;
  numberFormatter: Intl.NumberFormat;
  t: ReturnType<typeof useTranslation>["t"];
}): string {
  if (contextWindowTokens && maxOutputTokens) {
    return t("settings.engine.limits.publicLimits", {
      contextWindow: numberFormatter.format(contextWindowTokens),
      maxOutput: numberFormatter.format(maxOutputTokens),
    });
  }
  if (contextWindowTokens) {
    return t("settings.engine.limits.publicContextOnly", {
      contextWindow: numberFormatter.format(contextWindowTokens),
    });
  }
  return t("settings.engine.limits.unknownLimits");
}
