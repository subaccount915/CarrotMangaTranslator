import {
  IconBoxOff,
  IconBrush,
  IconRubberStamp,
  IconBandage,
  IconColorPicker,
  IconEraser,
  IconHandStop,
  IconLassoPolygon,
  IconMessageCircle,
  IconOval,
  IconPointer2,
  IconRectangle,
  IconTextScan2,
  IconSquarePlus,
  type TablerIcon,
} from "@tabler/icons-react";
import {
  IconMaskEraser,
  IconMaskRectangleEraser,
} from "./StageMaskEraserIcons";
import type { RetouchTool, WorkspaceTool } from "../lib/stageTool";
import type { StageToolbarToolEntry } from "./StageToolbarChrome";
import type { StageToolbarGroupId } from "./useStageToolbarFlyout";

export type StageToolbarToolGroup = {
  defaultTool: RetouchTool;
  fallbackIcon: TablerIcon;
  id: StageToolbarGroupId;
  labelKey: string;
  showSwatch?: boolean;
  tools: StageToolbarToolEntry[];
};

const TOOL_ENTRIES: StageToolbarToolEntry[] = [
  toolEntry("select", IconPointer2),
  toolEntry("block", IconSquarePlus),
  toolEntry("hand", IconHandStop),
  toolEntry("bubble", IconMessageCircle),
  toolEntry("mask", IconLassoPolygon),
  toolEntry("mask-rectangle", IconTextScan2),
  toolEntry("mask-eraser", IconMaskEraser),
  toolEntry("mask-eraser-rectangle", IconMaskRectangleEraser),
  toolEntry("brush", IconBrush),
  toolEntry("rectangle", IconRectangle),
  toolEntry("ellipse", IconOval),
  toolEntry("clone", IconRubberStamp),
  toolEntry("heal", IconBandage),
  toolEntry("eraser", IconEraser),
  toolEntry("eraser-rectangle", IconBoxOff),
  // Shortcut-only: listed so the current-tool label can name it, but kept out
  // of the paint group; the color field's picker replaces the toolbar button.
  toolEntry("picker", IconColorPicker),
];

export const STAGE_TOOL_BY_ID = new Map(
  TOOL_ENTRIES.map((entry) => [entry.id, entry] as const),
);
export const STAGE_DIRECT_TOOLS = resolveTools(["select", "block", "hand"]);
export const STAGE_BUBBLE_TOOL = resolveTools([
  "bubble",
])[0] as StageToolbarToolEntry;
export const STAGE_MASK_TOOLS = resolveTools(["mask", "mask-rectangle"]);
export const STAGE_MASK_ERASER_GROUP: StageToolbarToolGroup = {
  defaultTool: "mask-eraser",
  fallbackIcon: IconMaskEraser,
  id: "mask-eraser",
  labelKey: "stageToolbar.groups.maskEraser.label",
  tools: resolveTools(["mask-eraser", "mask-eraser-rectangle"]),
};
export const STAGE_TOOL_GROUPS: StageToolbarToolGroup[] = [
  {
    defaultTool: "brush",
    fallbackIcon: IconBrush,
    id: "paint",
    labelKey: "stageToolbar.groups.paint.label",
    showSwatch: true,
    tools: resolveTools(["brush", "rectangle", "ellipse", "clone", "heal"]),
  },
  {
    defaultTool: "eraser",
    fallbackIcon: IconEraser,
    id: "restore",
    labelKey: "stageToolbar.groups.restore.label",
    tools: resolveTools(["eraser", "eraser-rectangle"]),
  },
];

export function resolveActiveStageToolInGroup(
  tool: WorkspaceTool,
  regionTranslationActive: boolean,
  group: StageToolbarToolGroup,
): WorkspaceTool | null {
  return !regionTranslationActive &&
    group.tools.some((entry) => entry.id === tool)
    ? tool
    : null;
}

export function resolveSelectedStageToolInGroup(
  group: StageToolbarToolGroup,
  activeTool: WorkspaceTool | null,
  lastRetouchTool: RetouchTool,
): RetouchTool {
  if (activeTool && group.tools.some((entry) => entry.id === activeTool)) {
    return activeTool as RetouchTool;
  }
  if (group.tools.some((entry) => entry.id === lastRetouchTool)) {
    return lastRetouchTool;
  }
  return group.defaultTool;
}

function toolEntry(id: WorkspaceTool, Icon: TablerIcon): StageToolbarToolEntry {
  return {
    id,
    labelKey: `stageToolbar.tools.${id}.label`,
    titleKey: `stageToolbar.tools.${id}.title`,
    Icon,
  };
}

function resolveTools(ids: WorkspaceTool[]): StageToolbarToolEntry[] {
  return ids.map((id) => {
    const entry = STAGE_TOOL_BY_ID.get(id);
    if (!entry) throw new Error(`Unknown workspace tool: ${id}`);
    return entry;
  });
}
