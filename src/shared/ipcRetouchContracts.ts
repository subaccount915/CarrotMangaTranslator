import {
  codexErasureRect,
  InpaintingMaskRunsSchema,
  InpaintingRetouchRequestSchema,
  SetPageInpaintingResultRequestSchema,
  InpaintingTextMaskRequestSchema,
} from "./ipcJobSchemas";
import type {
  InpaintingMaskRun,
  InpaintingRetouchRequest,
  InpaintingRetouchResult,
  SetPageInpaintingResultRequest,
  SetPageInpaintingResultResult,
  InpaintingTextMaskRequest,
} from "./inpaintingTypes";
import { z } from "zod";
import { ChapterSnapshotSchema } from "./ipcLibrarySchemas";
import { defineIpcContract, stringArg } from "./ipcContractCore";
import type {
  ApplyCodexErasureResultRequest,
  CodexErasureResultPreview,
  CodexErasureResultSummary,
  GetCodexErasureResultRequest,
  ListCodexErasureResultsRequest,
} from "./codexErasureResults";
import { uuid, MAX_ID_LIST_LENGTH } from "./ipcSchemaPrimitives";

const pageTarget = SetPageInpaintingResultRequestSchema.pick({
  chapterId: true,
  pageId: true,
});
const revision = SetPageInpaintingResultRequestSchema.shape.expectedRevision;
const dimensions = {
  width: z.number().int().positive(),
  height: z.number().int().positive(),
};
const preview = z
  .object({
    url: z.string().startsWith("data:image/png;base64,"),
    ...dimensions,
  })
  .strict();
const cachedTarget = pageTarget.extend({ id: uuid });
const cachedSelection = cachedTarget.extend({
  variant: z.enum(["returned", "with-edits", "masked", "masked-returned"]),
});
const applyCodexErasureResultSchema = cachedSelection.extend({
  expectedRevision: revision,
});

export const inpaintingHistoryReferenceSchema = z
  .object({
    transactionId: uuid,
    targets: z
      .array(z.object({ chapterId: stringArg, pageId: stringArg }).strict())
      .max(MAX_ID_LIST_LENGTH)
      .optional(),
  })
  .strict();

const inpaintingRetouchResultSchema = z
  .object({
    chapter: ChapterSnapshotSchema,
    pageId: stringArg,
    historyTransaction: inpaintingHistoryReferenceSchema.optional(),
  })
  .strict();

export const retouchIpcContracts = {
  applyCodexErasureResult: defineIpcContract<
    [ApplyCodexErasureResultRequest],
    InpaintingRetouchResult
  >({
    apiKey: "applyCodexErasureResult",
    channel: "inpainting:apply-codex-result",
    args: z.tuple([applyCodexErasureResultSchema]),
    result: inpaintingRetouchResultSchema,
  }),
  applyInpaintingRetouch: defineIpcContract<
    [InpaintingRetouchRequest],
    InpaintingRetouchResult
  >({
    apiKey: "applyInpaintingRetouch",
    channel: "inpainting:apply-retouch",
    args: z.tuple([InpaintingRetouchRequestSchema]),
    result: inpaintingRetouchResultSchema,
  }),
  setPageInpaintingResult: defineIpcContract<
    [SetPageInpaintingResultRequest],
    SetPageInpaintingResultResult
  >({
    apiKey: "setPageInpaintingResult",
    channel: "inpainting:set-page-result",
    args: z.tuple([SetPageInpaintingResultRequestSchema]),
    result: inpaintingRetouchResultSchema,
  }),

  listCodexErasureResults: defineIpcContract<
    [ListCodexErasureResultsRequest],
    CodexErasureResultSummary[]
  >({
    apiKey: "listCodexErasureResults",
    channel: "inpainting:list-codex-results",
    args: z.tuple([pageTarget.partial({ pageId: true })]),
    result: z.array(
      cachedTarget.extend({
        pageName: z.string(),
        createdAt: z.string().datetime(),
        attempt: z.enum(["initial", "retry"]).optional(),
        initialResultId: uuid.optional(),
        hasPreviousEdits: z.boolean(),
        hasMaskedRepair: z.boolean().optional(),
        hasUnrestoredPreview: z.boolean().optional(),
        rect: codexErasureRect.optional(),
        ...dimensions,
      }),
    ),
  }),
  getCodexErasureResult: defineIpcContract<
    [GetCodexErasureResultRequest],
    CodexErasureResultPreview
  >({
    apiKey: "getCodexErasureResult",
    channel: "inpainting:get-codex-result",
    args: z.tuple([
      cachedSelection.extend({
        previewRedaction: z.literal("unrestored").optional(),
      }),
    ]),
    result: preview.extend({ revision }),
  }),
  cancelInpaintingRetouch: defineIpcContract<[string | null], void>({
    apiKey: "cancelInpaintingRetouch",
    channel: "inpainting:cancel-retouch",
    args: z.tuple([uuid.nullable()]),
    result: z.void(),
  }),
  selectInpaintingTextMask: defineIpcContract<
    [InpaintingTextMaskRequest],
    InpaintingMaskRun[]
  >({
    apiKey: "selectInpaintingTextMask",
    channel: "inpainting:select-text-mask",
    args: z.tuple([InpaintingTextMaskRequestSchema]),
    result: InpaintingMaskRunsSchema,
  }),
};
