import type { TextBoxFitReason } from "../lib/fitBlockToText";
import React from "react";
import { useTranslation } from "react-i18next";
import type { TransformEditorMode } from "../../../shared/panelBridgeTypes";
import type { TranslationBlock } from "../../../shared/textTypes";
import { useWorkspacePreference } from "../hooks/useWorkspacePreference";
import { normalizeRotationDeg } from "../lib/blockFormatGeometry";
import {
  bboxFieldMinimumPixels,
  bboxFieldToPixels,
  bboxFieldMaximumPixels,
  constrainTransformBbox,
  resolveTransformBbox,
  updateBboxFromPixels,
  type BboxField,
  type PageSize,
} from "../lib/transformEditorModel";
import { Button } from "./ui/Button";
import { RangeInput } from "./ui/Field";
import { TransformNumberField } from "./TransformNumberField";
import { PerspectiveEditorControls } from "./PerspectiveEditorControls";
import { CurveEditorControls } from "./CurveEditorControls";
import { WarpEditorControls } from "./WarpEditorControls";
import { CheckboxField } from "./ui/CheckboxField";

type TransformEditorGroupProps = {
  block: TranslationBlock;
  disabled: boolean;
  mode: TransformEditorMode;
  pageSize: PageSize | null;
  templateMode?: boolean;
  onFitTextBox?: () => TextBoxFitReason | null;
  onSelectMode: (mode: TransformEditorMode) => void;
  onUpdate: (patch: Partial<TranslationBlock>) => void;
};

export function TransformEditorGroup({
  block,
  disabled,
  mode,
  pageSize,
  templateMode = false,
  onSelectMode,
  onFitTextBox,
  onUpdate,
}: TransformEditorGroupProps): React.JSX.Element {
  const { t } = useTranslation("components");
  const resolvedPageSize = pageSize ?? { width: 1000, height: 1000 };
  return (
    <div className="editor-group transform-editor-group">
      <div className="editor-group-head">
        <h3>{t("transform.title")}</h3>
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled}
          onClick={() =>
            onUpdate({
              rotationDeg: 0,
              perspectiveTransform: undefined,
              curveLayout: undefined,
              warpTransform: undefined,
            })
          }
        >
          {t("transform.resetAll")}
        </Button>
      </div>
      <TransformModeTabs
        disabled={disabled}
        mode={mode}
        onSelectMode={onSelectMode}
      />
      {mode === "select" ? (
        <GeneralTransformControls
          block={block}
          disabled={disabled}
          pageSize={resolvedPageSize}
          templateMode={templateMode}
          onFitTextBox={onFitTextBox}
          onUpdate={onUpdate}
        />
      ) : null}
      {mode === "perspective" ? (
        <PerspectiveEditorControls
          block={block}
          disabled={disabled}
          pageSize={resolvedPageSize}
          onUpdate={onUpdate}
        />
      ) : null}
      {mode === "curve" ? (
        <CurveEditorControls
          block={block}
          disabled={disabled}
          pageSize={resolvedPageSize}
          onUpdate={onUpdate}
        />
      ) : null}
      {mode === "warp" ? (
        <WarpEditorControls
          block={block}
          disabled={disabled}
          pageSize={resolvedPageSize}
          onUpdate={onUpdate}
        />
      ) : null}
    </div>
  );
}

function TransformModeTabs({
  disabled,
  mode,
  onSelectMode,
}: {
  disabled: boolean;
  mode: TransformEditorMode;
  onSelectMode: (mode: TransformEditorMode) => void;
}): React.JSX.Element {
  const { t } = useTranslation("components");
  const modes: TransformEditorMode[] = [
    "select",
    "perspective",
    "curve",
    "warp",
  ];
  return (
    <div
      className="transform-mode-tabs"
      role="toolbar"
      aria-label={t("transform.modeLabel")}
    >
      {modes.map((entry) => (
        <Button
          key={entry}
          type="button"
          aria-pressed={mode === entry}
          disabled={disabled}
          onClick={() => onSelectMode(entry)}
          variant="bare"
        >
          {t(`transform.modes.${entry}`)}
        </Button>
      ))}
    </div>
  );
}

function GeneralTransformControls({
  block,
  disabled,
  pageSize,
  templateMode,
  onFitTextBox,
  onUpdate,
}: {
  block: TranslationBlock;
  disabled: boolean;
  pageSize: PageSize;
  templateMode: boolean;
  onFitTextBox?: () => TextBoxFitReason | null;
  onUpdate: (patch: Partial<TranslationBlock>) => void;
}): React.JSX.Element {
  const { t } = useTranslation("components");
  const [lockRatio, setLockRatio] =
    useWorkspacePreference("transformLockRatio");
  const bbox = resolveTransformBbox(block, pageSize);
  const updateField = (field: BboxField, value: number): void => {
    const next = constrainTransformBbox(
      block,
      updateBboxFromPixels({
        bbox,
        field,
        lockRatio,
        pageSize,
        value,
      }),
    );
    onUpdate({ renderBbox: next, renderBboxSpace: "normalized_1000" });
  };
  return (
    <div className="transform-mode-panel">
      <TransformBboxFields
        bbox={bbox}
        disabled={disabled}
        lockRatio={lockRatio}
        pageSize={pageSize}
        templateMode={templateMode}
        onCommit={updateField}
      />
      <CheckboxField
        variant="bare"
        className="transform-lock-ratio"
        label={t("transform.lockRatio")}
        checked={lockRatio}
        disabled={disabled}
        onCheckedChange={setLockRatio}
      />
      {!templateMode && onFitTextBox ? (
        <FitTextBoxControl
          key={block.id}
          disabled={disabled}
          onFitTextBox={onFitTextBox}
        />
      ) : null}
      <RotationControl block={block} disabled={disabled} onUpdate={onUpdate} />
      {!templateMode ? (
        <p className="transform-help">{t("transform.hints.select")}</p>
      ) : null}
    </div>
  );
}

function FitTextBoxControl({
  disabled,
  onFitTextBox,
}: {
  disabled: boolean;
  onFitTextBox: () => TextBoxFitReason | null;
}): React.JSX.Element {
  const { t } = useTranslation("components");
  const [fitFeedback, setFitFeedback] = React.useState<
    TextBoxFitReason | "requested" | "failed" | null
  >(null);
  return (
    <>
      <Button
        disabled={disabled}
        onClick={() => {
          try {
            setFitFeedback(onFitTextBox() ?? "requested");
          } catch (error) {
            console.error("Failed to fit block to text", error);
            setFitFeedback("failed");
          }
        }}
      >
        {t("transform.fitTextBox")}
      </Button>
      <p className="transform-help">{t("transform.fitTextBoxHelp")}</p>
      {fitFeedback ? (
        <p
          role="status"
          className={
            fitFeedback === "requested" ? "transform-help" : "transform-warning"
          }
        >
          {fitFeedback === "requested"
            ? t("transform.fitTextBoxRequested")
            : fitFeedback === "failed"
              ? t("transform.fitTextBoxFailed")
              : t(`transform.fitTextBoxError.${fitFeedback}`)}
        </p>
      ) : null}
    </>
  );
}

function TransformBboxFields({
  bbox,
  disabled,
  lockRatio,
  pageSize,
  templateMode,
  onCommit,
}: {
  bbox: TranslationBlock["bbox"];
  disabled: boolean;
  lockRatio: boolean;
  pageSize: PageSize;
  templateMode: boolean;
  onCommit: (field: BboxField, value: number) => void;
}): React.JSX.Element {
  const fields: BboxField[] = templateMode ? ["w", "h"] : ["x", "y", "w", "h"];
  return (
    <div className="transform-box-grid">
      {fields.map((field) => (
        <BboxNumberField
          key={field}
          field={field}
          blockBbox={bbox}
          disabled={disabled}
          lockRatio={lockRatio}
          pageSize={pageSize}
          onCommit={onCommit}
        />
      ))}
    </div>
  );
}

function BboxNumberField({
  field,
  blockBbox,
  disabled,
  lockRatio,
  pageSize,
  onCommit,
}: {
  field: BboxField;
  blockBbox: TranslationBlock["bbox"];
  disabled: boolean;
  lockRatio: boolean;
  pageSize: PageSize;
  onCommit: (field: BboxField, value: number) => void;
}): React.JSX.Element {
  const { t } = useTranslation("components");
  return (
    <TransformNumberField
      label={t(`transform.fields.${field}`)}
      value={bboxFieldToPixels(blockBbox, field, pageSize)}
      min={bboxFieldMinimumPixels(field, pageSize)}
      max={bboxFieldMaximumPixels(blockBbox, field, pageSize, lockRatio)}
      unit="px"
      disabled={disabled}
      onCommit={(value) => onCommit(field, value)}
    />
  );
}

function RotationControl({
  block,
  disabled,
  onUpdate,
}: Pick<
  TransformEditorGroupProps,
  "block" | "disabled" | "onUpdate"
>): React.JSX.Element {
  const { t } = useTranslation("components");
  const angle = normalizeRotationDeg(block.rotationDeg ?? 0);
  return (
    <div
      className="transform-rotation-row"
      role="group"
      aria-label={t("transform.rotation")}
    >
      <span>{t("transform.rotation")}</span>
      <RangeInput
        aria-label={`${t("transform.rotation")} ${t("transform.controlKinds.slider")}`}
        min={-180}
        max={180}
        step={0.1}
        value={angle}
        disabled={disabled}
        onChange={(event) =>
          onUpdate({ rotationDeg: Number(event.target.value) })
        }
      />
      <TransformNumberField
        label=""
        ariaLabel={`${t("transform.rotation")} ${t("transform.controlKinds.value")} (°)`}
        value={angle}
        min={-360}
        max={360}
        step={0.1}
        unit="°"
        disabled={disabled}
        hasSlider
        onCommit={(rotationDeg) =>
          onUpdate({ rotationDeg: normalizeRotationDeg(rotationDeg) })
        }
      />
      <Button
        type="button"
        className="transform-inline-reset"
        disabled={disabled || angle === 0}
        onClick={() => onUpdate({ rotationDeg: 0 })}
        variant="bare"
      >
        {t("transform.resetRotation")}
      </Button>
    </div>
  );
}
