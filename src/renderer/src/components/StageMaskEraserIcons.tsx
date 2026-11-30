import React from "react";
import {
  IconBoxOff,
  IconEraser,
  IconLetterM,
  type IconProps,
  type TablerIcon,
} from "@tabler/icons-react";

function maskEraserIcon(BaseIcon: TablerIcon): TablerIcon {
  return React.forwardRef<SVGSVGElement, IconProps>(function MaskEraserIcon(
    { size = 24, stroke = 2, ...props },
    ref,
  ) {
    return (
      <svg ref={ref} width={size} height={size} viewBox="0 0 24 24" {...props}>
        <BaseIcon x={0} y={0} size={19} stroke={stroke} />
        <IconLetterM x={14} y={14} size={10} stroke={2.8} />
      </svg>
    );
  });
}

export const IconMaskEraser = maskEraserIcon(IconEraser);
export const IconMaskRectangleEraser = maskEraserIcon(IconBoxOff);
