import { randomUUID } from "node:crypto";
import type { MangaPage } from "../../shared/libraryTypes";
import type { TranslationBlock } from "../../shared/textTypes";
import { resolvePageBlockOrder } from "../../shared/blockReadingOrder";
import { pixelsToBbox } from "../../shared/bboxNormalization";
import type { AppPaths } from "../appPaths";
import { createBallonsCtdMask } from "../inpainting/ballonsCtdMask";
import type { InpaintingEngine } from "../inpainting/inpaintingEngine";
import { loadPageImage } from "../inpainting/imageIO";
import {
  bboxToPixelRect,
  expandRect,
  type PixelRect,
} from "../inpainting/maskGeometry";
import { overlayItemToBlock } from "../pipeline/overlayItems";
import {
  adjacentTitleRegions,
  expandTitleBelow,
  findLargeSubtitle,
  nearby,
  overlapFraction,
  union,
} from "./mangaCliChapterTitleGeometry";

type ChapterTitle = { number: number; label: string; subtitle: string };
type TitleBlocks = { header: TranslationBlock; subtitle?: TranslationBlock };
type SourceImage = Parameters<typeof loadPageImage>[1];

export function parseMangaArchiveChapterTitle(
  name: string,
): ChapterTitle | null {
  const match = /^Chapter\s+(\d{1,4})_\s*(.+)$/iu.exec(name.trim());
  if (!match) return null;
  const number = Number(match[1]);
  const subtitle = match[2]
    .replace(
      /\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2},\s+\d{4}$/iu,
      "",
    )
    .trim();
  if (!number || subtitle.length > 32 || !compactTitle(subtitle)) return null;
  return { number, label: `第${number}話`, subtitle };
}

export function resolveCanonicalTitleBlocks(
  page: MangaPage,
  title: ChapterTitle,
): TitleBlocks | null {
  const header = unique(
    page.blocks.filter((block) =>
      [title.label, title.label + title.subtitle].includes(block.sourceText),
    ),
  );
  if (!header) return null;
  const subtitle =
    header.sourceText === title.label
      ? unique(
          page.blocks.filter(
            (block) => block !== header && block.sourceText === title.subtitle,
          ),
        )
      : undefined;
  return { header, subtitle };
}

export async function reconcileMangaCliTitle(options: {
  title: ChapterTitle;
  page: MangaPage;
  paths: AppPaths;
  allowCtd: boolean;
  recognize: (page: MangaPage) => Promise<MangaPage>;
  signal: AbortSignal;
  decode?: SourceImage;
}): Promise<MangaPage> {
  const { page, title } = options;
  const heading = unique(
    page.blocks.filter(
      (block) => observedHeading(block.sourceText, title) !== null,
    ),
  );
  if (heading && observedHeading(heading.sourceText, title)?.length) {
    return replaceTitleBlocks(
      page,
      [heading],
      [{ ...heading, sourceText: title.label + title.subtitle }],
    );
  }
  const adjacent = heading && existingSubtitle(page, heading, title);
  if (heading && adjacent) {
    return replaceTitleBlocks(
      page,
      [heading, adjacent],
      [
        { ...heading, sourceText: title.label },
        { ...adjacent, sourceText: title.subtitle },
      ],
    );
  }
  const ctd = options.allowCtd
    ? await recoverTitleFromCtd(options, heading)
    : null;
  if (ctd) return ctd;
  return heading
    ? replaceTitleBlocks(
        page,
        [heading],
        [{ ...heading, sourceText: title.label }],
      )
    : page;
}

function observedHeading(text: string, title: ChapterTitle): string | null {
  const match = /^第\s*(\d{1,4})\s*[話话]\s*([\s\S]*)$/u.exec(
    text.normalize("NFKC").trim(),
  );
  if (!match) return null;
  const observed = compactTitle(match[2]);
  const expected = compactTitle(title.subtitle);
  if (observed.length > expected.length + 1) return null;
  return Number(match[1]) === title.number || observed === expected
    ? observed
    : null;
}

function compactTitle(text: string): string {
  return [...text.normalize("NFKC")]
    .filter((rune) =>
      /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(rune),
    )
    .join("");
}

function existingSubtitle(
  page: MangaPage,
  header: TranslationBlock,
  title: ChapterTitle,
) {
  const bounds = bboxToPixelRect(header.bbox, page);
  const expected = compactTitle(title.subtitle);
  return unique(
    page.blocks.filter((block) => {
      if (block === header) return false;
      const text = compactTitle(block.sourceText);
      return (
        text.length === expected.length &&
        [...text].some((glyph) => expected.includes(glyph)) &&
        nearby(bounds, bboxToPixelRect(block.bbox, page))
      );
    }),
  );
}

async function recoverTitleFromCtd(
  options: Parameters<typeof reconcileMangaCliTitle>[0],
  heading: TranslationBlock | undefined,
) {
  const { page, paths, signal, decode } = options;
  const image = await loadPageImage(page.imagePath, decode);
  const detector = createBallonsCtdMask(paths, "ballons-ctd", true);
  try {
    const { data, regions = [] } = await detector.mask.detect(
      image.toBitmap(),
      page.width,
      page.height,
      signal,
    );
    const split =
      heading && (await tryReadHorizontalSubtitle(options, heading, data));
    if (split) return split;
    const first = await readTitleCandidate(options, regions, heading);
    if (first || regions.length > 12) return first;
    const cropped = await detectCroppedTitleRegions(
      detector.mask,
      image,
      signal,
    );
    const combined = [...regions, ...cropped];
    const reread = await readTitleCandidate(options, combined, heading);
    return (
      reread ??
      readTitleCandidate(
        options,
        combined.map((rect) => expandTitleBelow(rect, page.width, page.height)),
        heading,
      )
    );
  } finally {
    await detector.dispose();
  }
}

async function tryReadHorizontalSubtitle(
  { page, title, recognize }: Parameters<typeof reconcileMangaCliTitle>[0],
  heading: TranslationBlock,
  data: Uint8Array,
) {
  const rect = findLargeSubtitle(
    page,
    heading,
    compactTitle(title.subtitle).length,
    data,
  );
  if (!rect) return null;
  const subtitle = createTitleBlock(page, rect, page.blocks.length);
  const read = await recognize({
    ...page,
    blocks: [subtitle],
    blockOrder: [subtitle.id],
  });
  const observed = compactTitle(read.blocks[0]?.sourceText ?? "");
  if (
    !observed ||
    ![...observed].some((glyph) => title.subtitle.includes(glyph))
  )
    return null;
  return replaceTitleBlocks(
    page,
    [heading],
    [
      { ...heading, sourceText: title.label },
      { ...subtitle, sourceText: title.subtitle },
    ],
  );
}

async function detectCroppedTitleRegions(
  mask: NonNullable<InpaintingEngine["automaticMask"]>,
  image: Awaited<ReturnType<typeof loadPageImage>>,
  signal: AbortSignal,
) {
  const { width, height } = image.getSize();
  const w = Math.ceil(width * 0.64);
  const h = Math.ceil(height * 0.64);
  const regions: PixelRect[] = [];
  for (const x of [0, width - w]) {
    for (const y of [0, height - h]) {
      const crop = image.crop({ x, y, width: w, height: h });
      const detected = await mask.detect(crop.toBitmap(), w, h, signal);
      for (const rect of detected.regions ?? [])
        regions.push({ ...rect, x: rect.x + x, y: rect.y + y });
    }
  }
  return regions;
}

async function readTitleCandidate(
  { page, title, recognize }: Parameters<typeof reconcileMangaCliTitle>[0],
  regions: PixelRect[],
  heading?: TranslationBlock,
) {
  if (regions.length === 0 || regions.length > 16) return null;
  const candidates = proposeTitleBlocks(page, regions);
  const read = await recognize({
    ...page,
    blocks: candidates,
    blockOrder: candidates.map((block) => block.id),
  });
  const best = pickReadTitle(read.blocks, title);
  if (!best) return null;
  const bounds = bboxToPixelRect(best.bbox, page);
  const overlaps = page.blocks.filter(
    (block) =>
      overlapFraction(bboxToPixelRect(block.bbox, page), bounds) > 0.25,
  );
  if (heading && !overlaps.includes(heading)) return null;
  if (
    overlaps.some((block) => {
      const text = compactTitle(block.sourceText);
      return (
        block !== heading &&
        text &&
        !compactTitle(title.subtitle).includes(text)
      );
    })
  )
    return null;
  return replaceTitleBlocks(page, overlaps, [
    { ...best, sourceText: title.label + title.subtitle },
  ]);
}

function proposeTitleBlocks(page: MangaPage, regions: PixelRect[]) {
  const candidates = [...regions];
  for (const [i, first] of regions.entries()) {
    for (const second of regions.slice(i + 1)) {
      if (!adjacentTitleRegions(first, second)) continue;
      candidates.push(union([first, second]));
    }
  }
  return [
    ...candidates,
    ...candidates.map((rect) =>
      expandRect(
        rect,
        page.width,
        page.height,
        Math.round(Math.min(rect.w, rect.h) * 0.1),
      ),
    ),
  ]
    .slice(0, 36)
    .map((rect, index) => createTitleBlock(page, rect, index));
}

function pickReadTitle(blocks: TranslationBlock[], title: ChapterTitle) {
  const expected = compactTitle(title.subtitle);
  const candidates = blocks.flatMap((block) => {
    const observed = observedHeading(block.sourceText, title);
    if (!observed || observed.length !== expected.length) return [];
    const common = [...observed].filter((glyph) =>
      expected.includes(glyph),
    ).length;
    return [{ block, score: common }];
  });
  return candidates.sort((a, b) => b.score - a.score)[0]?.block;
}

function createTitleBlock(page: MangaPage, rect: PixelRect, index: number) {
  return {
    ...overlayItemToBlock(
      {
        id: index + 1,
        type: "nonsolid",
        textRole: "ordinary",
        jp: "",
        ko: "",
        bbox: pixelsToBbox(rect, page.width, page.height),
      },
      page,
      index,
      randomUUID(),
    ),
    textDisplayMode: "translation-only" as const,
  };
}

function replaceTitleBlocks(
  page: MangaPage,
  old: TranslationBlock[],
  replacement: TranslationBlock[],
) {
  const first = old[0] ? page.blocks.indexOf(old[0]) : page.blocks.length;
  const blocks = page.blocks.filter((block) => !old.includes(block));
  blocks.splice(first, 0, ...replacement);
  const replacedIds = new Set(old.map((block) => block.id));
  const replacementIds = replacement.map((block) => block.id);
  const previousOrder = resolvePageBlockOrder(page);
  const blockOrder = old[0]
    ? previousOrder.flatMap((id) =>
        id === old[0].id ? replacementIds : replacedIds.has(id) ? [] : [id],
      )
    : [...previousOrder, ...replacementIds];
  return { ...page, blocks, blockOrder };
}

function unique<T>(values: T[]): T | undefined {
  return values.length === 1 ? values[0] : undefined;
}
