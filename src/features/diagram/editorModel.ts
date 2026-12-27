import type { Edge, Node, Viewport } from "@xyflow/react";
import { Schema } from "effect";
import type React from "react";
import { useCallback, useEffect } from "react";

import { isDomNode, isElement } from "../../lib/dom";
import { isRecord } from "../../lib/validation";
import { connectionPointCount, shapeKinds, edgeDataSchema, nodeDataSchema, shapeKindSchema } from "./dataSchemas";
import type { DiagramReference } from "./diagram";
import type {
  CanvasFlow,
  ConnectionPoint,
  ConnectionPointCount,
  ConnectionSide,
  DiagramSnapshot,
  EdgeData,
  NodeData,
  ShapeKind,
  Theme,
} from "./types";

export function positionNodeInFrame(node: Node<NodeData>, position: Node<NodeData>["position"], frameId?: string) {
  const { parentId: _parentId, extent: _extent, ...rootNode } = node;
  const result: Node<NodeData> = { ...rootNode, position };
  if (frameId !== undefined) {
    result.parentId = frameId;
    result.extent = "parent";
  }
  return result;
}

export function absoluteNodePosition(node: Node<NodeData>, allNodes: Array<Node<NodeData>>): { x: number; y: number } {
  const parent = node.parentId ? allNodes.find((item) => item.id === node.parentId) : undefined;
  if (!parent) {
    return node.position;
  }
  const parentPosition = absoluteNodePosition(parent, allNodes);
  const parentWidth = Number(parent.style?.width ?? parent.data.width ?? 330);
  const parentHeight = Number(parent.style?.height ?? parent.data.height ?? 220);
  const savedAsAbsolute = node.position.x > parentWidth || node.position.y > parentHeight;
  return savedAsAbsolute
    ? node.position
    : { x: node.position.x + parentPosition.x, y: node.position.y + parentPosition.y };
}

type NodeHierarchyItem = { readonly id: string; readonly parentId?: string };

export function collectDescendantNodeIds(
  nodes: ReadonlyArray<NodeHierarchyItem>,
  selectedIds: ReadonlyArray<string>,
): Set<string> {
  const included = new Set(selectedIds);
  const childrenByParent = new Map<string, Array<string>>();
  for (const node of nodes) {
    if (!node.parentId) {
      continue;
    }
    const children = childrenByParent.get(node.parentId);
    if (children) {
      children.push(node.id);
    } else {
      childrenByParent.set(node.parentId, [node.id]);
    }
  }
  // Set iteration visits newly added descendants once, including in cyclic input.
  for (const parentId of included) {
    for (const childId of childrenByParent.get(parentId) ?? []) {
      included.add(childId);
    }
  }
  return included;
}

export function findContainingFrame(
  nodes: Array<Node<NodeData>>,
  position: { x: number; y: number },
  width: number,
  height: number,
  ignoredId?: string,
) {
  return nodes.find((frame) => {
    if (frame.data.kind !== "container" || frame.id === ignoredId) {
      return false;
    }
    const framePosition = absoluteNodePosition(frame, nodes);
    const frameWidth = Number(frame.style?.width ?? frame.data.width ?? 330);
    const frameHeight = Number(frame.style?.height ?? frame.data.height ?? 220);
    return (
      position.x < framePosition.x + frameWidth &&
      position.x + width > framePosition.x &&
      position.y < framePosition.y + frameHeight &&
      position.y + height > framePosition.y
    );
  });
}

export function useInitialFocus<T extends HTMLElement>(): React.RefCallback<T> {
  return useCallback((node: T | null) => {
    node?.focus();
  }, []);
}
type WheelEventWithLegacyDeltas = WheelEvent & { wheelDeltaY?: number };
const clampZoom = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
function isTrackpadWheel(event: WheelEvent) {
  if (event.deltaMode !== 0) {
    return false;
  }
  if (event.deltaX !== 0 || !Number.isInteger(event.deltaY)) {
    return true;
  }
  const legacy = event as WheelEventWithLegacyDeltas;
  if (/Mac|iPhone|iPad|iPod/.test(navigator.platform) && typeof legacy.wheelDeltaY === "number") {
    if (Math.abs(legacy.wheelDeltaY + event.deltaY * 3) < 1) {
      return true;
    }
    return Math.abs(legacy.wheelDeltaY) < 100;
  }
  return Math.abs(event.deltaY) < 80;
}
function wheelPixels(value: number, mode: number, pageSize: number) {
  return value * (mode === 1 ? 16 : mode === 2 ? pageSize : 1);
}
export function useCanvasWheelNavigation(
  reactFlow: CanvasFlow,
  target: { current: HTMLElement | null },
  minZoom: number,
  maxZoom: number,
) {
  useEffect(() => {
    const element = target.current;
    if (!element) {
      return;
    }
    let frame: number | null = null;
    let pending: Viewport | null = null;
    const apply = () => {
      frame = null;
      const viewport = pending;
      pending = null;
      if (viewport) {
        void reactFlow.setViewport(viewport);
      }
    };
    const schedule = (viewport: Viewport) => {
      pending = viewport;
      if (frame === null) {
        frame = window.requestAnimationFrame(apply);
      }
    };
    const onWheel = (event: WheelEvent) => {
      if (
        isDomNode(event.target) &&
        isElement(event.target) &&
        event.target.closest(
          ".nowheel, .react-flow__minimap, .react-flow__controls, .shape-context-menu, .selection-toolbar, .canvas-history, .panel-reopen",
        )
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const current = pending ?? reactFlow.getViewport();
      if (!event.ctrlKey && isTrackpadWheel(event)) {
        const pageSize = element.clientHeight || 800;
        schedule({
          x: current.x - wheelPixels(event.deltaX, event.deltaMode, pageSize),
          y: current.y - wheelPixels(event.deltaY, event.deltaMode, pageSize),
          zoom: current.zoom,
        });
        return;
      }
      const rect = element.getBoundingClientRect();
      const pointerX = event.clientX - rect.left;
      const pointerY = event.clientY - rect.top;
      const baseDelta =
        event.deltaMode === 1 ? event.deltaY * 0.05 : event.deltaMode === 2 ? event.deltaY : event.deltaY * 0.002;
      const pinchLike = event.ctrlKey && Math.abs(event.deltaY) < 50;
      const zoomDelta = Math.max(-0.5, Math.min(0.5, baseDelta * (pinchLike ? 5 : 1)));
      const nextZoom = clampZoom(current.zoom * 2 ** -zoomDelta, minZoom, maxZoom);
      if (nextZoom === current.zoom) {
        return;
      }
      const worldX = (pointerX - current.x) / current.zoom;
      const worldY = (pointerY - current.y) / current.zoom;
      schedule({ x: pointerX - worldX * nextZoom, y: pointerY - worldY * nextZoom, zoom: nextZoom });
    };
    element.addEventListener("wheel", onWheel, { passive: false, capture: true });
    return () => {
      element.removeEventListener("wheel", onWheel, { capture: true });
      if (frame !== null) {
        window.cancelAnimationFrame(frame);
      }
    };
  }, [maxZoom, minZoom, reactFlow, target]);
}
export function isOption<T extends string>(value: string, ...options: Array<T>): value is T {
  return options.some((option) => option === value);
}

export const normalizeDiamondNode = (node: Node<NodeData>): Node<NodeData> => {
  const kind = shapeKinds.includes(node.data?.kind) ? node.data.kind : "rectangle";
  const data = { ...baseData(kind), ...node.data, kind };
  if (kind !== "diamond") {
    return { ...node, type: node.type ?? "shape", data };
  }
  const width = Number(node.style?.width ?? node.data.width ?? 120);
  const height = Number(node.style?.height ?? node.data.height ?? 120);
  const size = Math.max(60, width, height);
  return {
    ...node,
    type: node.type ?? "shape",
    style: { ...node.style, width: size, height: size },
    data: { ...data, width: size, height: size },
  };
};
function validNodeDimension(...values: Array<unknown>) {
  for (const value of values) {
    const dimension = Number(value);
    if (Number.isFinite(dimension) && dimension > 0) {
      return dimension;
    }
  }
  return undefined;
}
export function normalizeNodeDimensions(node: Node<NodeData>): Node<NodeData> {
  const width = validNodeDimension(node.width, node.measured?.width, node.style?.width, node.data.width);
  const height = validNodeDimension(node.height, node.measured?.height, node.style?.height, node.data.height);
  const result = { ...node, style: { ...node.style }, data: { ...node.data } };
  if (width !== undefined) {
    result.width = width;
    result.style.width = width;
    result.data.width = width;
  }
  if (height !== undefined) {
    result.height = height;
    result.style.height = height;
    result.data.height = height;
  }
  return result;
}
export function normalizeDiagramNodes(input: Array<unknown>): Array<Node<NodeData>> {
  return input.map((raw, index) => {
    if (!isRecord(raw)) {
      throw new Error(`Node ${index + 1} must be an object.`);
    }
    if (typeof raw.id !== "string" || !raw.id) {
      throw new Error(`Node ${index + 1} is missing an id.`);
    }
    const position = raw.position;
    if (!isRecord(position) || typeof position.x !== "number" || typeof position.y !== "number") {
      throw new Error(`Node "${raw.id}" has an invalid position.`);
    }
    const sourceData = isRecord(raw.data) ? raw.data : {};
    const kind = Schema.is(shapeKindSchema)(sourceData.kind) ? sourceData.kind : "rectangle";
    const data = Schema.decodeUnknownSync(nodeDataSchema)({
      ...baseData(kind, typeof sourceData.label === "string" ? sourceData.label : undefined),
      ...sourceData,
      kind,
      label: typeof sourceData.label === "string" ? sourceData.label : baseData(kind).label,
    });
    const normalizedData =
      kind === "image" && data.imageUrl === IMAGE_UPLOAD_PLACEHOLDER_URL ? { ...data, imageUrl: "" } : data;
    return normalizeDiamondNode(
      normalizeNodeDimensions({
        ...raw,
        id: raw.id,
        position: { ...position, x: position.x, y: position.y },
        type: typeof raw.type === "string" ? raw.type : "shape",
        draggable: kind !== "line",
        data: normalizedData,
      }),
    );
  });
}
export function normalizeDiagramEdges(input: Array<unknown>): Array<Edge<EdgeData>> {
  return input.map((raw, index) => {
    if (!isRecord(raw)) {
      throw new Error(`Edge ${index + 1} must be an object.`);
    }
    if (typeof raw.id !== "string" || !raw.id || typeof raw.source !== "string" || typeof raw.target !== "string") {
      throw new Error(`Edge ${index + 1} is missing an id, source, or target.`);
    }
    const sourceData = isRecord(raw.data) ? raw.data : {};
    const data = Schema.decodeUnknownSync(edgeDataSchema)({
      route: "straight",
      arrow: "single",
      stroke: "#27576B",
      width: 1.5,
      dashed: false,
      dash: 6,
      gap: 5,
      labelPosition: 0.5,
      labelOffset: { x: 0, y: 0 },
      waypoints: [],
      ...sourceData,
    });
    return {
      ...raw,
      id: raw.id,
      source: raw.source,
      target: raw.target,
      type: typeof raw.type === "string" ? raw.type : "smart",
      data,
    };
  });
}

export type DiagramState = {
  nodes: Array<Node<NodeData>>;
  edges: Array<Edge<EdgeData>>;
  referenceImage: DiagramReference | null;
  editingNodeId: string | null;
  past: Array<DiagramSnapshot>;
  future: Array<DiagramSnapshot>;
  setDiagram: (nodes: Array<Node<NodeData>>, edges: Array<Edge<EdgeData>>) => void;
  setReferenceImage: (referenceImage: DiagramReference | null) => void;
  setEditingNodeId: (id: string | null) => void;
  snapshot: () => void;
  undo: () => DiagramSnapshot | null;
  redo: () => DiagramSnapshot | null;
};

const themeColors = [
  ["Sky Blue", "#DDF4FF", "#5B9DBB", "#173746"],
  ["Soft Mint", "#DDF8E8", "#66A88B", "#174637"],
  ["Pale Green", "#CFF7C7", "#438C4A", "#183B1B"],
  ["Lavender", "#E6E5FF", "#8F8AD2", "#292957"],
  ["Lilac", "#F0DDF8", "#AA80BE", "#44264F"],
  ["Pale Pink", "#FFE0E8", "#CE8EA2", "#4D2733"],
  ["Warm Cream", "#FFF5DE", "#C9B98B", "#3F3928"],
  ["Butter Yellow", "#FFF3A6", "#C8B85A", "#454015"],
  ["Coral", "#FF8A65", "#C85A3D", "#3C1F17"],
  ["Peach", "#FFE0CA", "#D69A6A", "#57351F"],
  ["Light Cyan", "#CFF8F8", "#60B7B7", "#153D3D"],
  ["Teal Mint", "#D1F1EB", "#4B9D91", "#153F3B"],
  ["Deep Teal", "#00546D", "#003A4C", "#FFFFFF"],
  ["Navy Blue", "#003B5C", "#002B43", "#FFFFFF"],
  ["Dark Plum", "#4A004B", "#300031", "#FFFFFF"],
  ["Violet", "#5D4380", "#42305B", "#FFFFFF"],
  ["Soft Red", "#F5B9B9", "#C86E6E", "#4C2525"],
  ["Light Slate", "#EEF1F6", "#9AA4B2", "#28313D"],
  ["Clean White", "#FFFFFF", "#333333", "#202020"],
  ["Warm Beige", "#FFF0DD", "#CDAF87", "#4B3824"],
  ["Transparent", "transparent", "transparent", "#173746"],
] satisfies Array<[string, string, string, string]>;
export const themes: Array<Theme> = themeColors.map(([name, fill, border, text]) => ({ name, fill, border, text }));

export const IMAGE_UPLOAD_PLACEHOLDER_URL = "https://placehold.co/640x360/e8f7f8/176b7d?text=Upload%20Image";

export const baseData = (kind: ShapeKind, label?: string): NodeData => ({
  kind,
  label:
    label ??
    (kind === "container"
      ? "System boundary"
      : kind === "text"
        ? "Annotation"
        : kind === "image"
          ? ""
          : kind === "line" || kind === "freehand"
            ? ""
            : "Component"),
  html: false,
  fill: kind === "freehand" ? "transparent" : kind === "container" ? "#F8FAFC" : "#DDF4FF",
  border: kind === "container" ? "#597080" : "#5B9DBB",
  textColor: "#173746",
  borderWidth: 1,
  borderStyle: "solid",
  dashLength: 8,
  dashGap: 5,
  fillOpacity: 100,
  borderOpacity: 100,
  textOpacity: 100,
  radius: kind === "rounded" || kind === "container" ? 10 : 2,
  fontFamily: "Arial",
  fontSize: 14,
  fontWeight: 600,
  align: kind === "text" ? "left" : "center",
  vertical: "center",
  padding: 12,
  wrapMode: "wrap",
  lineHeight: 1.35,
  layout: kind === "container" ? "grid" : "free",
  connectionPoints: 4,
  imageUrl: "",
  imagePosition: "center",
  imageFit: "contain",
  imageSize: 100,
  imageOpacity: 100,
  imageRadius: 4,
  lineArrow: "single",
  lineStroke: "#27576B",
  lineWidth: 1.5,
  lineDashed: false,
  lineDash: 6,
  lineGap: 5,
  lineRoute: "straight",
  lineLabelDirection: "horizontal",
  lineLabelHtml: false,
});
function rectangleConnectionPoints(count: ConnectionPointCount): Array<ConnectionPoint> {
  const perSide = count / 4;
  const sides: Array<{ side: ConnectionSide; point: (ratio: number) => { x: number; y: number } }> = [
    { side: "top", point: (ratio) => ({ x: ratio * 100, y: 0 }) },
    { side: "right", point: (ratio) => ({ x: 100, y: ratio * 100 }) },
    { side: "bottom", point: (ratio) => ({ x: 100 - ratio * 100, y: 100 }) },
    { side: "left", point: (ratio) => ({ x: 0, y: 100 - ratio * 100 }) },
  ];
  return sides.flatMap(({ side, point }) =>
    Array.from({ length: perSide }, (_, index) => {
      const ratio = (index + 0.5) / perSide;
      const isCenter = perSide % 2 === 1 && index === (perSide - 1) / 2;
      return { id: isCenter ? side : `${side}-${index}`, side, ...point(ratio) };
    }),
  );
}
function ellipseConnectionPoints(count: ConnectionPointCount): Array<ConnectionPoint> {
  return Array.from({ length: count }, (_, index) => {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / count;
    const degrees = ((angle * 180) / Math.PI + 360) % 360;
    const side: ConnectionSide =
      degrees >= 315 || degrees < 45 ? "right" : degrees < 135 ? "bottom" : degrees < 225 ? "left" : "top";
    const cardinal =
      index === 0
        ? "top"
        : index === count / 4
          ? "right"
          : index === count / 2
            ? "bottom"
            : index === (count * 3) / 4
              ? "left"
              : "";
    return { id: cardinal || `e${index}`, side, x: 50 + 50 * Math.cos(angle), y: 50 + 50 * Math.sin(angle) };
  });
}
function diamondConnectionPoints(count: ConnectionPointCount): Array<ConnectionPoint> {
  return Array.from({ length: count }, (_, index) => {
    const fraction = index / count;
    const segment = Math.min(3, Math.floor(fraction * 4));
    const ratio = fraction * 4 - segment;
    const coordinates =
      segment === 0
        ? { x: 50 + 50 * ratio, y: 50 * ratio }
        : segment === 1
          ? { x: 100 - 50 * ratio, y: 50 + 50 * ratio }
          : segment === 2
            ? { x: 50 - 50 * ratio, y: 100 - 50 * ratio }
            : { x: 50 * ratio, y: 50 - 50 * ratio };
    const side: ConnectionSide =
      segment === 0
        ? ratio < 0.5
          ? "top"
          : "right"
        : segment === 1
          ? ratio < 0.5
            ? "right"
            : "bottom"
          : segment === 2
            ? ratio < 0.5
              ? "bottom"
              : "left"
            : ratio < 0.5
              ? "left"
              : "top";
    const cardinal =
      index === 0
        ? "top"
        : index === count / 4
          ? "right"
          : index === count / 2
            ? "bottom"
            : index === (count * 3) / 4
              ? "left"
              : "";
    return { id: cardinal || `d${index}`, side, ...coordinates };
  });
}
export function connectionPointsFor(kind: ShapeKind, value?: number): Array<ConnectionPoint> {
  if (kind === "line" || kind === "text" || kind === "freehand") {
    return [];
  }
  const count = connectionPointCount(value);
  if (kind === "ellipse") {
    return ellipseConnectionPoints(count);
  }
  if (kind === "diamond") {
    return diamondConnectionPoints(count);
  }
  return rectangleConnectionPoints(count);
}
export const connectionPointStyle = (point: ConnectionPoint): React.CSSProperties => ({
  left: `${point.x}%`,
  top: `${point.y}%`,
  right: "auto",
  bottom: "auto",
  transform: "translate(-50%, -50%)",
});
export function nearestConnectionPoint(
  from: ConnectionPoint,
  points: Array<ConnectionPoint>,
  width: number,
  height: number,
): ConnectionPoint {
  const distance = (point: ConnectionPoint) => {
    const dx = ((point.x - from.x) / 100) * width;
    const dy = ((point.y - from.y) / 100) * height;
    return dx * dx + dy * dy;
  };
  return points.reduce((nearest, point) => (distance(point) < distance(nearest) ? point : nearest));
}
export function remapConnectionHandles(
  edges: Array<Edge<EdgeData>>,
  nodeId: string,
  kind: ShapeKind,
  previousCount: ConnectionPointCount,
  nextCount: ConnectionPointCount,
  width: number,
  height: number,
): Array<Edge<EdgeData>> {
  if (previousCount === nextCount) {
    return edges;
  }
  const previousPoints = connectionPointsFor(kind, previousCount);
  const nextPoints = connectionPointsFor(kind, nextCount);
  const [firstPrevious] = previousPoints;
  if (!firstPrevious || !nextPoints.length) {
    return edges;
  }
  return edges.map((edge) => {
    let updated = edge;
    if (edge.source === nodeId) {
      const previous = previousPoints.find((point) => point.id === (edge.sourceHandle ?? firstPrevious.id));
      if (previous) {
        updated = { ...updated, sourceHandle: nearestConnectionPoint(previous, nextPoints, width, height).id };
      }
    }
    if (edge.target === nodeId) {
      const previous = previousPoints.find(
        (point) => point.id === (edge.targetHandle ? edge.targetHandle.replace(/-target$/, "") : firstPrevious.id),
      );
      if (previous) {
        updated = {
          ...updated,
          targetHandle: `${nearestConnectionPoint(previous, nextPoints, width, height).id}-target`,
        };
      }
    }
    return updated;
  });
}
export const initialNodes: Array<Node<NodeData>> = [
  {
    id: "client",
    type: "shape",
    position: { x: 208, y: -16 },
    style: { width: 200, height: 96 },
    zIndex: 2,
    data: {
      ...baseData("rounded", "CLIENT\nWeb browser / mobile app"),
      fill: "#DDF4FF",
      border: "#5B9DBB",
      textColor: "#173746",
      borderWidth: 1.5,
      radius: 12,
      width: 200,
      height: 96,
    },
  },
  {
    id: "server",
    type: "shape",
    position: { x: 288, y: 224 },
    style: { width: 210, height: 96 },
    zIndex: 2,
    data: {
      ...baseData("rounded", "APPLICATION SERVER\nProcesses requests"),
      fill: "#E5F4E8",
      border: "#63966D",
      textColor: "#23452A",
      borderWidth: 1.5,
      radius: 12,
      width: 210,
      height: 96,
    },
  },
  {
    id: "database",
    type: "shape",
    position: { x: 416, y: 464 },
    style: { width: 200, height: 100 },
    zIndex: 2,
    data: {
      ...baseData("ellipse", "DATABASE\nStores data"),
      fill: "#FFF0D9",
      border: "#C28A3E",
      textColor: "#66451C",
      borderWidth: 1.5,
      width: 200,
      height: 100,
    },
  },
];
export const initialEdges: Array<Edge<EdgeData>> = [
  {
    id: "server-database-exchange",
    type: "smart",
    source: "server",
    target: "database",
    sourceHandle: "bottom",
    targetHandle: "top-target",
    data: {
      route: "free",
      arrow: "double",
      stroke: "#8C6634",
      width: 2,
      dashed: false,
      dash: 6,
      gap: 5,
      label: "Read / Write",
      labelDirection: "horizontal",
      labelHtml: false,
      labelFontSize: 14,
    },
  },
  {
    id: "client-server-exchange",
    type: "smart",
    source: "client",
    target: "server",
    sourceHandle: "bottom",
    targetHandle: "top-target",
    data: {
      route: "free",
      arrow: "double",
      stroke: "#27576B",
      width: 2,
      dashed: false,
      dash: 6,
      gap: 5,
      label: "HTTP Request / Response",
      labelDirection: "horizontal",
      labelHtml: false,
      labelFontSize: 14,
    },
  },
];

export function normalizeLoadedNodes(input: Array<Node<NodeData>>): Array<Node<NodeData>> {
  const nodes = input.map((node) => ({ ...node }));
  const absolute = (node: Node<NodeData>): { x: number; y: number } => {
    const parent = node.parentId ? nodes.find((candidate) => candidate.id === node.parentId) : undefined;
    if (!parent) {
      return node.position;
    }
    const parentPosition = absolute(parent);
    const parentWidth = Number(parent.style?.width ?? parent.data.width ?? 330);
    const parentHeight = Number(parent.style?.height ?? parent.data.height ?? 220);
    const savedAsAbsolute = node.position.x > parentWidth || node.position.y > parentHeight;
    return savedAsAbsolute
      ? node.position
      : { x: parentPosition.x + node.position.x, y: parentPosition.y + node.position.y };
  };
  const frames = nodes.filter((node) => node.data.kind === "container");
  return nodes.map((node) => {
    if (node.data.kind === "container") {
      return node;
    }
    const position = absolute(node);
    const width = Number(node.style?.width ?? node.data.width ?? 170);
    const height = Number(node.style?.height ?? node.data.height ?? 76);
    const frame = frames.find((candidate) => {
      if (candidate.id === node.id) {
        return false;
      }
      const framePosition = absolute(candidate);
      const frameWidth = Number(candidate.style?.width ?? candidate.data.width ?? 330);
      const frameHeight = Number(candidate.style?.height ?? candidate.data.height ?? 220);
      return (
        position.x >= framePosition.x &&
        position.y >= framePosition.y &&
        position.x + width <= framePosition.x + frameWidth &&
        position.y + height <= framePosition.y + frameHeight
      );
    });
    if (!frame) {
      if (!node.parentId) {
        return node;
      }
      return positionNodeInFrame(node, position);
    }
    const framePosition = absolute(frame);
    return {
      ...node,
      parentId: frame.id,
      extent: "parent" as const,
      position: { x: position.x - framePosition.x, y: position.y - framePosition.y },
    };
  });
}
