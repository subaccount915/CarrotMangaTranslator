import React from "react";
import { useTranslation } from "react-i18next";
import type { CodexBoundaryPreview } from "../../../shared/inpaintingTypes";
import type { PixelRect } from "../../../shared/region";
import { Modal } from "./ui/Modal";
import styles from "./CodexBoundaryDialog.module.css";

export function CodexBoundaryDialog({
  preview,
  onClose,
  footer,
}: {
  preview: CodexBoundaryPreview;
  onClose: () => void;
  footer?: React.ReactNode;
}) {
  const { t } = useTranslation("renderer");
  const { focus, context } = preview;
  return (
    <Modal
      size="lg"
      title={t("codexBoundary.title")}
      onClose={onClose}
      footer={footer}
      closeOnBackdrop
    >
      <PageLocation preview={preview} />
      <div className={styles.comparison}>
        <BoundaryCrop
          src={preview.sourceUrl}
          label={t("codexBoundary.source")}
          context={context}
          focus={focus}
        />
        <BoundaryCrop
          src={preview.registeredUrl}
          label={t("codexBoundary.returned")}
          context={context}
          focus={focus}
        />
      </div>
    </Modal>
  );
}

function PageLocation({ preview }: { preview: CodexBoundaryPreview }) {
  const { t } = useTranslation("renderer");
  const { focus, workArea, pageWidth, pageHeight } = preview;
  return (
    <section
      className={styles.location}
      aria-label={t("codexBoundary.pageLocation")}
    >
      <svg
        className={styles.map}
        aria-hidden="true"
        viewBox={`0 0 ${pageWidth} ${pageHeight}`}
      >
        <rect
          className={styles.page}
          x={0}
          y={0}
          width={pageWidth}
          height={pageHeight}
        />
        <rect
          className={styles.workArea}
          x={workArea.x}
          y={workArea.y}
          width={workArea.w}
          height={workArea.h}
          vectorEffect="non-scaling-stroke"
        />
        <path
          className={styles.marker}
          d={`M0 ${focus.y + focus.h / 2} H${focus.x} M${focus.x + focus.w / 2} 0 V${focus.y}`}
          vectorEffect="non-scaling-stroke"
        />
        <rect
          className={styles.focus}
          x={focus.x}
          y={focus.y}
          width={focus.w}
          height={focus.h}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className={styles.details}>
        <strong>{preview.pageName || t("codexBoundary.pageLocation")}</strong>
        <span>
          {t("codexBoundary.pageSize", { w: pageWidth, h: pageHeight })}
        </span>
        <strong>{t("codexBoundary.workArea")}</strong>
        <span>{t("codexBoundary.rect", workArea)}</span>
        <strong>{t(`codexBoundary.kinds.${preview.kind}`)}</strong>
        <span>{t("codexBoundary.rect", focus)}</span>
      </div>
    </section>
  );
}

function BoundaryCrop({
  src,
  label,
  context,
  focus,
}: {
  src: string;
  label: string;
  context: PixelRect;
  focus: PixelRect;
}) {
  const { t } = useTranslation("renderer");
  const [failed, setFailed] = React.useState<string>();
  return (
    <figure className={styles.crop}>
      <figcaption>{label}</figcaption>
      {src === failed ? (
        <span role="status">{t("codexBoundary.imageFailed")}</span>
      ) : (
        <div
          className={styles.imageFrame}
          style={{
            aspectRatio: `${context.w} / ${context.h}`,
            maxWidth: `${(48 * context.w) / context.h}vh`,
          }}
        >
          <img src={src} alt={label} onError={() => setFailed(src)} />
          <svg
            aria-hidden="true"
            viewBox={`${context.x} ${context.y} ${context.w} ${context.h}`}
            preserveAspectRatio="none"
          >
            <rect
              className={styles.outline}
              x={focus.x}
              y={focus.y}
              width={focus.w}
              height={focus.h}
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </div>
      )}
    </figure>
  );
}
