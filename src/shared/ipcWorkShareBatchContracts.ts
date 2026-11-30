import { z } from "zod";
import type {
  WorkShareBatchPreview,
  WorkShareImportResult,
} from "./shareTypes";
import {
  workShareImportPreviewSchema,
  workShareImportResultSchema,
} from "./ipcImportLibraryContracts";
import {
  defineIpcContract,
  MAX_PATH_LENGTH,
  nonNegativeInteger,
  stringArg,
} from "./ipcContractCore";

export const workShareBatchIpcContracts = {
  previewWorkShareFolder: defineIpcContract<[], WorkShareBatchPreview | null>({
    apiKey: "previewWorkShareFolder",
    channel: "share:preview-folder",
    args: z.tuple([]),
    result: z
      .object({
        batchId: stringArg,
        items: z
          .array(
            z
              .object({
                itemId: stringArg,
                source: z.string().min(1).max(MAX_PATH_LENGTH),
                preview: z
                  .object({
                    workTitle: workShareImportPreviewSchema.shape.workTitle,
                    chapterCount: nonNegativeInteger,
                    pageCount: nonNegativeInteger,
                  })
                  .strict()
                  .optional(),
                error: z.boolean().optional(),
              })
              .strict(),
          )
          .max(500),
      })
      .strict()
      .nullable(),
  }),
  importWorkShareBatchItem: defineIpcContract<
    [string, string],
    WorkShareImportResult
  >({
    apiKey: "importWorkShareBatchItem",
    channel: "share:import-batch-item",
    args: z.tuple([stringArg, stringArg]),
    result: workShareImportResultSchema,
  }),
} as const;
