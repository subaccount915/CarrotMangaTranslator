import { z } from "zod";
import { INPAINTING_MASK_DETECTORS } from "./inpaintingSettingsTypes";
import {
  FluxBackendSchema,
  InpaintingModelSchema,
  KoharuInpaintingBackendSchema,
} from "./ipcEnumSchemas";
import {
  MIN_BUBBLE_LAYOUT_PADDING_RATIO,
  MAX_BUBBLE_LAYOUT_PADDING_RATIO,
} from "./bubbleLayoutSettings";

export const InpaintingSettingsSchema = z
  .object({
    model: InpaintingModelSchema.optional(),
    fluxBackend: FluxBackendSchema.optional(),
    fluxMode: z.enum(["normal", "light"]).optional(),
    maskDetector: z.enum(INPAINTING_MASK_DETECTORS).optional(),
    koharuBackend: KoharuInpaintingBackendSchema.optional(),
    allowUnsafeLowMemoryFlux: z.boolean().optional(),
    bubbleLayoutAfterInpainting: z.boolean().optional(),
    bubbleLayoutPaddingRatio: z
      .number()
      .min(MIN_BUBBLE_LAYOUT_PADDING_RATIO)
      .max(MAX_BUBBLE_LAYOUT_PADDING_RATIO)
      .optional(),
  })
  .strict();
