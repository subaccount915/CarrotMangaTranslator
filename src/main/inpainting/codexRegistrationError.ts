import type { CodexBoundaryPreview } from "../../shared/inpaintingTypes";

export class CodexRegistrationError extends Error {
  readonly #preview?: CodexBoundaryPreview;
  readonly #cachedResultId?: string;
  #initialResultId?: string;
  constructor(
    message: string,
    preview?: CodexBoundaryPreview,
    cachedResultId?: string,
  ) {
    super(message);
    this.#preview = preview;
    this.#cachedResultId = cachedResultId;
  }

  get boundaryPreview(): CodexBoundaryPreview | undefined {
    return this.#preview;
  }

  get cachedResultId(): string | undefined {
    return this.#cachedResultId;
  }

  get initialResultId(): string | undefined {
    return this.#initialResultId;
  }

  setInitialResult(id: string): void {
    this.#initialResultId = id;
  }
}
