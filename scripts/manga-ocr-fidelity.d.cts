import type { ReviewRow } from "../src/shared/reviewTable";

export function verifyMangaDialogue(
  rows: ReviewRow[],
  unchanged: ReadonlySet<ReviewRow>,
  request: (instruction: string, input: string) => Promise<string>,
): Promise<void>;
