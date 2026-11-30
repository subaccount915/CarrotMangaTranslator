import type { ReviewRow } from "../../shared/reviewTable";

export function reuseCliReviewRows(
  current: ReviewRow[],
  previous: ReviewRow[],
): ReviewRow[] {
  if (current.length !== previous.length)
    throw new Error(
      `Saved review has ${previous.length} rows, current OCR has ${current.length}.`,
    );
  return current.map((row, index) => {
    const saved = previous[index];
    if (
      row.page_index !== saved.page_index ||
      row.page_name !== saved.page_name ||
      row.block_order !== saved.block_order ||
      row.source_text !== saved.source_text
    )
      throw new Error(
        `Saved review does not match OCR at ${row.page_name}, block ${row.block_order}.`,
      );
    return {
      ...row,
      translated_text: saved.translated_text,
      review_status: saved.review_status,
      review_note: saved.review_note,
    };
  });
}
