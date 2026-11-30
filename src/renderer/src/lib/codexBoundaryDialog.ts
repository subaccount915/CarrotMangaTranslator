import type { CodexBoundaryPreview } from "../../../shared/inpaintingTypes";

const listeners = new Set<(preview: CodexBoundaryPreview) => void>();

export function openCodexBoundaryDialog(preview: CodexBoundaryPreview): void {
  for (const listener of listeners) listener(preview);
}

export function subscribeCodexBoundaryDialog(
  listener: (preview: CodexBoundaryPreview) => void,
) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
