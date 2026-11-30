import React from "react";
import { useTranslation } from "react-i18next";
import type { LibraryIndex } from "../../../shared/libraryTypes";
import type { ExportSelectionMap } from "../lib/exportSelection";
import { Button } from "./ui/Button";
import { CheckboxField } from "./ui/CheckboxField";

/** Select entire chapters from other library works without changing the editor. */
export function ExportOtherWorks({
  library,
  currentWorkId,
  selection,
  onChange,
}: {
  library: LibraryIndex;
  currentWorkId: string;
  selection: ExportSelectionMap;
  onChange: React.Dispatch<React.SetStateAction<ExportSelectionMap>>;
}): React.JSX.Element | null {
  const { t } = useTranslation("components");
  const [expanded, setExpanded] = React.useState(false);
  const works = library.works.filter(
    (work) => work.id !== currentWorkId && work.chapters.length > 0,
  );
  if (!works.length) return null;
  const selected = works
    .flatMap((work) => work.chapters)
    .filter((chapter) => selection.has(chapter.id)).length;
  return (
    <section className="translate-picker">
      <div className="translate-picker-head">
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {t("exportOptions.otherWorks", { count: selected })}
        </Button>
      </div>
      {expanded ? (
        <div className="translate-picker-list">
          {works.map((work) => (
            <div className="translate-chapter-row" key={work.id}>
              <div className="translate-chapter-head">
                <span className="translate-chapter-title">{work.title}</span>
              </div>
              {work.chapters.map((chapter) => (
                <div className="translate-chapter-head" key={chapter.id}>
                  <CheckboxField
                    checked={selection.has(chapter.id)}
                    label={t("exportOptions.otherWorkChapter", {
                      title: chapter.title,
                      count: chapter.pageCount,
                    })}
                    ariaLabel={`${work.title} · ${chapter.title}`}
                    onCheckedChange={(checked) =>
                      onChange((previous) => {
                        const next = new Map(previous);
                        if (checked) next.set(chapter.id, { kind: "all" });
                        else next.delete(chapter.id);
                        return next;
                      })
                    }
                  />
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
