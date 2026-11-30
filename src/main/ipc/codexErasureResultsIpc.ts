import { pageContentResource } from "../../shared/appActivityTypes";
import { inpaintingIpcContracts } from "../../shared/ipcContracts";
import { applyCodexErasureResult } from "../inpainting/applyCodexErasureImage";
import {
  listCodexErasureResults,
  getCodexErasureResult,
} from "../inpainting/codexErasureCache";
import { withLibraryContentEdit } from "../library/lock";
import type { InpaintingRevisionStore } from "../inpainting/inpaintingRevisionStore";
import type { IpcContext } from "./context";
import { trustedHandleContract } from "./trustedIpc";

export function registerCodexErasureResultsIpc(
  context: IpcContext,
  revisions: InpaintingRevisionStore,
) {
  trustedHandleContract(
    context,
    inpaintingIpcContracts.listCodexErasureResults,
    (_event, request) => listCodexErasureResults(context.appPaths, request),
  );
  trustedHandleContract(
    context,
    inpaintingIpcContracts.getCodexErasureResult,
    (_event, request) =>
      getCodexErasureResult(context.appPaths, request, context.decodeImage),
  );
  trustedHandleContract(
    context,
    inpaintingIpcContracts.applyCodexErasureResult,
    (_event, request) =>
      withLibraryContentEdit(
        [pageContentResource(request.chapterId, request.pageId)],
        () =>
          applyCodexErasureResult(
            context.appPaths,
            revisions,
            request,
            context.decodeImage,
          ),
      ),
  );
}
