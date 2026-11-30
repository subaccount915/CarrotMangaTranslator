import { createMangaDomainGateway } from "./mangaGateway";

export const inpaintingGateway = createMangaDomainGateway("Inpainting", [
  "applyInpaintingHistoryTransaction",
  "applyInpaintingRetouch",
  "cancelInpaintingRetouch",
  "disposeInpaintingEngine",
  "releaseInpaintingHistoryTransactions",
  "revertInpainting",
  "sampleInpaintingColor",
  "selectInpaintingTextMask",
  "setPageInpaintingResult",
  "startInpainting",
  "listCodexErasureResults",
  "getCodexErasureResult",
  "applyCodexErasureResult",
] as const);
