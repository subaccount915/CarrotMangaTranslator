import type { JobEvent } from "../../shared/jobTypes";
import { captureCodexErasureResults } from "../inpainting/codexErasureCache";
import { CodexRegistrationError } from "../inpainting/codexRegistrationError";
import type { InpaintingJobContext } from "./inpaintingJobTypes";
import type { InpaintingJobRuntime } from "./inpaintingJobRuntime";
import type { ChapterSnapshot, MangaPage } from "../../shared/libraryTypes";
import type { InpaintingTarget } from "./inpaintingJobPageTypes";
import type { StartInpaintingRequest } from "../../shared/inpaintingTypes";

export function codexErasureFailurePreview(
  request: StartInpaintingRequest,
  error: unknown,
  chapter: ChapterSnapshot | undefined,
) {
  if (
    request.mode !== "page-pattern-drawn" ||
    request.engine !== "codex" ||
    !(error instanceof CodexRegistrationError) ||
    !error.boundaryPreview
  )
    return undefined;
  const pageName = chapter?.pages.find(
    (page) => page.id === request.pageId,
  )?.name;
  const target = (id?: string) =>
    id
      ? { id, chapterId: request.chapterId, pageId: request.pageId }
      : undefined;
  return {
    ...error.boundaryPreview,
    pageName,
    cachedResult: target(error.cachedResultId),
    initialResult: target(error.initialResultId),
  };
}

export function withCodexErasureCapture(
  {
    request,
    target,
    id,
    context,
    emit,
    runtime,
  }: {
    request: StartInpaintingRequest;
    target: InpaintingTarget;
    id: string;
    context: InpaintingJobContext;
    emit: (event: JobEvent) => void;
    runtime: InpaintingJobRuntime;
  },
  { chapterId, page }: { chapterId: string; page: MangaPage },
): InpaintingTarget {
  if (request.mode !== "page-pattern-drawn" || request.engine !== "codex")
    return target;
  return {
    ...target,
    onCodexImage: captureCodexErasureResults(
      context.appPaths,
      chapterId,
      page,
      context.decodeImage,
      (error) => {
        runtime.logError("Codex erasure image cache write failed", {
          error,
          pageId: page.id,
        });
        emit({
          id,
          kind: "inpainting",
          status: "running",
          progressText: "Codex로 지우는 중",
          notification: {
            variant: "warn",
            message: "Codex 반환 이미지의 캐시 저장에 실패했습니다.",
          },
        });
      },
    ),
  };
}
