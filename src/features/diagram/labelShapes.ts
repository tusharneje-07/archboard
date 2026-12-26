import type { CSSProperties } from "react";

import type { EdgeData } from "./types";

export const DEFAULT_LABEL_APPEARANCE = {
  labelShape: "connector",
  labelColor: "#42606B",
  labelFill: "#FFFFFF",
  labelBorder: "#C9D9DD",
  labelBorderWidth: 1,
  labelRadius: 20,
  labelPadding: 3,
  labelFontFamily: "Google Sans",
  labelFontSize: 10,
  labelFontWeight: 400,
  labelAlign: "center",
  labelImageFit: "cover",
} as const;

export function labelSurfaceStyle(data: Partial<EdgeData>): CSSProperties {
  const shape = data.labelShape ?? "connector";
  const padding = data.labelPadding ?? DEFAULT_LABEL_APPEARANCE.labelPadding;
  const hasImage = shape === "image" && Boolean(data.labelImageUrl);
  const background =
    shape === "diamond" || hasImage ? "transparent" : (data.labelFill ?? DEFAULT_LABEL_APPEARANCE.labelFill);
  const borderColor = shape === "diamond" ? "transparent" : (data.labelBorder ?? DEFAULT_LABEL_APPEARANCE.labelBorder);
  const borderWidth = shape === "diamond" ? 0 : (data.labelBorderWidth ?? DEFAULT_LABEL_APPEARANCE.labelBorderWidth);
  const radius = data.labelRadius ?? (shape === "connector" ? DEFAULT_LABEL_APPEARANCE.labelRadius : 0);
  const width = data.labelWidth && data.labelWidth > 0 ? data.labelWidth : "max-content";
  const height = data.labelHeight && data.labelHeight > 0 ? data.labelHeight : "auto";

  const shapeStyle: CSSProperties =
    shape === "diamond"
      ? {
          display: "inline-grid",
          placeItems: "center",
          aspectRatio: "1.4 / 1",
          minWidth: 76,
          minHeight: 56,
          padding: `${padding + 8}px ${padding + 16}px`,
        }
      : shape === "circle"
        ? {
            display: "inline-grid",
            placeItems: "center",
            aspectRatio: "1 / 1",
            minWidth: 58,
            minHeight: 58,
            borderRadius: "50%",
            padding: `${padding + 8}px`,
          }
        : shape === "image"
          ? {
              display: "inline-grid",
              placeItems: "center",
              aspectRatio: "1.6 / 1",
              minWidth: 112,
              minHeight: 72,
              borderRadius: radius,
              overflow: "hidden",
              padding: `${padding + 5}px`,
            }
          : {
              display: "inline-grid",
              placeItems: "center",
              borderRadius: radius,
              padding: `${padding}px ${Math.max(4, padding + 3)}px`,
            };

  return {
    boxSizing: "border-box",
    width,
    height,
    maxWidth: "none",
    color: data.labelColor ?? DEFAULT_LABEL_APPEARANCE.labelColor,
    background,
    borderColor,
    borderWidth,
    borderStyle: data.labelBorderStyle ?? "solid",
    fontFamily: data.labelFontFamily ?? DEFAULT_LABEL_APPEARANCE.labelFontFamily,
    fontSize: data.labelFontSize ?? DEFAULT_LABEL_APPEARANCE.labelFontSize,
    fontWeight: data.labelFontWeight ?? DEFAULT_LABEL_APPEARANCE.labelFontWeight,
    textAlign:
      data.labelAlign === "start" || data.labelAlign === "left"
        ? "left"
        : data.labelAlign === "end" || data.labelAlign === "right"
          ? "right"
          : "center",
    lineHeight: data.labelLineHeight ?? 1.25,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    ...shapeStyle,
  };
}

export function labelTextStyle(data: Partial<EdgeData>): CSSProperties {
  return {
    position: "relative",
    zIndex: 1,
    display: "inline-block",
    width: data.labelWidth && data.labelWidth > 0 ? "100%" : "max-content",
    maxWidth: "none",
    fontFamily: data.labelFontFamily ?? DEFAULT_LABEL_APPEARANCE.labelFontFamily,
    fontSize: data.labelFontSize ?? DEFAULT_LABEL_APPEARANCE.labelFontSize,
    fontWeight: data.labelFontWeight ?? DEFAULT_LABEL_APPEARANCE.labelFontWeight,
    textAlign: data.labelAlign ?? DEFAULT_LABEL_APPEARANCE.labelAlign,
    lineHeight: data.labelLineHeight ?? 1.25,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  };
}
