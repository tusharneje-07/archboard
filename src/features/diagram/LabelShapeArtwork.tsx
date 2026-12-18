import { memo } from "react";

import type { EdgeData } from "./types";

const DIAMOND_DASH_PATTERN = "6 4";

type LabelShapeArtworkProps = Pick<
  EdgeData,
  | "labelShape"
  | "labelImageUrl"
  | "labelImageFit"
  | "labelImageOpacity"
  | "labelFill"
  | "labelBorder"
  | "labelBorderWidth"
  | "labelBorderStyle"
  | "labelRadius"
>;

export const LabelShapeArtwork = memo(function LabelShapeArtwork({
  labelShape,
  labelImageUrl,
  labelImageFit,
  labelImageOpacity,
  labelFill,
  labelBorder,
  labelBorderWidth,
  labelBorderStyle,
  labelRadius,
}: LabelShapeArtworkProps) {
  if (labelShape === "diamond") {
    return (
      <svg
        className="[pointer-events:none] absolute [inset:0] [z-index:0] [height:100%] [width:100%]"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <polygon
          points="50,2 98,50 50,98 2,50"
          fill={labelFill ?? "#FFFFFF"}
          stroke={labelBorder ?? "#C9D9DD"}
          strokeWidth={labelBorderWidth ?? 1}
          strokeDasharray={labelBorderStyle === "dashed" ? DIAMOND_DASH_PATTERN : undefined}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    );
  }

  if (labelShape === "image" && labelImageUrl) {
    return (
      <img
        className="[pointer-events:none] absolute [inset:0] [z-index:0] [height:100%] [width:100%]"
        src={labelImageUrl}
        alt=""
        aria-hidden="true"
        style={{
          objectFit: labelImageFit ?? "cover",
          borderRadius: labelRadius ?? 0,
          opacity: (labelImageOpacity ?? 100) / 100,
        }}
      />
    );
  }

  return null;
});
