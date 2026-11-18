import type { LibraryPageRecord } from "../../shared/libraryTypes";
import { tMain } from "./localization";
import { isSupportedImagePath } from "./storage";
import {
  MAX_SHARE_IMAGE_BYTES,
  assertZipEntrySize,
  normalizeShareRelativePath,
  type ZipEntryLike,
} from "./zipSafety";

export function validateSharePageAssets(
  page: LibraryPageRecord,
  chapterId: string,
  entries: ReadonlyMap<string, ZipEntryLike>,
): void {
  validateSharePageImage(page, chapterId, entries);
  validateSharePageInpaintedImage(page, chapterId, entries);
  validateSharePageMask(page, chapterId, entries);
}

function validateSharePageMask(
  page: LibraryPageRecord,
  packageChapterId: string,
  entries: ReadonlyMap<string, ZipEntryLike>,
): void {
  if (!page.inpaintMaskPath) return;
  const path = normalizeShareRelativePath(
    page.inpaintMaskPath,
    tMain("share.errors.invalidInpaintingPath"),
  );
  if (
    !page.inpaintedImagePath ||
    !path.startsWith(`chapters/${packageChapterId}/masks/`) ||
    !path.endsWith(".png")
  )
    throw new Error(tMain("share.errors.invalidInpaintingLocation"));
  assertSupportedShareImageEntry({
    entries,
    missingMessage: tMain("share.errors.packageInpaintingMissing", {
      page: page.name,
    }),
    path,
    unsupportedMessage: tMain("share.errors.unsupportedInpaintingImage", {
      page: page.name,
    }),
  });
  page.inpaintMaskPath = path;
}

function validateSharePageImage(
  page: LibraryPageRecord,
  packageChapterId: string,
  entries: ReadonlyMap<string, ZipEntryLike>,
): void {
  const imagePath = normalizeShareRelativePath(
    page.imagePath,
    tMain("share.errors.invalidImagePath"),
  );
  if (!imagePath.startsWith(`chapters/${packageChapterId}/pages/`)) {
    throw new Error(tMain("share.errors.invalidImageLocation"));
  }
  assertSupportedShareImageEntry({
    entries,
    missingMessage: tMain("share.errors.packageImageMissing", {
      page: page.name,
    }),
    path: imagePath,
    unsupportedMessage: tMain("share.errors.unsupportedImage", {
      name: page.name,
    }),
  });
}

function validateSharePageInpaintedImage(
  page: LibraryPageRecord,
  packageChapterId: string,
  entries: ReadonlyMap<string, ZipEntryLike>,
): void {
  if (!page.inpaintedImagePath) {
    return;
  }
  const inpaintedPath = normalizeShareRelativePath(
    page.inpaintedImagePath,
    tMain("share.errors.invalidInpaintingPath"),
  );
  if (!inpaintedPath.startsWith(`chapters/${packageChapterId}/inpainted/`)) {
    throw new Error(tMain("share.errors.invalidInpaintingLocation"));
  }
  assertSupportedShareImageEntry({
    entries,
    missingMessage: tMain("share.errors.packageInpaintingMissing", {
      page: page.name,
    }),
    path: inpaintedPath,
    unsupportedMessage: tMain("share.errors.unsupportedInpaintingImage", {
      page: page.name,
    }),
  });
}

function assertSupportedShareImageEntry({
  entries,
  missingMessage,
  path,
  unsupportedMessage,
}: {
  entries: ReadonlyMap<string, ZipEntryLike>;
  missingMessage: string;
  path: string;
  unsupportedMessage: string;
}): void {
  if (!isSupportedImagePath(path)) {
    throw new Error(unsupportedMessage);
  }
  const entry = entries.get(path);
  if (!entry) {
    throw new Error(missingMessage);
  }
  assertZipEntrySize(entry, MAX_SHARE_IMAGE_BYTES, path);
}
