import { shapeKinds } from "../diagram/dataSchemas";
import type { NodeData, ShapeKind } from "../diagram/types";

const KEEP_SHAPE_PROPERTIES_KEY = "archboard-keep-shape-properties";
const SHAPE_STYLE_PRESETS_KEY = "archboard-shape-style-presets";

const VALID_SHAPE_KINDS = new Set<string>(shapeKinds);

const STYLE_KEYS = new Set<keyof NodeData>([
  "fill",
  "border",
  "textColor",
  "borderWidth",
  "borderStyle",
  "sloppiness",
  "dashLength",
  "dashGap",
  "fillOpacity",
  "borderOpacity",
  "textOpacity",
  "radius",
  "fontFamily",
  "fontSize",
  "fontWeight",
  "align",
  "vertical",
  "padding",
  "paddingX",
  "paddingY",
  "labelPadding",
  "clipContent",
  "layout",
  "connectionPoints",
  "wrapMode",
  "lineHeight",
  "imagePosition",
  "imageFit",
  "imageSize",
  "imageOpacity",
  "imageRadius",
  "lineArrow",
  "lineStroke",
  "lineWidth",
  "lineDashed",
  "lineDash",
  "lineGap",
  "lineRoute",
  "lineLabelDirection",
  "lineLabelShape",
  "lineLabelColor",
  "lineLabelFill",
  "lineLabelFillOpacity",
  "lineLabelBorder",
  "lineLabelBorderOpacity",
  "lineLabelTextOpacity",
  "lineLabelBorderWidth",
  "lineLabelBorderStyle",
  "lineLabelRadius",
  "lineLabelPadding",
  "lineLabelFontFamily",
  "lineLabelFontSize",
  "lineLabelFontWeight",
  "lineLabelAlign",
  "freehandStyle",
  "freehandHighlighter",
]);

export type ShapeStylePresets = Partial<Record<ShapeKind, Partial<NodeData>>>;

function isPlainObject(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isShapeKind(value: string): value is ShapeKind {
  return VALID_SHAPE_KINDS.has(value);
}

function isStyleKey(key: string): key is keyof NodeData {
  return STYLE_KEYS.has(key);
}

export function pickShapeStylePreset(patch: Partial<NodeData>): Partial<NodeData> {
  const entries = Object.entries(patch).filter(([key, value]) => value !== undefined && isStyleKey(key));
  return Object.fromEntries(entries) as Partial<NodeData>;
}

export function readKeepShapePropertiesPreference(): boolean {
  try {
    return localStorage.getItem(KEEP_SHAPE_PROPERTIES_KEY) !== "false";
  } catch {
    return true;
  }
}

export function writeKeepShapePropertiesPreference(enabled: boolean): void {
  try {
    localStorage.setItem(KEEP_SHAPE_PROPERTIES_KEY, enabled ? "true" : "false");
  } catch {
    // The preference remains active for the current session if storage is unavailable.
  }
}

export function readShapeStylePresets(): ShapeStylePresets {
  try {
    const raw = localStorage.getItem(SHAPE_STYLE_PRESETS_KEY);
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) {
      return {};
    }
    const presets: ShapeStylePresets = {};
    for (const [kind, value] of Object.entries(parsed)) {
      if (isShapeKind(kind) && isPlainObject(value)) {
        const picked = pickShapeStylePreset(value);
        if (Object.keys(picked).length > 0) {
          presets[kind] = picked;
        }
      }
    }
    return presets;
  } catch {
    return {};
  }
}

function writeShapeStylePresets(presets: ShapeStylePresets): void {
  try {
    localStorage.setItem(SHAPE_STYLE_PRESETS_KEY, JSON.stringify(presets));
  } catch {
    // Shape style presets remain active for the current session if storage is unavailable.
  }
}

export function getShapeStylePreset(kind: ShapeKind): Partial<NodeData> | undefined {
  if (!readKeepShapePropertiesPreference()) {
    return undefined;
  }
  return readShapeStylePresets()[kind];
}

export function recordShapeStylePreset(
  kind: ShapeKind,
  patch: Partial<NodeData>,
  clear: ReadonlyArray<keyof NodeData> = [],
): void {
  if (!readKeepShapePropertiesPreference()) {
    return;
  }
  const stylePatch = pickShapeStylePreset(patch);
  const styleClear = clear.filter((key) => STYLE_KEYS.has(key));
  if (Object.keys(stylePatch).length === 0 && styleClear.length === 0) {
    return;
  }
  const presets = readShapeStylePresets();
  const clearSet = new Set<string>(styleClear.map(String));
  const merged = { ...presets[kind], ...stylePatch };
  const next = Object.fromEntries(
    Object.entries(merged).filter(([key, value]) => value !== undefined && !clearSet.has(key)),
  ) as Partial<NodeData>;
  if (Object.keys(next).length > 0) {
    presets[kind] = next;
  } else {
    delete presets[kind];
  }
  writeShapeStylePresets(presets);
}
