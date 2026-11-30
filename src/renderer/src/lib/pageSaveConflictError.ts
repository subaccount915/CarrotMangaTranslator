const STALE_PAGE_SAVE_ERROR_CODE = "STALE_PAGE_SAVE";
export const PAGE_SAVE_CONFLICT_ERROR_CODE = "PAGE_SAVE_CONFLICT";

function errorCode(error: unknown): string | null {
  if (!error || typeof error !== "object" || !("code" in error)) {
    return null;
  }
  return typeof error.code === "string" ? error.code : null;
}

export function isStalePageSaveError(error: unknown): boolean {
  return (
    errorCode(error) === STALE_PAGE_SAVE_ERROR_CODE ||
    (error instanceof Error &&
      (error.message.includes(`[${STALE_PAGE_SAVE_ERROR_CODE}]`) ||
        error.message.includes("페이지가 다른 작업으로 갱신되었습니다")))
  );
}

export function isPageSaveConflictError(error: unknown): boolean {
  return (
    errorCode(error) === PAGE_SAVE_CONFLICT_ERROR_CODE ||
    (error instanceof Error &&
      (isStalePageSaveError(error) ||
        error.message.includes(`[${PAGE_SAVE_CONFLICT_ERROR_CODE}]`) ||
        error.message.includes("페이지 저장 충돌")))
  );
}
