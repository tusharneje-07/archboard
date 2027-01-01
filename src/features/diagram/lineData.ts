import { DEFAULT_LABEL_APPEARANCE } from "./labelShapes";
import type { EdgeData, NodeData } from "./types";

export function lineConnectorData(data: NodeData): EdgeData {
  const result: EdgeData = {
    route: data.lineRoute ?? "straight",
    arrow: data.lineArrow ?? "single",
    sloppiness: data.sloppiness,
    stroke: data.lineStroke ?? "#27576B",
    width: data.lineWidth ?? 1.5,
    dashed: data.lineDashed ?? false,
    dash: data.lineDash ?? 6,
    gap: data.lineGap ?? 5,
    label: data.label,
    ...DEFAULT_LABEL_APPEARANCE,
    labelShape: data.lineLabelShape ?? DEFAULT_LABEL_APPEARANCE.labelShape,
    labelColor: data.lineLabelColor ?? DEFAULT_LABEL_APPEARANCE.labelColor,
    labelFill: data.lineLabelFill ?? DEFAULT_LABEL_APPEARANCE.labelFill,
    labelFillOpacity: data.lineLabelFillOpacity,
    labelBorder: data.lineLabelBorder ?? DEFAULT_LABEL_APPEARANCE.labelBorder,
    labelBorderOpacity: data.lineLabelBorderOpacity,
    labelTextOpacity: data.lineLabelTextOpacity,
    labelBorderWidth: data.lineLabelBorderWidth ?? DEFAULT_LABEL_APPEARANCE.labelBorderWidth,
    labelBorderStyle: data.lineLabelBorderStyle ?? "solid",
    labelRadius: data.lineLabelRadius ?? DEFAULT_LABEL_APPEARANCE.labelRadius,
    labelPadding: data.lineLabelPadding ?? DEFAULT_LABEL_APPEARANCE.labelPadding,
    labelWidth: data.lineLabelWidth,
    labelHeight: data.lineLabelHeight,
    labelFontFamily: data.lineLabelFontFamily ?? data.fontFamily ?? DEFAULT_LABEL_APPEARANCE.labelFontFamily,
    labelFontSize: data.lineLabelFontSize ?? data.fontSize ?? DEFAULT_LABEL_APPEARANCE.labelFontSize,
    labelFontWeight: data.lineLabelFontWeight ?? data.fontWeight ?? DEFAULT_LABEL_APPEARANCE.labelFontWeight,
    labelAlign:
      data.lineLabelAlign === "left"
        ? "start"
        : data.lineLabelAlign === "right"
          ? "end"
          : (data.lineLabelAlign ?? DEFAULT_LABEL_APPEARANCE.labelAlign),
    labelPosition:
      data.lineLabelAlign === "start" || data.lineLabelAlign === "left"
        ? 0.1
        : data.lineLabelAlign === "end" || data.lineLabelAlign === "right"
          ? 0.9
          : 0.5,
    labelImageUrl: data.lineLabelImageUrl,
    labelImageFit: data.lineLabelImageFit ?? DEFAULT_LABEL_APPEARANCE.labelImageFit,
    labelImageOpacity: data.lineLabelImageOpacity,
  };
  if (data.lineLabelDirection !== undefined) {
    result.labelDirection = data.lineLabelDirection;
  }
  if (data.lineLabelHtml !== undefined) {
    result.labelHtml = data.lineLabelHtml;
  }
  return result;
}

export function lineNodePatch(patch: Partial<EdgeData>): Partial<NodeData> {
  const result: Partial<NodeData> = {};
  if (patch.sloppiness !== undefined) {
    result.sloppiness = patch.sloppiness;
  }
  if (patch.route) {
    result.lineRoute = patch.route;
  }
  if (patch.arrow) {
    result.lineArrow = patch.arrow;
  }
  if (patch.stroke) {
    result.lineStroke = patch.stroke;
  }
  if (patch.width !== undefined) {
    result.lineWidth = patch.width;
  }
  if (patch.dashed !== undefined) {
    result.lineDashed = patch.dashed;
  }
  if (patch.dash !== undefined) {
    result.lineDash = patch.dash;
  }
  if (patch.gap !== undefined) {
    result.lineGap = patch.gap;
  }
  if (patch.label !== undefined) {
    result.label = patch.label;
  }
  if (patch.labelShape !== undefined) {
    result.lineLabelShape = patch.labelShape;
  }
  if (patch.labelFillOpacity !== undefined) {
    result.lineLabelFillOpacity = patch.labelFillOpacity;
  }
  if (patch.labelBorderOpacity !== undefined) {
    result.lineLabelBorderOpacity = patch.labelBorderOpacity;
  }
  if (patch.labelTextOpacity !== undefined) {
    result.lineLabelTextOpacity = patch.labelTextOpacity;
  }
  if (patch.labelBorderStyle !== undefined) {
    result.lineLabelBorderStyle = patch.labelBorderStyle;
  }
  if (patch.labelImageUrl !== undefined) {
    result.lineLabelImageUrl = patch.labelImageUrl;
  }
  if (patch.labelImageFit !== undefined) {
    result.lineLabelImageFit = patch.labelImageFit;
  }
  if (patch.labelImageOpacity !== undefined) {
    result.lineLabelImageOpacity = patch.labelImageOpacity;
  }
  if (patch.labelDirection) {
    result.lineLabelDirection = patch.labelDirection;
  }
  if (patch.labelHtml !== undefined) {
    result.lineLabelHtml = patch.labelHtml;
  }
  if (patch.labelColor !== undefined) {
    result.lineLabelColor = patch.labelColor;
  }
  if (patch.labelFill !== undefined) {
    result.lineLabelFill = patch.labelFill;
  }
  if (patch.labelBorder !== undefined) {
    result.lineLabelBorder = patch.labelBorder;
  }
  if (patch.labelBorderWidth !== undefined) {
    result.lineLabelBorderWidth = patch.labelBorderWidth;
  }
  if (patch.labelRadius !== undefined) {
    result.lineLabelRadius = patch.labelRadius;
  }
  if (patch.labelPadding !== undefined) {
    result.lineLabelPadding = patch.labelPadding;
  }
  if (patch.labelWidth !== undefined) {
    result.lineLabelWidth = patch.labelWidth;
  }
  if (patch.labelHeight !== undefined) {
    result.lineLabelHeight = patch.labelHeight;
  }
  if (patch.labelFontFamily !== undefined) {
    result.lineLabelFontFamily = patch.labelFontFamily;
  }
  if (patch.labelFontSize !== undefined) {
    result.lineLabelFontSize = patch.labelFontSize;
  }
  if (patch.labelFontWeight !== undefined) {
    result.lineLabelFontWeight = patch.labelFontWeight;
  }
  if (patch.labelAlign !== undefined) {
    result.lineLabelAlign = patch.labelAlign;
  }
  if (patch.labelPosition !== undefined) {
    result.lineLabelAlign = patch.labelPosition <= 0.25 ? "start" : patch.labelPosition >= 0.75 ? "end" : "center";
  }
  if (
    patch.lineLabelAlign === "start" ||
    patch.lineLabelAlign === "center" ||
    patch.lineLabelAlign === "end" ||
    patch.lineLabelAlign === "left" ||
    patch.lineLabelAlign === "right"
  ) {
    result.lineLabelAlign = patch.lineLabelAlign;
  }
  return result;
}
