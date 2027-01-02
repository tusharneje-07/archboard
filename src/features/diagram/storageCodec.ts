import { Schema } from "effect";

import { isRecord } from "../../lib/validation";
import { baseData } from "./editorModel";
import type { ShapeKind } from "./types";

export const COMPACT_SCHEMA_VERSION = 2 as const;

type JsonValue = Schema.Json;
type JsonObject = { [key: string]: JsonValue };

const KNOWN_SHAPE_KINDS: ReadonlyArray<ShapeKind> = [
  "rectangle",
  "rounded",
  "ellipse",
  "diamond",
  "text",
  "image",
  "container",
  "line",
  "freehand",
];

function isShapeKind(value: unknown): value is ShapeKind {
  return typeof value === "string" && KNOWN_SHAPE_KINDS.some((k) => k === value);
}

/** Style/theme properties eligible for deduplication into document `styles`. */
const NODE_STYLE_KEYS: ReadonlySet<string> = new Set([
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
  "wrapMode",
  "lineHeight",
  "labelPadding",
  "clipContent",
  "layout",
  "connectionPoints",
]);

const NODE_ASSET_KEYS: ReadonlySet<string> = new Set([
  "imageUrl",
  "imagePosition",
  "imageFit",
  "imageSize",
  "imageOpacity",
  "imageRadius",
  "imageSource",
  "imageAssetId",
  "imageAssetSource",
  "imageAssetName",
  "imageSvgSource",
  "imageSvgColors",
]);

const EDGE_STYLE_KEYS: ReadonlySet<string> = new Set([
  "route",
  "arrow",
  "sloppiness",
  "stroke",
  "width",
  "dashed",
  "dash",
  "gap",
  "labelDirection",
  "labelHtml",
  "labelColor",
  "labelFill",
  "labelFillOpacity",
  "labelBorder",
  "labelBorderOpacity",
  "labelTextOpacity",
  "labelBorderWidth",
  "labelBorderStyle",
  "labelRadius",
  "labelPadding",
  "labelWidth",
  "labelHeight",
  "labelFontFamily",
  "labelFontSize",
  "labelFontWeight",
  "labelAlign",
  "labelLineHeight",
  "labelShape",
  "labelImageUrl",
  "labelImageFit",
  "labelImageOpacity",
]);

const COLOR_KEYS: ReadonlySet<string> = new Set([
  "fill",
  "border",
  "textColor",
  "lineStroke",
  "lineLabelColor",
  "lineLabelFill",
  "lineLabelBorder",
  "stroke",
  "labelColor",
  "labelFill",
  "labelBorder",
]);

const RUNTIME_NODE_KEYS: ReadonlyArray<string> = ["selected", "resizing", "dragging", "measured"];
const RUNTIME_EDGE_KEYS: ReadonlyArray<string> = ["selected"];

const COLOR_TOKEN_PREFIX = "$";

export const VERSIONED_EDGE_DEFAULTS = {
  route: "straight",
  arrow: "single",
  stroke: "#27576B",
  width: 1.5,
  dashed: false,
  dash: 6,
  gap: 5,
  labelPosition: 0.5,
} satisfies JsonObject;

const VERSIONED_NODE_META_DEFAULTS = {
  type: "shape",
  zIndex: 2,
  draggable: true,
} as const;

const VERSIONED_EDGE_META_DEFAULTS = {
  type: "smart",
} as const;

function isJsonObject(value: unknown): value is JsonObject {
  return isRecord(value);
}

function toJsonValue(value: unknown): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (Array.isArray(value)) {
    return value.map(toJsonValue);
  }
  if (isRecord(value)) {
    const copy: JsonObject = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        copy[k] = toJsonValue(v);
      }
    }
    return copy;
  }
  return null;
}

function cloneJsonObject(value: JsonObject): JsonObject {
  const entries: Array<[string, JsonValue]> = [];
  for (const [k, v] of Object.entries(value)) {
    entries.push([k, toJsonValue(v)]);
  }
  return Object.fromEntries(entries);
}

function defaultDataForKind(kind: unknown): JsonObject {
  if (!isShapeKind(kind)) {
    return {};
  }
  const base = baseData(kind);
  const entries: Array<[string, JsonValue]> = [];
  for (const [k, v] of Object.entries(base)) {
    if (k === "kind" || k === "label" || v === undefined) {
      continue;
    }
    entries.push([k, toJsonValue(v)]);
  }
  return Object.fromEntries(entries);
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  }
  if (!isRecord(a) || !isRecord(b)) {
    return false;
  }
  const ak = Object.keys(a).sort();
  const bk = Object.keys(b).sort();
  return ak.length === bk.length && ak.every((k, i) => k === bk[i] && deepEqual(a[k], b[k]));
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(",")}]`;
  }
  if (!isRecord(value)) {
    return JSON.stringify(value);
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(value[k])}`).join(",")}}`;
}

function isPointObject(value: unknown): value is { x: number; y: number } {
  return (
    isRecord(value) &&
    typeof value.x === "number" &&
    typeof value.y === "number" &&
    Number.isFinite(value.x) &&
    Number.isFinite(value.y) &&
    Object.keys(value).length === 2
  );
}

function isHexOrColorString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 4 &&
    (value.startsWith("#") || value.startsWith("rgb") || value.startsWith("hsl") || value === "transparent")
  );
}

function isEmptyObject(obj: JsonObject | Record<string, JsonObject> | Record<string, string>): boolean {
  return Object.keys(obj).length === 0;
}

const hasOwn = Object.hasOwn;

export type CompactNode = {
  id: string;
  kind?: string;
  type?: string;
  pos: [number, number];
  size?: [number, number];
  zIndex?: number;
  draggable?: boolean;
  parentId?: string;
  extent?: string;
  s?: string;
  a?: string;
  d?: JsonObject;
  omit?: Array<string>;
  ext?: JsonObject;
};

export type CompactEdge = {
  id: string;
  source: string;
  target: string;
  type?: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  s?: string;
  d?: JsonObject;
  mStart?: JsonValue;
  mEnd?: JsonValue;
  omit?: Array<string>;
  ext?: JsonObject;
};

export type CompactDiagram = {
  schemaVersion: typeof COMPACT_SCHEMA_VERSION;
  colors?: Record<string, string>;
  styles?: Record<string, JsonObject>;
  edgeStyles?: Record<string, JsonObject>;
  assets?: Record<string, JsonObject>;
  nodes: Array<CompactNode>;
  edges: Array<CompactEdge>;
  referenceImage?: JsonValue;
  runtime?: {
    nodes?: Record<string, JsonObject>;
    edges?: Record<string, JsonObject>;
  };
  ext?: JsonObject;
};

export type DecodedDiagram = {
  nodes: Array<JsonObject>;
  edges: Array<JsonObject>;
  referenceImage?: JsonValue;
  extra?: JsonObject;
};

export type CompactEncodeMode = "compact" | "plain" | "minified";

export class UnsupportedSchemaVersionError extends Error {
  readonly version: unknown;
  constructor(version: unknown) {
    super(
      `Unsupported Archboard diagram schemaVersion: ${String(version)}. Supported version is ${COMPACT_SCHEMA_VERSION}.`,
    );
    this.name = "UnsupportedSchemaVersionError";
    this.version = version;
  }
}

export class InvalidCompactReferenceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidCompactReferenceError";
  }
}

export function isCompactDiagram(value: unknown): value is CompactDiagram {
  return isRecord(value) && hasOwn(value, "schemaVersion");
}

type EncodedDimensions = {
  size?: [number, number];
  extDims?: JsonObject;
};

function encodeNodeDimensions(node: JsonObject, data: JsonObject, style: JsonObject): EncodedDimensions {
  const nW = hasOwn(node, "width") ? node.width : undefined;
  const nH = hasOwn(node, "height") ? node.height : undefined;
  const sW = hasOwn(style, "width") ? style.width : undefined;
  const sH = hasOwn(style, "height") ? style.height : undefined;
  const dW = hasOwn(data, "width") ? data.width : undefined;
  const dH = hasOwn(data, "height") ? data.height : undefined;

  const hasNW = hasOwn(node, "width");
  const hasNH = hasOwn(node, "height");
  const hasSW = hasOwn(style, "width");
  const hasSH = hasOwn(style, "height");
  const hasDW = hasOwn(data, "width");
  const hasDH = hasOwn(data, "height");

  const canonicalW =
    typeof dW === "number" && Number.isFinite(dW) && hasDW && hasSW && sW === dW && (!hasNW || nW === dW);
  const canonicalH =
    typeof dH === "number" && Number.isFinite(dH) && hasDH && hasSH && sH === dH && (!hasNH || nH === dH);

  if (canonicalW && canonicalH && hasNW && hasNH && typeof dW === "number" && typeof dH === "number") {
    return { size: [dW, dH] };
  }

  const extDims: JsonObject = {};
  if (typeof dW === "number" && typeof dH === "number" && hasDW && hasDH && hasSW && hasSH && sW === dW && sH === dH) {
    const missing: Array<string> = [];
    if (!hasNW) {
      missing.push("nodeWidth");
    }
    if (!hasNH) {
      missing.push("nodeHeight");
    }
    if (missing.length > 0) {
      extDims.missingDims = missing;
    }
    if (hasNW && nW !== dW) {
      extDims.nodeWidth = toJsonValue(nW);
    }
    if (hasNH && nH !== dH) {
      extDims.nodeHeight = toJsonValue(nH);
    }
    const result: EncodedDimensions = { size: [dW, dH] };
    if (!isEmptyObject(extDims)) {
      result.extDims = extDims;
    }
    return result;
  }

  if (hasNW) {
    extDims.nodeWidth = toJsonValue(nW);
  }
  if (hasNH) {
    extDims.nodeHeight = toJsonValue(nH);
  }
  if (hasSW) {
    extDims.styleWidth = toJsonValue(sW);
  }
  if (hasSH) {
    extDims.styleHeight = toJsonValue(sH);
  }
  if (hasDW) {
    extDims.dataWidth = toJsonValue(dW);
  }
  if (hasDH) {
    extDims.dataHeight = toJsonValue(dH);
  }
  const result: EncodedDimensions = {};
  if (!isEmptyObject(extDims)) {
    result.extDims = extDims;
  }
  return result;
}

function restoreNodeDimensions(
  compactExt: JsonObject | undefined,
  compactSize: [number, number] | undefined,
  node: JsonObject,
  data: JsonObject,
  style: JsonObject,
) {
  const extDims = compactExt && isJsonObject(compactExt.dims) ? compactExt.dims : undefined;
  const missing = Array.isArray(extDims?.missingDims) ? new Set(extDims.missingDims) : undefined;
  if (compactSize) {
    const [w, h] = compactSize;
    if (!missing?.has("nodeWidth")) {
      node.width = w;
    }
    if (!missing?.has("nodeHeight")) {
      node.height = h;
    }
    style.width = w;
    style.height = h;
    data.width = w;
    data.height = h;
  }
  if (extDims) {
    if (hasOwn(extDims, "nodeWidth")) {
      node.width = toJsonValue(extDims.nodeWidth);
    }
    if (hasOwn(extDims, "nodeHeight")) {
      node.height = toJsonValue(extDims.nodeHeight);
    }
    if (hasOwn(extDims, "styleWidth")) {
      style.width = toJsonValue(extDims.styleWidth);
    }
    if (hasOwn(extDims, "styleHeight")) {
      style.height = toJsonValue(extDims.styleHeight);
    }
    if (hasOwn(extDims, "dataWidth")) {
      data.width = toJsonValue(extDims.dataWidth);
    }
    if (hasOwn(extDims, "dataHeight")) {
      data.height = toJsonValue(extDims.dataHeight);
    }
  }
}

type StrippedDefaults = {
  overrides: JsonObject;
  omitted: Array<string>;
};

function stripDefaultsFromRecord(source: JsonObject, defaults: JsonObject): StrippedDefaults {
  const overrides: JsonObject = {};
  const omitted: Array<string> = [];
  for (const [k, v] of Object.entries(source)) {
    if (hasOwn(defaults, k) && deepEqual(defaults[k], v)) {
      continue;
    }
    overrides[k] = v;
  }
  for (const k of Object.keys(defaults)) {
    if (!hasOwn(source, k)) {
      omitted.push(k);
    }
  }
  return { overrides, omitted };
}

type RegisteredMap = {
  registry: Record<string, JsonObject>;
  refs: Array<string | undefined>;
};

function registerIfRepeated(items: ReadonlyArray<JsonObject | null>, prefix: string, minRepeats = 2): RegisteredMap {
  const counts = new Map<string, { value: JsonObject; count: number }>();
  const keys = items.map((item) => {
    if (item === null) {
      return null;
    }
    const key = stableJson(item);
    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(key, { value: item, count: 1 });
    }
    return key;
  });

  const registry: Record<string, JsonObject> = {};
  const keyToId = new Map<string, string>();
  let nextId = 0;
  for (const [key, entry] of counts.entries()) {
    if (entry.count >= minRepeats) {
      const id = `${prefix}${nextId++}`;
      registry[id] = entry.value;
      keyToId.set(key, id);
    }
  }

  const refs = keys.map((k) => (k === null ? undefined : keyToId.get(k)));
  return { registry, refs };
}

type ColorTable = {
  colors: Record<string, string>;
  valueToToken: Map<string, string>;
};

function collectColors(targets: ReadonlyArray<JsonObject>): ColorTable {
  const counts = new Map<string, number>();
  for (const target of targets) {
    for (const [k, v] of Object.entries(target)) {
      if (COLOR_KEYS.has(k) && isHexOrColorString(v)) {
        counts.set(v, (counts.get(v) ?? 0) + 1);
      }
    }
  }
  const colors: Record<string, string> = {};
  const valueToToken = new Map<string, string>();
  let next = 0;
  for (const [color, count] of counts.entries()) {
    const token = `${COLOR_TOKEN_PREFIX}${next}`;
    const rawCost = count * (color.length + 2);
    const dictCost = token.length - 1 + 4 + color.length + 2 + count * (token.length + 2);
    if (count >= 2 && dictCost < rawCost) {
      colors[String(next)] = color;
      valueToToken.set(color, token);
      next += 1;
    }
  }
  return { colors, valueToToken };
}

function applyColorTokens(target: JsonObject, valueToToken: Map<string, string>) {
  for (const [k, v] of Object.entries(target)) {
    if (COLOR_KEYS.has(k) && typeof v === "string") {
      const token = valueToToken.get(v);
      if (token) {
        target[k] = token;
      }
    }
  }
}

function resolveColorTokens(target: JsonObject, colors: Record<string, string> | undefined) {
  if (!colors) {
    return;
  }
  for (const [k, v] of Object.entries(target)) {
    if (COLOR_KEYS.has(k) && typeof v === "string" && v.startsWith(COLOR_TOKEN_PREFIX)) {
      const key = v.slice(1);
      if (hasOwn(colors, key)) {
        target[k] = colors[key] ?? v;
      }
    }
  }
}

const inputDiagramSchema = Schema.Struct({
  nodes: Schema.mutable(Schema.Array(Schema.Unknown)),
  edges: Schema.mutable(Schema.Array(Schema.Unknown)),
});

const KNOWN_NODE_KEYS = new Set([
  "id",
  "type",
  "position",
  "data",
  "style",
  "width",
  "height",
  "zIndex",
  "draggable",
  "parentId",
  "extent",
  ...RUNTIME_NODE_KEYS,
]);

const KNOWN_EDGE_KEYS = new Set([
  "id",
  "source",
  "target",
  "type",
  "sourceHandle",
  "targetHandle",
  "markerStart",
  "markerEnd",
  "data",
  ...RUNTIME_EDGE_KEYS,
]);

/**
 * Encode a React Flow diagram into the lossless versioned compact storage format (v2).
 */
export function encodeDiagram(input: {
  nodes: ReadonlyArray<unknown>;
  edges: ReadonlyArray<unknown>;
  referenceImage?: unknown;
}): CompactDiagram {
  const runtimeNodes: Record<string, JsonObject> = {};
  const runtimeEdges: Record<string, JsonObject> = {};
  const nodeStyleCandidates: Array<JsonObject | null> = [];
  const nodeAssetCandidates: Array<JsonObject | null> = [];
  const rawCompactNodes: Array<CompactNode> = [];
  const nodeOwnOverrides: Array<JsonObject> = [];

  for (const rawItem of input.nodes) {
    if (!isJsonObject(rawItem) || typeof rawItem.id !== "string") {
      throw new Error("Cannot encode invalid node without string id.");
    }
    const id = rawItem.id;
    const rawData: JsonObject = isJsonObject(rawItem.data) ? rawItem.data : {};
    const rawStyle: JsonObject = isJsonObject(rawItem.style) ? rawItem.style : {};
    const rawPos: JsonObject = isJsonObject(rawItem.position) ? rawItem.position : { x: 0, y: 0 };

    const kind = rawData.kind;
    const defaults = defaultDataForKind(kind);

    const rt: JsonObject = {};
    for (const key of RUNTIME_NODE_KEYS) {
      if (hasOwn(rawItem, key)) {
        rt[key] = toJsonValue(rawItem[key]);
      }
    }
    if (!isEmptyObject(rt)) {
      runtimeNodes[id] = rt;
    }

    const pos: [number, number] = [
      typeof rawPos.x === "number" ? rawPos.x : 0,
      typeof rawPos.y === "number" ? rawPos.y : 0,
    ];
    const ext: JsonObject = {};
    const posExt: JsonObject = {};
    for (const [k, v] of Object.entries(rawPos)) {
      if (k !== "x" && k !== "y") {
        posExt[k] = toJsonValue(v);
      }
    }
    if (!isEmptyObject(posExt)) {
      ext.pos = posExt;
    }

    const { size, extDims } = encodeNodeDimensions(rawItem, rawData, rawStyle);
    if (extDims) {
      ext.dims = extDims;
    }

    const extraStyle: JsonObject = {};
    for (const [k, v] of Object.entries(rawStyle)) {
      if (k !== "width" && k !== "height") {
        extraStyle[k] = toJsonValue(v);
      }
    }
    if (!isEmptyObject(extraStyle)) {
      ext.style = extraStyle;
    }

    const extraNode: JsonObject = {};
    for (const [k, v] of Object.entries(rawItem)) {
      if (!KNOWN_NODE_KEYS.has(k)) {
        extraNode[k] = toJsonValue(v);
      }
    }
    if (!isEmptyObject(extraNode)) {
      ext.node = extraNode;
    }

    const dataWithoutMeta: JsonObject = {};
    for (const [k, v] of Object.entries(rawData)) {
      if (k === "kind" || k === "width" || k === "height" || v === undefined) {
        continue;
      }
      dataWithoutMeta[k] = toJsonValue(v);
    }

    const { overrides, omitted } = stripDefaultsFromRecord(dataWithoutMeta, defaults);
    if (!hasOwn(rawData, "label")) {
      omitted.push("label");
    }

    const missingNodeMeta: Array<string> = [];
    if (!hasOwn(rawItem, "type")) {
      missingNodeMeta.push("type");
    }
    if (!hasOwn(rawItem, "zIndex")) {
      missingNodeMeta.push("zIndex");
    }
    if (!hasOwn(rawItem, "draggable")) {
      missingNodeMeta.push("draggable");
    }
    if (missingNodeMeta.length > 0) {
      ext.missingMeta = missingNodeMeta;
    }
    if (!hasOwn(rawItem, "data")) {
      ext.missingData = true;
    }
    if (!hasOwn(rawItem, "style")) {
      ext.missingStyle = true;
    }

    const styleOverrides: JsonObject = {};
    const assetOverrides: JsonObject = {};
    const restOverrides: JsonObject = {};
    for (const [k, v] of Object.entries(overrides)) {
      if (NODE_STYLE_KEYS.has(k)) {
        styleOverrides[k] = v;
      } else if (NODE_ASSET_KEYS.has(k)) {
        assetOverrides[k] = v;
      } else {
        restOverrides[k] = v;
      }
    }

    nodeStyleCandidates.push(isEmptyObject(styleOverrides) ? null : styleOverrides);
    nodeAssetCandidates.push(isEmptyObject(assetOverrides) ? null : assetOverrides);
    nodeOwnOverrides.push(restOverrides);

    const compactNode: CompactNode = { id, pos };
    if (typeof kind === "string") {
      compactNode.kind = kind;
    }
    if (hasOwn(rawItem, "type") && rawItem.type !== VERSIONED_NODE_META_DEFAULTS.type) {
      if (typeof rawItem.type === "string") {
        compactNode.type = rawItem.type;
      } else {
        ext.rawType = toJsonValue(rawItem.type);
      }
    }
    if (size) {
      compactNode.size = size;
    }
    if (hasOwn(rawItem, "zIndex") && rawItem.zIndex !== VERSIONED_NODE_META_DEFAULTS.zIndex) {
      if (typeof rawItem.zIndex === "number") {
        compactNode.zIndex = rawItem.zIndex;
      } else {
        ext.rawZIndex = toJsonValue(rawItem.zIndex);
      }
    }
    if (hasOwn(rawItem, "draggable") && rawItem.draggable !== VERSIONED_NODE_META_DEFAULTS.draggable) {
      if (typeof rawItem.draggable === "boolean") {
        compactNode.draggable = rawItem.draggable;
      } else {
        ext.rawDraggable = toJsonValue(rawItem.draggable);
      }
    }
    if (typeof rawItem.parentId === "string") {
      compactNode.parentId = rawItem.parentId;
      if (hasOwn(rawItem, "extent") && rawItem.extent !== "parent") {
        if (typeof rawItem.extent === "string") {
          compactNode.extent = rawItem.extent;
        } else {
          ext.rawExtent = toJsonValue(rawItem.extent);
        }
      } else if (!hasOwn(rawItem, "extent")) {
        ext.missingExtent = true;
      }
    } else if (hasOwn(rawItem, "extent")) {
      if (typeof rawItem.extent === "string") {
        compactNode.extent = rawItem.extent;
      } else {
        ext.rawExtent = toJsonValue(rawItem.extent);
      }
    }

    if (omitted.length > 0) {
      compactNode.omit = omitted;
    }
    if (!isEmptyObject(ext)) {
      compactNode.ext = ext;
    }
    rawCompactNodes.push(compactNode);
  }

  const { registry: styles, refs: styleRefs } = registerIfRepeated(nodeStyleCandidates, "s", 2);
  const { registry: assets, refs: assetRefs } = registerIfRepeated(nodeAssetCandidates, "a", 2);

  for (let i = 0; i < rawCompactNodes.length; i++) {
    const node = rawCompactNodes[i];
    if (!node) {
      continue;
    }
    const sRef = styleRefs[i];
    const aRef = assetRefs[i];
    const d = Object.fromEntries(Object.entries(nodeOwnOverrides[i] ?? {}));

    if (sRef) {
      node.s = sRef;
    } else {
      const styleCandidate = nodeStyleCandidates[i];
      if (styleCandidate) {
        Object.assign(d, styleCandidate);
      }
    }

    if (aRef) {
      node.a = aRef;
    } else {
      const assetCandidate = nodeAssetCandidates[i];
      if (assetCandidate) {
        Object.assign(d, assetCandidate);
      }
    }

    if (!isEmptyObject(d)) {
      node.d = d;
    }
  }

  const edgeStyleCandidates: Array<JsonObject | null> = [];
  const rawCompactEdges: Array<CompactEdge> = [];
  const edgeOwnOverrides: Array<JsonObject> = [];

  for (const rawItem of input.edges) {
    if (
      !isJsonObject(rawItem) ||
      typeof rawItem.id !== "string" ||
      typeof rawItem.source !== "string" ||
      typeof rawItem.target !== "string"
    ) {
      throw new Error("Cannot encode invalid edge without id, source, and target.");
    }
    const id = rawItem.id;
    const rawData: JsonObject = isJsonObject(rawItem.data) ? rawItem.data : {};

    const rt: JsonObject = {};
    for (const key of RUNTIME_EDGE_KEYS) {
      if (hasOwn(rawItem, key)) {
        rt[key] = toJsonValue(rawItem[key]);
      }
    }
    if (!isEmptyObject(rt)) {
      runtimeEdges[id] = rt;
    }

    const ext: JsonObject = {};
    const extraEdge: JsonObject = {};
    for (const [k, v] of Object.entries(rawItem)) {
      if (!KNOWN_EDGE_KEYS.has(k)) {
        extraEdge[k] = toJsonValue(v);
      }
    }
    if (!isEmptyObject(extraEdge)) {
      ext.edge = extraEdge;
    }

    if (!hasOwn(rawItem, "type")) {
      ext.missingType = true;
    }
    if (!hasOwn(rawItem, "data")) {
      ext.missingData = true;
    }

    const dataCopy = cloneJsonObject(rawData);
    const { overrides, omitted } = stripDefaultsFromRecord(dataCopy, VERSIONED_EDGE_DEFAULTS);

    if (hasOwn(dataCopy, "labelOffset")) {
      const lo = dataCopy.labelOffset;
      if (isPointObject(lo)) {
        if (lo.x === 0 && lo.y === 0) {
          delete overrides.labelOffset;
        } else {
          overrides.labelOffset = [lo.x, lo.y];
        }
      }
    } else {
      omitted.push("labelOffset");
    }

    if (hasOwn(dataCopy, "waypoints")) {
      if (Array.isArray(dataCopy.waypoints) && dataCopy.waypoints.length === 0) {
        delete overrides.waypoints;
      }
    } else {
      omitted.push("waypoints");
    }

    const styleOverrides: JsonObject = {};
    const restOverrides: JsonObject = {};
    for (const [k, v] of Object.entries(overrides)) {
      if (EDGE_STYLE_KEYS.has(k)) {
        styleOverrides[k] = v;
      } else {
        restOverrides[k] = v;
      }
    }

    edgeStyleCandidates.push(isEmptyObject(styleOverrides) ? null : styleOverrides);
    edgeOwnOverrides.push(restOverrides);

    const compactEdge: CompactEdge = {
      id,
      source: rawItem.source,
      target: rawItem.target,
    };
    if (hasOwn(rawItem, "type") && rawItem.type !== VERSIONED_EDGE_META_DEFAULTS.type) {
      if (typeof rawItem.type === "string") {
        compactEdge.type = rawItem.type;
      } else {
        ext.rawType = toJsonValue(rawItem.type);
      }
    }
    if (hasOwn(rawItem, "sourceHandle")) {
      if (rawItem.sourceHandle === null || typeof rawItem.sourceHandle === "string") {
        compactEdge.sourceHandle = rawItem.sourceHandle;
      } else {
        ext.sourceHandle = toJsonValue(rawItem.sourceHandle);
      }
    }
    if (hasOwn(rawItem, "targetHandle")) {
      if (rawItem.targetHandle === null || typeof rawItem.targetHandle === "string") {
        compactEdge.targetHandle = rawItem.targetHandle;
      } else {
        ext.targetHandle = toJsonValue(rawItem.targetHandle);
      }
    }

    const stroke = typeof rawData.stroke === "string" ? rawData.stroke : undefined;
    const isMatchingMarker = (m: unknown) =>
      isRecord(m) &&
      Object.keys(m).length === 2 &&
      m.type === "arrowclosed" &&
      stroke !== undefined &&
      m.color === stroke;

    if (hasOwn(rawItem, "markerStart")) {
      if (isMatchingMarker(rawItem.markerStart)) {
        ext.mStartDerived = true;
      } else {
        compactEdge.mStart = toJsonValue(rawItem.markerStart);
      }
    }
    if (hasOwn(rawItem, "markerEnd")) {
      if (isMatchingMarker(rawItem.markerEnd)) {
        ext.mEndDerived = true;
      } else {
        compactEdge.mEnd = toJsonValue(rawItem.markerEnd);
      }
    }

    if (omitted.length > 0) {
      compactEdge.omit = omitted;
    }
    if (!isEmptyObject(ext)) {
      compactEdge.ext = ext;
    }
    rawCompactEdges.push(compactEdge);
  }

  const { registry: edgeStyles, refs: edgeStyleRefs } = registerIfRepeated(edgeStyleCandidates, "es", 2);
  for (let i = 0; i < rawCompactEdges.length; i++) {
    const edge = rawCompactEdges[i];
    if (!edge) {
      continue;
    }
    const esRef = edgeStyleRefs[i];
    const d = Object.fromEntries(Object.entries(edgeOwnOverrides[i] ?? {}));
    if (esRef) {
      edge.s = esRef;
    } else {
      const candidate = edgeStyleCandidates[i];
      if (candidate) {
        Object.assign(d, candidate);
      }
    }
    if (!isEmptyObject(d)) {
      edge.d = d;
    }
  }

  const colorTargets: Array<JsonObject> = [
    ...Object.values(styles),
    ...Object.values(edgeStyles),
    ...rawCompactNodes.flatMap((n) => (n.d ? [n.d] : [])),
    ...rawCompactEdges.flatMap((e) => (e.d ? [e.d] : [])),
  ];
  const { colors, valueToToken } = collectColors(colorTargets);
  if (!isEmptyObject(colors)) {
    for (const target of colorTargets) {
      applyColorTokens(target, valueToToken);
    }
  }

  const result: CompactDiagram = {
    schemaVersion: COMPACT_SCHEMA_VERSION,
    nodes: rawCompactNodes,
    edges: rawCompactEdges,
  };
  if (!isEmptyObject(colors)) {
    result.colors = colors;
  }
  if (!isEmptyObject(styles)) {
    result.styles = styles;
  }
  if (!isEmptyObject(edgeStyles)) {
    result.edgeStyles = edgeStyles;
  }
  if (!isEmptyObject(assets)) {
    result.assets = assets;
  }
  if (hasOwn(input, "referenceImage") && input.referenceImage !== undefined) {
    result.referenceImage = toJsonValue(input.referenceImage);
  }
  if (!isEmptyObject(runtimeNodes) || !isEmptyObject(runtimeEdges)) {
    const runtime: CompactDiagram["runtime"] = {};
    if (!isEmptyObject(runtimeNodes)) {
      runtime.nodes = runtimeNodes;
    }
    if (!isEmptyObject(runtimeEdges)) {
      runtime.edges = runtimeEdges;
    }
    result.runtime = runtime;
  }
  return result;
}

function readOptionalNumberTuple(value: unknown): [number, number] | undefined {
  if (Array.isArray(value) && value.length === 2 && typeof value[0] === "number" && typeof value[1] === "number") {
    return [value[0], value[1]];
  }
  return undefined;
}

function readStringArray(value: unknown): Array<string> {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}

function readJsonObjectMap(value: unknown): Record<string, JsonObject> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const out: Record<string, JsonObject> = {};
  for (const [k, v] of Object.entries(value)) {
    if (isJsonObject(v)) {
      out[k] = v;
    }
  }
  return out;
}

function readStringMap(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === "string") {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Decode either a compact v2 diagram or a legacy unversioned `{ nodes, edges }` diagram
 * back to the React Flow structure, preserving exact defaults, overrides, absent keys,
 * runtime metadata, and unknown fields.
 */
export function decodeDiagram(input: unknown): DecodedDiagram {
  if (!isRecord(input)) {
    throw new Error("Diagram JSON must be an object.");
  }

  if (!hasOwn(input, "schemaVersion")) {
    const legacy = Schema.decodeUnknownSync(inputDiagramSchema)(input);
    const out: DecodedDiagram = {
      nodes: legacy.nodes.map((n) => (isJsonObject(n) ? cloneJsonObject(n) : {})),
      edges: legacy.edges.map((e) => (isJsonObject(e) ? cloneJsonObject(e) : {})),
    };
    if (hasOwn(input, "referenceImage") && input.referenceImage !== undefined) {
      out.referenceImage = toJsonValue(input.referenceImage);
    }
    return out;
  }

  if (input.schemaVersion !== COMPACT_SCHEMA_VERSION) {
    throw new UnsupportedSchemaVersionError(input.schemaVersion);
  }

  if (!Array.isArray(input.nodes) || !Array.isArray(input.edges)) {
    throw new Error("Compact diagram must contain nodes and edges arrays.");
  }

  const colors = readStringMap(input.colors);
  const styles = readJsonObjectMap(input.styles);
  const edgeStyles = readJsonObjectMap(input.edgeStyles);
  const assets = readJsonObjectMap(input.assets);
  const runtime = isRecord(input.runtime) ? input.runtime : undefined;
  const runtimeNodes = runtime ? readJsonObjectMap(runtime.nodes) : undefined;
  const runtimeEdges = runtime ? readJsonObjectMap(runtime.edges) : undefined;

  const nodes: Array<JsonObject> = input.nodes.map((raw) => {
    if (!isJsonObject(raw) || typeof raw.id !== "string") {
      throw new Error("Invalid compact node entry.");
    }
    const pos = readOptionalNumberTuple(raw.pos);
    if (!pos) {
      throw new Error(`Compact node "${raw.id}" has invalid pos tuple.`);
    }
    const id = raw.id;
    const ext = isJsonObject(raw.ext) ? raw.ext : undefined;
    const omitSet = new Set(readStringArray(raw.omit));
    const missingMeta = new Set(ext ? readStringArray(ext.missingMeta) : []);

    const position = Object.fromEntries<JsonValue>([
      ["x", pos[0]],
      ["y", pos[1]],
    ]);
    if (ext && isJsonObject(ext.pos)) {
      for (const [k, v] of Object.entries(ext.pos)) {
        position[k] = toJsonValue(v);
      }
    }

    const style: JsonObject = {};
    if (ext && isJsonObject(ext.style)) {
      for (const [k, v] of Object.entries(ext.style)) {
        style[k] = toJsonValue(v);
      }
    }

    const data: JsonObject = {};
    if (typeof raw.kind === "string") {
      data.kind = raw.kind;
      const defaults = defaultDataForKind(raw.kind);
      for (const [k, v] of Object.entries(defaults)) {
        if (!omitSet.has(k)) {
          data[k] = toJsonValue(v);
        }
      }
    }

    if (typeof raw.s === "string") {
      const styleDef = styles?.[raw.s];
      if (!styleDef) {
        throw new InvalidCompactReferenceError(`Node "${id}" references missing style "${raw.s}".`);
      }
      const resolved = cloneJsonObject(styleDef);
      resolveColorTokens(resolved, colors);
      Object.assign(data, resolved);
    }

    if (typeof raw.a === "string") {
      const assetDef = assets?.[raw.a];
      if (!assetDef) {
        throw new InvalidCompactReferenceError(`Node "${id}" references missing asset "${raw.a}".`);
      }
      Object.assign(data, cloneJsonObject(assetDef));
    }

    if (isJsonObject(raw.d)) {
      const resolved = cloneJsonObject(raw.d);
      resolveColorTokens(resolved, colors);
      Object.assign(data, resolved);
    }

    if (omitSet.has("label")) {
      delete data.label;
    }

    const node = Object.fromEntries<JsonValue>([
      ["id", id],
      ["position", position],
    ]);
    if (!missingMeta.has("type")) {
      node.type =
        ext && hasOwn(ext, "rawType")
          ? toJsonValue(ext.rawType)
          : typeof raw.type === "string"
            ? raw.type
            : VERSIONED_NODE_META_DEFAULTS.type;
    }
    if (!missingMeta.has("zIndex")) {
      node.zIndex =
        ext && hasOwn(ext, "rawZIndex")
          ? toJsonValue(ext.rawZIndex)
          : typeof raw.zIndex === "number"
            ? raw.zIndex
            : VERSIONED_NODE_META_DEFAULTS.zIndex;
    }
    if (!missingMeta.has("draggable")) {
      node.draggable =
        ext && hasOwn(ext, "rawDraggable")
          ? toJsonValue(ext.rawDraggable)
          : typeof raw.draggable === "boolean"
            ? raw.draggable
            : VERSIONED_NODE_META_DEFAULTS.draggable;
    }
    if (typeof raw.parentId === "string") {
      node.parentId = raw.parentId;
      if (!ext?.missingExtent) {
        node.extent =
          ext && hasOwn(ext, "rawExtent")
            ? toJsonValue(ext.rawExtent)
            : typeof raw.extent === "string"
              ? raw.extent
              : "parent";
      }
    } else if (hasOwn(raw, "extent") || (ext && hasOwn(ext, "rawExtent"))) {
      node.extent = ext && hasOwn(ext, "rawExtent") ? toJsonValue(ext.rawExtent) : toJsonValue(raw.extent);
    }

    restoreNodeDimensions(ext, readOptionalNumberTuple(raw.size), node, data, style);

    if (!ext?.missingStyle) {
      node.style = style;
    }
    if (!ext?.missingData) {
      node.data = data;
    }
    if (ext && isJsonObject(ext.node)) {
      for (const [k, v] of Object.entries(ext.node)) {
        node[k] = toJsonValue(v);
      }
    }
    const rt = runtimeNodes?.[id];
    if (rt) {
      for (const [k, v] of Object.entries(rt)) {
        node[k] = toJsonValue(v);
      }
    }
    return node;
  });

  const edges: Array<JsonObject> = input.edges.map((raw) => {
    if (
      !isJsonObject(raw) ||
      typeof raw.id !== "string" ||
      typeof raw.source !== "string" ||
      typeof raw.target !== "string"
    ) {
      throw new Error("Invalid compact edge entry.");
    }
    const id = raw.id;
    const ext = isJsonObject(raw.ext) ? raw.ext : undefined;
    const omitSet = new Set(readStringArray(raw.omit));

    const data: JsonObject = {};
    for (const [k, v] of Object.entries(VERSIONED_EDGE_DEFAULTS)) {
      if (!omitSet.has(k)) {
        data[k] = toJsonValue(v);
      }
    }
    if (!omitSet.has("labelOffset")) {
      data.labelOffset = { x: 0, y: 0 };
    }
    if (!omitSet.has("waypoints")) {
      data.waypoints = [];
    }

    if (typeof raw.s === "string") {
      const styleDef = edgeStyles?.[raw.s];
      if (!styleDef) {
        throw new InvalidCompactReferenceError(`Edge "${id}" references missing edgeStyle "${raw.s}".`);
      }
      const resolved = cloneJsonObject(styleDef);
      resolveColorTokens(resolved, colors);
      Object.assign(data, resolved);
    }

    if (isJsonObject(raw.d)) {
      const resolved = cloneJsonObject(raw.d);
      resolveColorTokens(resolved, colors);
      const offsetTuple = readOptionalNumberTuple(resolved.labelOffset);
      if (offsetTuple) {
        resolved.labelOffset = { x: offsetTuple[0], y: offsetTuple[1] };
      }
      Object.assign(data, resolved);
    }

    const edge = Object.fromEntries<JsonValue>([
      ["id", id],
      ["source", raw.source],
      ["target", raw.target],
    ]);
    if (!ext?.missingType) {
      edge.type =
        ext && hasOwn(ext, "rawType")
          ? toJsonValue(ext.rawType)
          : typeof raw.type === "string"
            ? raw.type
            : VERSIONED_EDGE_META_DEFAULTS.type;
    }
    if (hasOwn(raw, "sourceHandle")) {
      edge.sourceHandle = toJsonValue(raw.sourceHandle);
    } else if (ext && hasOwn(ext, "sourceHandle")) {
      edge.sourceHandle = toJsonValue(ext.sourceHandle);
    }
    if (hasOwn(raw, "targetHandle")) {
      edge.targetHandle = toJsonValue(raw.targetHandle);
    } else if (ext && hasOwn(ext, "targetHandle")) {
      edge.targetHandle = toJsonValue(ext.targetHandle);
    }

    const stroke = typeof data.stroke === "string" ? data.stroke : undefined;
    if (ext?.mStartDerived && stroke !== undefined) {
      edge.markerStart = { type: "arrowclosed", color: stroke };
    } else if (hasOwn(raw, "mStart")) {
      edge.markerStart = toJsonValue(raw.mStart);
    }
    if (ext?.mEndDerived && stroke !== undefined) {
      edge.markerEnd = { type: "arrowclosed", color: stroke };
    } else if (hasOwn(raw, "mEnd")) {
      edge.markerEnd = toJsonValue(raw.mEnd);
    }

    if (!ext?.missingData) {
      edge.data = data;
    }
    if (ext && isJsonObject(ext.edge)) {
      for (const [k, v] of Object.entries(ext.edge)) {
        edge[k] = toJsonValue(v);
      }
    }
    const rt = runtimeEdges?.[id];
    if (rt) {
      for (const [k, v] of Object.entries(rt)) {
        edge[k] = toJsonValue(v);
      }
    }
    return edge;
  });

  const out: DecodedDiagram = { nodes, edges };
  if (hasOwn(input, "referenceImage") && input.referenceImage !== undefined) {
    out.referenceImage = toJsonValue(input.referenceImage);
  }
  if (isJsonObject(input.ext)) {
    out.extra = cloneJsonObject(input.ext);
  }
  return out;
}

/**
 * Serialize a compact diagram in one of three modes:
 * - `"compact"`: readable one-node-per-line / one-edge-per-line JSON (default export)
 * - `"plain"`: standard 2-space indented JSON
 * - `"minified"`: single-line minified JSON (storage/transport)
 */
export function stringifyCompactDiagram(diagram: CompactDiagram, mode: CompactEncodeMode = "compact"): string {
  if (mode === "plain") {
    return JSON.stringify(diagram, null, 2);
  }
  if (mode === "minified") {
    return JSON.stringify(diagram);
  }
  const parts: Array<string> = [`"schemaVersion":${JSON.stringify(diagram.schemaVersion)}`];
  if (diagram.colors) {
    parts.push(`"colors":${JSON.stringify(diagram.colors)}`);
  }
  if (diagram.styles) {
    const entries = Object.entries(diagram.styles).map(([k, v]) => `    ${JSON.stringify(k)}:${JSON.stringify(v)}`);
    parts.push(`"styles":{\n${entries.join(",\n")}\n  }`);
  }
  if (diagram.edgeStyles) {
    const entries = Object.entries(diagram.edgeStyles).map(([k, v]) => `    ${JSON.stringify(k)}:${JSON.stringify(v)}`);
    parts.push(`"edgeStyles":{\n${entries.join(",\n")}\n  }`);
  }
  if (diagram.assets) {
    const entries = Object.entries(diagram.assets).map(([k, v]) => `    ${JSON.stringify(k)}:${JSON.stringify(v)}`);
    parts.push(`"assets":{\n${entries.join(",\n")}\n  }`);
  }
  if (diagram.nodes.length === 0) {
    parts.push(`"nodes":[]`);
  } else {
    parts.push(`"nodes":[\n${diagram.nodes.map((n) => `    ${JSON.stringify(n)}`).join(",\n")}\n  ]`);
  }
  if (diagram.edges.length === 0) {
    parts.push(`"edges":[]`);
  } else {
    parts.push(`"edges":[\n${diagram.edges.map((e) => `    ${JSON.stringify(e)}`).join(",\n")}\n  ]`);
  }
  if (diagram.referenceImage !== undefined) {
    parts.push(`"referenceImage":${JSON.stringify(diagram.referenceImage)}`);
  }
  if (diagram.runtime) {
    parts.push(`"runtime":${JSON.stringify(diagram.runtime)}`);
  }
  if (diagram.ext) {
    parts.push(`"ext":${JSON.stringify(diagram.ext)}`);
  }
  return `{\n  ${parts.join(",\n  ")}\n}`;
}
