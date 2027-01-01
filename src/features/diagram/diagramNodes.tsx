import type {
  ControlLinePosition,
  ControlPosition,
  Edge,
  EdgeProps,
  Node,
  NodeProps,
  OnResizeEnd,
} from "@xyflow/react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  Handle,
  NodeResizeControl,
  Position,
  ResizeControlVariant,
  useReactFlow,
  useStore,
  useUpdateNodeInternals,
} from "@xyflow/react";
import { ImagePlus } from "lucide-react";
import { Fragment, memo, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { DragEvent as ReactDragEvent } from "react";

import { RichLabel } from "../../components/richText";
import { isDomNode } from "../../lib/dom";
import { recordShapeStylePreset } from "../editor/shapePreferences";
import { useDiagram } from "../projects/projectStorage";
import { renderedColor, useRenderedTheme } from "../themes/renderedColors";
import { connectionPointCount } from "./dataSchemas";
import {
  absoluteNodePosition,
  connectionPointStyle,
  connectionPointsFor,
  IMAGE_UPLOAD_PLACEHOLDER_URL,
} from "./editorModel";
import { buildFreehandPathData } from "./freehand";
import { readImageUpload, withUploadedImage } from "./imageUpload";
import { ImageUploadArea } from "./ImageUploadArea";
import { LabelShapeArtwork } from "./LabelShapeArtwork";
import { DEFAULT_LABEL_APPEARANCE, labelSurfaceStyle, labelTextStyle } from "./labelShapes";
import { lineConnectorData } from "./lineData";
import { ShapeBottomActions, ShapeQuickToolbar, SloppinessQuickControl } from "./ShapeQuickToolbar";
import {
  buildSloppyBezierPaths,
  buildSloppyPolylinePaths,
  buildSloppyShapePaths,
  supportsSloppiness,
} from "./sloppiness";
import { recolorSvg, svgDataUrl } from "./svgColors";
import type { ConnectionSide, EdgeData, NodeData, ShapeKind } from "./types";

const connectionSidePosition = (side: ConnectionSide) =>
  side === "top"
    ? Position.Top
    : side === "bottom"
      ? Position.Bottom
      : side === "left"
        ? Position.Left
        : Position.Right;

const outward = (position?: Position) =>
  position === Position.Top
    ? { x: 0, y: -1 }
    : position === Position.Bottom
      ? { x: 0, y: 1 }
      : position === Position.Left
        ? { x: -1, y: 0 }
        : { x: 1, y: 0 };

function rgba(hex: string | undefined, opacity = 100) {
  if (hex === "transparent") {
    return "transparent";
  }
  if (hex?.startsWith("linear-gradient(") && opacity < 100) {
    return hex.replaceAll(
      /#([\da-f]{2})([\da-f]{2})([\da-f]{2})/gi,
      (_match, red: string, green: string, blue: string) =>
        `rgba(${Number.parseInt(red, 16)}, ${Number.parseInt(green, 16)}, ${Number.parseInt(blue, 16)}, ${Math.max(0, Math.min(100, opacity)) / 100})`,
    );
  }
  if (hex?.startsWith("linear-gradient(")) {
    return hex;
  }
  const clean = (hex || "#000000").replace("#", "").padEnd(6, "0");
  return `rgba(${Number.parseInt(clean.slice(0, 2), 16)}, ${Number.parseInt(clean.slice(2, 4), 16)}, ${Number.parseInt(clean.slice(4, 6), 16)}, ${Math.max(0, Math.min(100, opacity)) / 100})`;
}

function required<T>(value: T | null | undefined, message: string): NonNullable<T> {
  if (value === null || value === undefined) {
    throw new Error(message);
  }
  return value;
}

type LinePoint = { x: number; y: number };
type LineControl = "start" | "midpoint" | "end";
type LineControlDrag = {
  pointerId: number;
  control: LineControl;
  pointerStart: LinePoint;
  start: LinePoint;
  end: LinePoint;
};

function lineCurve(data: NodeData, width: number, height: number) {
  const start = { x: 0, y: height / 2 };
  const end = { x: width, y: height / 2 };
  const control = { x: width / 2, y: height / 2 + (data.lineBend ?? 0) };
  const midpoint = {
    x: (start.x + 2 * control.x + end.x) / 4,
    y: (start.y + 2 * control.y + end.y) / 4,
  };
  return { width, height, start, end, control, midpoint };
}

function lineCurvePoint(data: NodeData, width: number, height: number, t: number) {
  const curve = lineCurve(data, width, height);
  const inverse = 1 - t;
  return {
    x: inverse * inverse * curve.start.x + 2 * inverse * t * curve.control.x + t * t * curve.end.x,
    y: inverse * inverse * curve.start.y + 2 * inverse * t * curve.control.y + t * t * curve.end.y,
  };
}

function lineLabelPoint(data: NodeData, width: number, height: number) {
  const alignment = data.lineLabelAlign ?? "center";
  const t =
    alignment === "start" || alignment === "left" ? 0.1 : alignment === "end" || alignment === "right" ? 0.9 : 0.5;
  return linePositionPoint(data, width, height, t);
}

function linePositionPoint(data: NodeData, width: number, height: number, t: number) {
  const point = lineCurvePoint(data, width, height, t);
  const angle = ((data.lineAngle ?? 0) * Math.PI) / 180;
  const center = { x: width / 2, y: height / 2 };
  const offset = { x: point.x - center.x, y: point.y - center.y };
  return {
    x: center.x + offset.x * Math.cos(angle) - offset.y * Math.sin(angle),
    y: center.y + offset.x * Math.sin(angle) + offset.y * Math.cos(angle),
  };
}

function lineEndpoints(node: Node<NodeData>, nodes: Array<Node<NodeData>>) {
  const width = Number(node.style?.width ?? node.data.width ?? 170);
  const height = Number(node.style?.height ?? node.data.height ?? 32);
  const absolutePosition = absoluteNodePosition(node, nodes);
  const center = { x: absolutePosition.x + width / 2, y: absolutePosition.y + height / 2 };
  const angle = ((node.data.lineAngle ?? 0) * Math.PI) / 180;
  const halfWidth = width / 2;
  const offset = { x: Math.cos(angle) * halfWidth, y: Math.sin(angle) * halfWidth };
  return {
    start: { x: center.x - offset.x, y: center.y - offset.y },
    end: { x: center.x + offset.x, y: center.y + offset.y },
  };
}

function updateLineEndpoints(node: Node<NodeData>, nodes: Array<Node<NodeData>>, start: LinePoint, end: LinePoint) {
  const delta = { x: end.x - start.x, y: end.y - start.y };
  const width = Math.max(1, Math.hypot(delta.x, delta.y));
  const previousWidth = Number(node.style?.width ?? node.data.width ?? width) || width;
  const height = Number(node.style?.height ?? node.data.height ?? 32);
  const center = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const absolutePosition = absoluteNodePosition(node, nodes);
  const parentOffset = { x: absolutePosition.x - node.position.x, y: absolutePosition.y - node.position.y };
  const angle =
    width === 1 && delta.x === 0 && delta.y === 0
      ? (node.data.lineAngle ?? 0)
      : (Math.atan2(delta.y, delta.x) * 180) / Math.PI;
  const position = {
    x: center.x - width / 2 - parentOffset.x,
    y: center.y - height / 2 - parentOffset.y,
  };
  return {
    ...node,
    position,
    style: { ...node.style, width, height },
    data: {
      ...node.data,
      width,
      height,
      lineAngle: angle,
      lineBend: node.data.lineBend === undefined ? undefined : (node.data.lineBend * width) / previousWidth,
    },
  };
}

type NodeLabelTextareaProps = {
  value: string;
  label: string;
  className: string;
  style?: React.CSSProperties | undefined;
  onCommit: (value: string) => void;
  onCancel: () => void;
};

function NodeLabelTextarea({ value, label, className, style, onCommit, onCancel }: NodeLabelTextareaProps) {
  const [draft, setDraft] = useState(value);
  const input = useRef<HTMLTextAreaElement>(null);
  const cancelled = useRef(false);

  useEffect(() => {
    cancelled.current = false;
    input.current?.focus();
    input.current?.select();
  }, []);

  return (
    <textarea
      ref={input}
      className={`${className} nodrag nopan nowheel [box-sizing:border-box] block [min-height:1.4em] [width:100%] [cursor:text] [resize:none] [padding:0] [text-align:inherit] [overflow-wrap:anywhere] whitespace-pre-wrap [color:inherit] [outline:0] [background:transparent] [border:0] [font:inherit] focus:[outline:2px_solid_rgb(28_141_165_/_70%)] focus:[outline-offset:2px]`}
      style={style}
      aria-label={label}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onBlur={() => {
        if (!cancelled.current) {
          onCommit(draft);
        }
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) {
          return;
        }
        if (event.key === "Escape") {
          cancelled.current = true;
          onCancel();
        } else if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault();
          onCommit(draft);
        }
      }}
    />
  );
}

export const NodeLabelEditor = memo(function NodeLabelEditor({
  value,
  html,
  editing,
  label,
  className,
  style,
  onCommit,
  onCancel,
}: {
  value: string;
  html: boolean;
  editing: boolean;
  label: string;
  className: string;
  style?: React.CSSProperties;
  onCommit: (value: string) => void;
  onCancel: () => void;
}) {
  if (!editing) {
    return (
      <div className={`${className} [min-width:0]`} style={style}>
        {html ? <RichLabel html={value} fullHtml /> : value}
      </div>
    );
  }

  return (
    <NodeLabelTextarea
      key={value}
      value={value}
      label={label}
      className={className}
      style={style}
      onCommit={onCommit}
      onCancel={onCancel}
    />
  );
});

const RESIZE_LINE_POSITIONS: ReadonlyArray<ControlLinePosition> = ["top", "right", "bottom", "left"];
const RESIZE_HANDLE_POSITIONS: ReadonlyArray<ControlPosition> = [
  "top-left",
  "top",
  "top-right",
  "right",
  "bottom-right",
  "bottom",
  "bottom-left",
  "left",
];
const RESIZE_HANDLE_STYLE = {
  width: 7,
  height: 7,
  backgroundColor: "#1c8da5",
  border: "1.5px solid #ffffff",
  borderRadius: 1,
  zIndex: 10,
};
const RESIZE_LINE_STYLE = {
  borderStyle: "dotted",
  borderColor: "#1c8da5",
};

export const ShapeNode = memo(function ShapeNode({
  id,
  data,
  selected,
  selectable,
  draggable,
  width,
  height,
}: NodeProps<Node<NodeData>>) {
  const theme = useRenderedTheme();
  const imageEditable = theme !== "export" && (selectable || draggable);
  const sourceImageUrl = data.imageUrl === IMAGE_UPLOAD_PLACEHOLDER_URL ? "" : (data.imageUrl ?? "");
  const imageUrl =
    data.imageSvgSource && Object.keys(data.imageSvgColors ?? {}).length > 0
      ? svgDataUrl(recolorSvg(data.imageSvgSource, data.imageSvgColors ?? {}))
      : sourceImageUrl;
  const [imageUploadError, setImageUploadError] = useState("");
  const [imageDragActive, setImageDragActive] = useState(false);
  const canvasColor = theme === "dark" ? "#171d20" : "#f7fafb";
  const fill = data.fill;
  const isFreehandHighlighter = data.kind === "freehand" && data.freehandHighlighter === true;
  const border =
    theme === "export" || isFreehandHighlighter ? data.border : renderedColor(data.border, canvasColor, 1.7);
  const textBackground =
    data.kind === "text" || data.kind === "line" || data.kind === "diamond" || data.kind === "freehand"
      ? canvasColor
      : fill;
  const textColor =
    theme === "export" ? data.textColor : renderedColor(data.textColor, textBackground, theme === "dark" ? 7 : 4.5);
  const lineStroke =
    theme === "export" ? (data.lineStroke ?? "#27576B") : renderedColor(data.lineStroke ?? "#27576B", canvasColor, 2.5);
  const freehandPoints = data.freehandPoints ?? [];
  const freehandWidth = Math.max(1, width ?? data.width ?? 100);
  const freehandHeight = Math.max(1, height ?? data.height ?? 100);
  const compactImageUpload = freehandWidth < 220 || freehandHeight < 160;
  const freehandOpacity =
    data.borderOpacity !== undefined
      ? Math.max(0, Math.min(100, data.borderOpacity)) / 100
      : isFreehandHighlighter
        ? 0.36
        : 1;
  const freehandPath =
    data.kind === "freehand" && freehandPoints.length > 0
      ? buildFreehandPathData(
          freehandPoints.map((point) => ({ x: point.x * freehandWidth, y: point.y * freehandHeight })),
          {
            strokeWidth: Math.max(0.5, data.borderWidth),
            style: data.freehandStyle ?? "solid",
            isHighlighter: isFreehandHighlighter,
            last: true,
          },
        )
      : null;
  const editing = useDiagram((s) => s.editingNodeId === id);
  const isSingleSelected = useStore((state) => {
    let count = 0;
    for (const item of state.nodes) {
      if (item.selected) {
        count += 1;
        if (count > 1) {
          return false;
        }
      }
    }
    return count === 1;
  });
  const reactFlow = useReactFlow<Node<NodeData>, Edge<EdgeData>>();
  const updateNodeInternals = useUpdateNodeInternals();
  const lineControlDrag = useRef<LineControlDrag | null>(null);
  const lineControlFrame = useRef<number | null>(null);
  const lineControlPendingPoint = useRef<{ x: number; y: number } | null>(null);
  const connectionLayout = `${data.kind}:${connectionPointCount(data.connectionPoints)}`;
  const previousConnectionLayout = useRef(connectionLayout);
  useEffect(() => {
    if (previousConnectionLayout.current === connectionLayout) {
      return;
    }
    previousConnectionLayout.current = connectionLayout;
    updateNodeInternals(id);
  }, [connectionLayout, id, updateNodeInternals]);
  const updateLabel = (value: string) => {
    const { nodes, edges, setDiagram } = useDiagram.getState();
    const nextNodes = nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, label: value } } : n));
    reactFlow.setNodes(nextNodes);
    setDiagram(nextNodes, edges);
  };
  const uploadImageFile = (file: File) =>
    readImageUpload(
      file,
      (image) => {
        const currentNodes = reactFlow.getNodes();
        const currentNode = currentNodes.find((node) => node.id === id);
        if (!currentNode || currentNode.data.kind !== "image") {
          return;
        }
        const nextNodes = currentNodes.map((node) =>
          node.id === id ? { ...node, data: withUploadedImage(node.data, image) } : node,
        );
        setImageUploadError("");
        useDiagram.getState().snapshot();
        reactFlow.setNodes(nextNodes);
        useDiagram.getState().setDiagram(nextNodes, reactFlow.getEdges());
      },
      setImageUploadError,
    );
  const handleImageDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!Array.from(event.dataTransfer.types).includes("Files")) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
    setImageDragActive(true);
  };
  const handleImageDragLeave = (event: ReactDragEvent<HTMLDivElement>) => {
    const relatedTarget = event.relatedTarget;
    if (isDomNode(relatedTarget) && event.currentTarget.contains(relatedTarget)) {
      return;
    }
    setImageDragActive(false);
  };
  const handleImageDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!Array.from(event.dataTransfer.types).includes("Files")) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    setImageDragActive(false);
    const file = event.dataTransfer.files[0];
    if (file) {
      void uploadImageFile(file);
    }
  };
  const onLineControlPointerDown = (event: ReactPointerEvent<HTMLButtonElement>, control: LineControl) => {
    event.preventDefault();
    event.stopPropagation();
    const currentNodes = reactFlow.getNodes();
    const node = currentNodes.find((item) => item.id === id);
    if (!node || node.data.kind !== "line") {
      return;
    }
    const endpoints = lineEndpoints(node, currentNodes);
    const pointerStart = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: false });
    lineControlDrag.current = { pointerId: event.pointerId, control, pointerStart, ...endpoints };
    useDiagram.getState().snapshot();
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const applyLineControlPoint = (drag: LineControlDrag, point: { x: number; y: number }, commit: boolean) => {
    const currentNodes = reactFlow.getNodes();
    const currentNode = currentNodes.find((item) => item.id === id);
    if (!currentNode) {
      return;
    }
    let nextNode: typeof currentNode;
    if (drag.control === "midpoint") {
      const length = Math.hypot(drag.end.x - drag.start.x, drag.end.y - drag.start.y) || 1;
      const normal = {
        x: -(drag.end.y - drag.start.y) / length,
        y: (drag.end.x - drag.start.x) / length,
      };
      const midpoint = { x: (drag.start.x + drag.end.x) / 2, y: (drag.start.y + drag.end.y) / 2 };
      const bend = (point.x - midpoint.x) * normal.x + (point.y - midpoint.y) * normal.y;
      nextNode = { ...currentNode, data: { ...currentNode.data, lineBend: bend } };
    } else {
      const start = drag.control === "start" ? point : drag.start;
      const end = drag.control === "end" ? point : drag.end;
      nextNode = updateLineEndpoints(currentNode, currentNodes, start, end);
    }
    const nextNodes = currentNodes.map((item) => (item.id === id ? nextNode : item));
    reactFlow.setNodes(nextNodes);
    if (commit) {
      useDiagram.getState().setDiagram(nextNodes, reactFlow.getEdges());
    }
  };
  const onLineControlPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = lineControlDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    lineControlPendingPoint.current = reactFlow.screenToFlowPosition(
      { x: event.clientX, y: event.clientY },
      { snapToGrid: false },
    );
    if (lineControlFrame.current !== null) {
      return;
    }
    lineControlFrame.current = window.requestAnimationFrame(() => {
      lineControlFrame.current = null;
      const activeDrag = lineControlDrag.current;
      const pendingPoint = lineControlPendingPoint.current;
      if (!activeDrag || !pendingPoint) {
        return;
      }
      lineControlPendingPoint.current = null;
      applyLineControlPoint(activeDrag, pendingPoint, false);
    });
  };
  const onLineControlPointerEnd = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = lineControlDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (lineControlFrame.current !== null) {
      window.cancelAnimationFrame(lineControlFrame.current);
      lineControlFrame.current = null;
    }
    const pendingPoint = lineControlPendingPoint.current;
    lineControlPendingPoint.current = null;
    if (pendingPoint) {
      applyLineControlPoint(drag, pendingPoint, true);
    } else {
      useDiagram.getState().setDiagram(reactFlow.getNodes(), reactFlow.getEdges());
    }
    lineControlDrag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };
  const imagePosition = data.imagePosition ?? "center";
  const imageCentered = imagePosition === "center";
  const imageHorizontal = imagePosition === "left" || imagePosition === "right";
  const imageDirection =
    imagePosition === "right"
      ? "row-reverse"
      : imagePosition === "top" || imageCentered
        ? "column"
        : imagePosition === "bottom"
          ? "column-reverse"
          : "row";
  // React Flow's measured dimensions are the source of truth after a resize.
  // Using stale data.width here makes the SVG and its handles drift from the node.
  const lineWidth = Number(width ?? data.width ?? 170);
  const lineHeight = Number(height ?? data.height ?? 32);
  const textAlignItems = data.vertical === "top" ? "flex-start" : data.vertical === "bottom" ? "flex-end" : "center";
  const textJustifyContent = data.align === "left" ? "flex-start" : data.align === "right" ? "flex-end" : "center";
  const labelStyle: React.CSSProperties = {
    whiteSpace: data.wrapMode === "nowrap" ? "nowrap" : "pre-wrap",
    overflowWrap: data.wrapMode === "break-word" ? "anywhere" : "normal",
    lineHeight: data.lineHeight ?? 1.35,
  };
  if (data.kind === "image") {
    Object.assign(labelStyle, {
      display: "flex",
      width: "auto",
      minWidth: 0,
      minHeight: 0,
      alignItems: textAlignItems,
      justifyContent: textJustifyContent,
    });
    if (imageCentered) {
      Object.assign(labelStyle, {
        position: "absolute",
        inset: 0,
        zIndex: 1,
      });
    } else {
      labelStyle.flex = "1 1 auto";
    }
  }
  const lineLabelData = data.kind === "line" ? lineConnectorData(data) : null;
  const lineLabelFillSource = lineLabelData?.labelFill ?? DEFAULT_LABEL_APPEARANCE.labelFill;
  const lineLabelFill = rgba(lineLabelFillSource, lineLabelData?.labelFillOpacity ?? 100);
  const lineLabelBorderSource =
    lineLabelData === null || theme === "export"
      ? (lineLabelData?.labelBorder ?? DEFAULT_LABEL_APPEARANCE.labelBorder)
      : renderedColor(lineLabelData.labelBorder ?? DEFAULT_LABEL_APPEARANCE.labelBorder, canvasColor, 1.7);
  const lineLabelBorder = rgba(lineLabelBorderSource, lineLabelData?.labelBorderOpacity ?? 100);
  const lineLabelAppearance =
    lineLabelData === null
      ? null
      : {
          ...lineLabelData,
          labelFill: lineLabelFill,
          labelBorder: lineLabelBorder,
          labelColor: rgba(
            theme === "export"
              ? (lineLabelData.labelColor ?? DEFAULT_LABEL_APPEARANCE.labelColor)
              : renderedColor(
                  lineLabelData.labelColor ?? DEFAULT_LABEL_APPEARANCE.labelColor,
                  lineLabelFillSource,
                  theme === "dark" ? 7 : 4.5,
                ),
            lineLabelData.labelTextOpacity ?? 100,
          ),
        };
  const nodeSloppiness = data.sloppiness ?? 0;
  const sloppyLineCurve = data.kind === "line" ? lineCurve(data, freehandWidth, freehandHeight) : null;
  const sloppyPaths =
    nodeSloppiness > 0 && data.kind !== "line" && supportsSloppiness(data.kind)
      ? buildSloppyShapePaths({
          id,
          kind: data.kind,
          width: freehandWidth,
          height: freehandHeight,
          radius: data.radius,
          sloppiness: nodeSloppiness === 2 ? 2 : 1,
        })
      : null;
  const sloppyLinePaths =
    nodeSloppiness > 0 && sloppyLineCurve
      ? buildSloppyBezierPaths({
          id,
          points: [sloppyLineCurve.start, sloppyLineCurve.control, sloppyLineCurve.end],
          sloppiness: nodeSloppiness === 2 ? 2 : 1,
        })
      : null;
  const updateNodeData = (patch: Partial<NodeData>) => {
    recordShapeStylePreset(data.kind, patch);
    const nextNodes = reactFlow
      .getNodes()
      .map((item) => (item.id === id ? { ...item, data: { ...item.data, ...patch } } : item));
    useDiagram.getState().snapshot();
    reactFlow.setNodes(nextNodes);
    useDiagram.getState().setDiagram(nextNodes, reactFlow.getEdges());
  };
  const changeShapeKind = (nextKind: ShapeKind) => {
    if (nextKind === data.kind) {
      return;
    }
    const currentNodes = reactFlow.getNodes();
    const current = currentNodes.find((item) => item.id === id);
    if (!current) {
      return;
    }
    const nextRadius =
      nextKind === "rounded" || nextKind === "container"
        ? Math.max(data.radius, 10)
        : nextKind === "rectangle"
          ? Math.min(data.radius, 2)
          : data.radius;
    const diamondSize =
      nextKind === "diamond" ? Math.max(60, Math.ceil(Math.max(freehandWidth, freehandHeight))) : undefined;
    const nextWidth = diamondSize ?? current.data.width;
    const nextHeight = diamondSize ?? current.data.height;
    const nextNodes = currentNodes.map((item) => {
      if (item.id !== id) {
        return item;
      }
      const nextData: NodeData = { ...item.data, kind: nextKind, radius: nextRadius };
      if (nextKind === "container") {
        nextData.layout = nextData.layout ?? "grid";
      }
      if (diamondSize !== undefined) {
        nextData.width = nextWidth;
        nextData.height = nextHeight;
      }
      const nextStyle =
        diamondSize !== undefined ? { ...item.style, width: diamondSize, height: diamondSize } : item.style;
      const updated: Node<NodeData> = {
        ...item,
        zIndex: nextKind === "container" ? 0 : 2,
        data: nextData,
      };
      if (nextStyle) {
        updated.style = nextStyle;
      }
      return updated;
    });
    useDiagram.getState().snapshot();
    reactFlow.setNodes(nextNodes);
    useDiagram.getState().setDiagram(nextNodes, reactFlow.getEdges());
  };
  const duplicateShape = () => {
    const currentNodes = reactFlow.getNodes();
    const current = currentNodes.find((item) => item.id === id);
    if (!current) {
      return;
    }
    const cloneId = `${current.data.kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const clone: Node<NodeData> = {
      ...current,
      id: cloneId,
      selected: true,
      position: { x: current.position.x + 24, y: current.position.y + 24 },
      data: { ...current.data },
    };
    if (current.style) {
      clone.style = { ...current.style };
    }
    const nextNodes = [...currentNodes.map((item) => ({ ...item, selected: false })), clone];
    useDiagram.getState().snapshot();
    reactFlow.setNodes(nextNodes);
    useDiagram.getState().setDiagram(nextNodes, reactFlow.getEdges());
  };
  const deleteShape = () => {
    const currentNodes = reactFlow.getNodes();
    const currentEdges = reactFlow.getEdges();
    const removedIds = new Set<string>([id]);
    let added = true;
    while (added) {
      added = false;
      for (const item of currentNodes) {
        if (item.parentId && removedIds.has(item.parentId) && !removedIds.has(item.id)) {
          removedIds.add(item.id);
          added = true;
        }
      }
    }
    const nextNodes = currentNodes.filter((item) => !removedIds.has(item.id));
    const nextEdges = currentEdges.filter((edge) => !removedIds.has(edge.source) && !removedIds.has(edge.target));
    useDiagram.getState().snapshot();
    reactFlow.setNodes(nextNodes);
    reactFlow.setEdges(nextEdges);
    useDiagram.getState().setDiagram(nextNodes, nextEdges);
  };
  const handleResizeEnd: OnResizeEnd = (_, params) => {
    const currentNodes = reactFlow.getNodes();
    const node = currentNodes.find((item) => item.id === id);
    if (!node) {
      return;
    }
    const width =
      node.data.kind === "diamond"
        ? Math.max(
            60,
            Math.ceil(
              Math.abs(params.width - Number(node.style?.width ?? node.data.width ?? 120)) >=
                Math.abs(params.height - Number(node.style?.height ?? node.data.height ?? 120))
                ? params.width
                : params.height,
            ),
          )
        : Math.ceil(params.width);
    const height = node.data.kind === "diamond" ? width : Math.ceil(params.height);
    const nextNodes = currentNodes.map((item) =>
      item.id === id
        ? { ...item, style: { ...item.style, width, height }, data: { ...item.data, width, height } }
        : item,
    );
    useDiagram.getState().snapshot();
    reactFlow.setNodes(nextNodes);
    useDiagram.getState().setDiagram(nextNodes, reactFlow.getEdges());
  };
  return (
    <div
      className={String.raw`diagram-node relative isolate flex [height:100%] [width:100%] items-center justify-center overflow-visible [line-height:1.35] [&.diamond]:bg-transparent [&.diamond]:[border:0] [&.diamond]:[clip-path:none] [&.diamond_.react-flow\_\_handle]:[z-index:2] [&.is-selected_.react-flow\_\_handle]:opacity-0 [&.is-selected:hover_.react-flow\_\_handle]:opacity-0 [&.line]:min-h-6 [&.line]:min-w-15 [&.line]:overflow-visible [&.line.is-selected]:[box-shadow:none] [&.text]:overflow-visible [&:not(.is-selected):hover_.react-flow\_\_handle]:opacity-100 [.canvas-stage.exporting_&_.react-flow\_\_resize-control]:hidden ${data.kind} ${data.kind === "image" ? "image-node gap-2.5" : ""} ${selected ? "is-selected" : ""}`}
      style={{
        background:
          sloppyPaths !== null ||
          data.kind === "text" ||
          data.kind === "line" ||
          data.kind === "diamond" ||
          data.kind === "freehand"
            ? "transparent"
            : rgba(fill, data.fillOpacity),
        borderColor: rgba(border, data.borderOpacity),
        borderWidth:
          sloppyPaths !== null ||
          data.kind === "text" ||
          data.kind === "container" ||
          data.kind === "line" ||
          data.kind === "diamond" ||
          data.kind === "freehand"
            ? 0
            : data.borderWidth,
        borderStyle: data.borderStyle,
        borderRadius: data.kind === "ellipse" ? "50%" : data.radius,
        color: rgba(textColor, data.textOpacity),
        fontFamily: data.fontFamily,
        fontSize: data.fontSize,
        fontWeight: data.fontWeight,
        textAlign: data.align,
        flexDirection: data.kind === "image" ? imageDirection : "column",
        alignItems:
          data.kind === "image"
            ? imageCentered
              ? "center"
              : "stretch"
            : data.align === "left"
              ? "flex-start"
              : data.align === "right"
                ? "flex-end"
                : "center",
        justifyContent:
          data.kind === "image"
            ? imageCentered
              ? "center"
              : "initial"
            : data.vertical === "top"
              ? "flex-start"
              : data.vertical === "bottom"
                ? "flex-end"
                : "center",
        lineHeight: data.lineHeight ?? 1.35,
        padding:
          data.kind === "line" || data.kind === "freehand"
            ? 0
            : `${data.labelPadding ?? data.paddingY ?? data.padding}px ${data.labelPadding ?? data.paddingX ?? data.padding}px`,
        overflow: data.kind === "container" && data.clipContent ? "hidden" : "visible",
      }}
      onPointerMoveCapture={data.kind === "line" ? onLineControlPointerMove : undefined}
      onPointerUpCapture={data.kind === "line" ? onLineControlPointerEnd : undefined}
      onPointerCancelCapture={data.kind === "line" ? onLineControlPointerEnd : undefined}
    >
      {data.kind === "freehand" && freehandPath && freehandPath.d && (
        <svg
          className="[pointer-events:none] absolute [inset:0] [z-index:1] [height:100%] [width:100%] overflow-visible"
          viewBox={`0 0 ${freehandWidth} ${freehandHeight}`}
          aria-hidden="true"
        >
          {freehandPath.mode === "fill" ? (
            <path d={freehandPath.d} fill={border} fillOpacity={freehandOpacity} />
          ) : (
            <path
              d={freehandPath.d}
              fill="none"
              stroke={border}
              strokeOpacity={freehandOpacity}
              strokeWidth={freehandPath.strokeWidth}
              strokeDasharray={freehandPath.strokeDasharray}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </svg>
      )}
      {data.kind === "line" && (
        <div
          className="line-face pointer-events-none absolute inset-0 z-0 h-full w-full overflow-visible [&_.react-flow\_\_handle]:pointer-events-none"
          style={{ transform: `rotate(${data.lineAngle ?? 0}deg)` }}
          onPointerMoveCapture={onLineControlPointerMove}
          onPointerUpCapture={onLineControlPointerEnd}
          onPointerCancelCapture={onLineControlPointerEnd}
        >
          {(() => {
            const curve = lineCurve(data, lineWidth, lineHeight);
            const markerId = `line-arrow-${id}`;
            const curvePath = `M ${curve.start.x} ${curve.start.y} Q ${curve.control.x} ${curve.control.y} ${curve.end.x} ${curve.end.y}`;
            const strokePaths = sloppyLinePaths ?? [curvePath];
            return (
              <svg
                className="pointer-events-auto absolute inset-0 h-full w-full overflow-visible"
                viewBox={`0 0 ${curve.width} ${curve.height}`}
              >
                <defs>
                  <marker
                    id={markerId}
                    markerWidth="10"
                    markerHeight="10"
                    refX="8"
                    refY="5"
                    orient="auto"
                    markerUnits="strokeWidth"
                  >
                    <path d="M 0 0 L 10 5 L 0 10 z" fill={lineStroke} />
                  </marker>
                  <marker
                    id={`${markerId}-start`}
                    markerWidth="10"
                    markerHeight="10"
                    refX="2"
                    refY="5"
                    orient="auto-start-reverse"
                    markerUnits="strokeWidth"
                  >
                    <path d="M 0 0 L 10 5 L 0 10 z" fill={lineStroke} />
                  </marker>
                </defs>
                {strokePaths.map((path, passIndex) => (
                  <path
                    key={passIndex}
                    d={path}
                    fill="none"
                    stroke={lineStroke}
                    strokeWidth={(data.lineWidth ?? 1.5) * (sloppyLinePaths && passIndex === 1 ? 0.85 : 1)}
                    strokeOpacity={sloppyLinePaths && passIndex === 1 ? 0.82 : 1}
                    strokeDasharray={data.lineDashed ? `${data.lineDash ?? 6} ${data.lineGap ?? 5}` : undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    markerEnd={data.lineArrow !== "none" ? `url(#${markerId})` : undefined}
                    markerStart={data.lineArrow === "double" ? `url(#${markerId}-start)` : undefined}
                    pointerEvents="none"
                  />
                ))}
                <path
                  d={`M ${curve.start.x} ${curve.start.y} Q ${curve.control.x} ${curve.control.y} ${curve.end.x} ${curve.end.y}`}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={Math.max(12, Number(data.lineWidth ?? 1.5) + 8)}
                  strokeLinecap="round"
                  pointerEvents="stroke"
                />
              </svg>
            );
          })()}
          <Handle type="target" position={Position.Left} id="start" />
          <Handle type="source" position={Position.Right} id="end" />
        </div>
      )}
      {data.kind === "line" && data.label && lineLabelAppearance && (
        <div
          className="node-copy max-w-[90%] [box-shadow:0_1px_3px_rgb(34_76_87_/_8%)] [.diagram-node_&]:w-full [.diagram-node_&]:[overflow-wrap:anywhere] [.diagram-node_&]:outline-none [.diagram-node.diamond_&]:relative [.diagram-node.diamond_&]:z-[1] [.diagram-node.line_&]:relative [.diagram-node.line_&]:z-[1] [.diagram-node.line_&]:box-border [.diagram-node.line_&]:w-[max-content] [.image-node_&]:overflow-auto [.presentation-flow_&]:pointer-events-none"
          style={
            data.kind === "line"
              ? {
                  ...labelSurfaceStyle(lineLabelAppearance),
                  position: "absolute",
                  left: lineLabelPoint(data, lineWidth, lineHeight).x,
                  top: lineLabelPoint(data, lineWidth, lineHeight).y,
                  transform: "translate(-50%, -50%)",
                }
              : labelSurfaceStyle(lineLabelAppearance)
          }
        >
          <LabelShapeArtwork {...lineLabelAppearance} />
          <NodeLabelEditor
            value={data.label}
            html={data.lineLabelHtml ?? false}
            editing={editing}
            label={`Label for ${data.kind}`}
            className="max-w-full [.diagram-node.line_&]:relative [.diagram-node.line_&]:z-[1] [.diagram-node.line_&]:w-[max-content]"
            style={labelTextStyle(lineLabelAppearance)}
            onCommit={(value) => {
              useDiagram.getState().snapshot();
              updateLabel(value);
              useDiagram.getState().setEditingNodeId(null);
            }}
            onCancel={() => useDiagram.getState().setEditingNodeId(null)}
          />
        </div>
      )}
      {data.kind === "line" &&
        selected &&
        (["start", "midpoint", "end"] as const).map((control) => (
          <button
            key={control}
            type="button"
            className="nodrag nopan pointer-events-auto absolute z-[20] h-4.5 w-4.5 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded-full border-2 border-ui-teal-730 bg-white p-0 shadow-[0_1px_3px_rgba(27,_89,_103,_0.2)] active:cursor-grabbing dark:border-ui-teal-640 dark:bg-ui-slate-310"
            style={(() => {
              const t = control === "start" ? 0 : control === "end" ? 1 : 0.5;
              const point = linePositionPoint(data, lineWidth, lineHeight, t);
              return { left: point.x, top: point.y };
            })()}
            aria-label={`Move line ${control} point`}
            onMouseDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onPointerDown={(event) => onLineControlPointerDown(event, control)}
            onPointerMove={onLineControlPointerMove}
            onPointerUp={onLineControlPointerEnd}
            onPointerCancel={onLineControlPointerEnd}
            onClick={(event) => event.stopPropagation()}
          />
        ))}
      {sloppyPaths && (
        <svg
          className="[pointer-events:none] absolute [inset:0] [z-index:-1] [height:100%] [width:100%] overflow-visible"
          viewBox={`0 0 ${freehandWidth} ${freehandHeight}`}
          aria-hidden="true"
        >
          {fill !== "transparent" && <path d={sloppyPaths.fillPath} fill={rgba(fill, data.fillOpacity)} />}
          {data.borderWidth > 0 &&
            sloppyPaths.strokePaths.map((d, passIndex) => (
              <path
                key={passIndex}
                d={d}
                fill="none"
                stroke={rgba(border, data.borderOpacity)}
                strokeWidth={Math.max(1, data.borderWidth * (passIndex === 0 ? 1 : 0.85))}
                strokeOpacity={passIndex === 0 ? 1 : 0.82}
                strokeDasharray={
                  data.borderStyle === "dashed" ? `${data.dashLength ?? 8} ${data.dashGap ?? 5}` : undefined
                }
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
        </svg>
      )}
      {data.kind === "diamond" && !sloppyPaths && (
        <svg
          className="[pointer-events:none] absolute [inset:0] [z-index:0] [height:100%] [width:100%] overflow-visible"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polygon
            points="50,1 99,50 50,99 1,50"
            fill={rgba(fill, data.fillOpacity)}
            stroke={rgba(border, data.borderOpacity)}
            strokeWidth={Math.max(1, data.borderWidth * 2)}
            strokeDasharray={data.borderStyle === "dashed" ? `${data.dashLength ?? 8} ${data.dashGap ?? 5}` : undefined}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
      {data.kind === "container" && !sloppyPaths && data.borderWidth > 0 && (
        <svg
          className="[pointer-events:none] absolute [inset:0] overflow-visible"
          aria-hidden="true"
          width="100%"
          height="100%"
          preserveAspectRatio="none"
        >
          <rect
            x={data.borderWidth / 2}
            y={data.borderWidth / 2}
            width="100%"
            height="100%"
            rx={data.radius}
            fill="none"
            stroke={rgba(border, data.borderOpacity)}
            strokeWidth={data.borderWidth}
            strokeDasharray={data.borderStyle === "dashed" ? `${data.dashLength ?? 8} ${data.dashGap ?? 5}` : undefined}
          />
        </svg>
      )}
      {data.kind === "image" && (Boolean(imageUrl) || !data.label.trim()) && (
        <div
          className={`image-media relative [min-height:0] [min-width:0] [&_img]:block [&_img]:h-full [&_img]:w-full [&_img]:select-none overflow-hidden${imageDragActive ? " is-drag-active shadow-[inset_0_0_0_3px_rgb(49_149_166_/_18%)]" : ""}${compactImageUpload && !imageUrl ? " grid place-items-center" : ""}`}
          style={{
            flex: `0 0 ${data.imageSize ?? 100}%`,
            width: imageCentered ? `${data.imageSize ?? 100}%` : undefined,
            minWidth: imageHorizontal ? 0 : undefined,
            minHeight: imageHorizontal ? undefined : 0,
            borderRadius: data.imageRadius ?? 4,
          }}
          onDragOver={imageEditable ? handleImageDragOver : undefined}
          onDragLeave={imageEditable ? handleImageDragLeave : undefined}
          onDrop={imageEditable ? handleImageDrop : undefined}
        >
          {imageUrl ? (
            <img
              src={imageUrl}
              alt={data.label}
              draggable={false}
              style={{
                objectFit: data.imageFit ?? "contain",
                opacity: (data.imageOpacity ?? 100) / 100,
                borderRadius: data.imageRadius ?? 4,
              }}
            />
          ) : !imageEditable ? (
            <span className="box-border grid h-full min-h-15 w-full place-items-center rounded-[max(8px,_var(--ui-radius))] p-3 text-center text-ui-13 font-semibold text-[#648087] [background:rgb(237_247_248_/_70%)] [border:1px_dashed_#b5cdd1]">
              No Image is Uploaded
            </span>
          ) : (
            <ImageUploadArea
              compact={compactImageUpload}
              error={imageUploadError}
              onUpload={(file) => void uploadImageFile(file)}
            />
          )}
          {imageDragActive && imageUrl && (
            <div
              className="pointer-events-none absolute inset-[5px] z-[2] grid [align-content:center] [justify-items:center] gap-2 rounded-[max(8px,_var(--ui-radius))] text-ui-12 text-ui-teal-840 [background:rgb(229_247_248_/_92%)] [border:2px_dashed_var(--color-ui-teal-700)]"
              aria-hidden="true"
            >
              <ImagePlus size={24} />
              <strong>Drop to replace image</strong>
            </div>
          )}
          {imageUploadError && imageUrl && (
            <span
              className="absolute right-2 bottom-[7px] left-2 z-[3] rounded-[6px] p-[5px_7px] text-center text-ui-9 leading-[1.35] text-ui-rose-130 [background:rgb(255_246_246_/_96%)] [border:1px_solid_var(--color-ui-rose-60)]"
              role="alert"
            >
              {imageUploadError}
            </span>
          )}
        </div>
      )}
      {selected && isSingleSelected && data.kind !== "line" && data.kind !== "freehand" && theme !== "export" && (
        <>
          <ShapeQuickToolbar
            data={data}
            onApplyTheme={(selectedTheme) =>
              updateNodeData({
                fill: selectedTheme.fill,
                border: selectedTheme.border,
                textColor: selectedTheme.text,
              })
            }
            onChangeShape={changeShapeKind}
            onChangeImage={(file) => void uploadImageFile(file)}
            onUpdate={updateNodeData}
          />
          <ShapeBottomActions onDuplicate={duplicateShape} onDelete={deleteShape} />
        </>
      )}
      {selected && isSingleSelected && data.kind === "line" && theme !== "export" && (
        <div
          className="nodrag nopan nowheel absolute bottom-[calc(100%+10px)] left-0 z-30 [.canvas-stage.exporting_&]:hidden"
          role="toolbar"
          aria-label="Quick line styles"
        >
          <SloppinessQuickControl
            value={data.sloppiness ?? 0}
            onChange={(sloppiness) => updateNodeData({ sloppiness })}
          />
        </div>
      )}
      {selected && data.kind !== "line" && (
        <>
          {RESIZE_LINE_POSITIONS.map((position) => (
            <NodeResizeControl
              key={`line-${position}`}
              position={position}
              variant={ResizeControlVariant.Line}
              minWidth={60}
              minHeight={32}
              color="#1c8da5"
              style={RESIZE_LINE_STYLE}
              onResizeEnd={handleResizeEnd}
            />
          ))}
          {RESIZE_HANDLE_POSITIONS.map((position) => (
            <NodeResizeControl
              key={`handle-${position}`}
              position={position}
              variant={ResizeControlVariant.Handle}
              minWidth={60}
              minHeight={32}
              color="#1c8da5"
              style={RESIZE_HANDLE_STYLE}
              onResizeEnd={handleResizeEnd}
            />
          ))}
        </>
      )}
      {data.kind !== "line" &&
        data.kind !== "freehand" &&
        data.kind !== "text" &&
        connectionPointsFor(data.kind, data.connectionPoints).map((point) => (
          <Fragment key={point.id}>
            <Handle
              type="target"
              position={connectionSidePosition(point.side)}
              id={`${point.id}-target`}
              style={connectionPointStyle(point)}
            />
            <Handle
              type="source"
              position={connectionSidePosition(point.side)}
              id={point.id}
              style={connectionPointStyle(point)}
            />
          </Fragment>
        ))}
      {data.kind !== "line" && data.kind !== "freehand" && !(data.kind === "image" && !data.label.trim()) && (
        <NodeLabelEditor
          value={data.label}
          html={data.html}
          editing={editing}
          label={`Label for ${data.kind}`}
          className="node-copy [.diagram-node_&]:w-full [.diagram-node_&]:[overflow-wrap:anywhere] [.diagram-node_&]:outline-none [.diagram-node.diamond_&]:relative [.diagram-node.diamond_&]:z-[1] [.image-node_&]:overflow-auto [.presentation-flow_&]:pointer-events-none"
          style={labelStyle}
          onCommit={(value) => {
            useDiagram.getState().snapshot();
            updateLabel(value);
            useDiagram.getState().setEditingNodeId(null);
          }}
          onCancel={() => useDiagram.getState().setEditingNodeId(null)}
        />
      )}
    </div>
  );
});

export const SmartEdge = memo(function SmartEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
}: EdgeProps<Edge<EdgeData>>) {
  const reactFlow = useReactFlow<Node<NodeData>, Edge<EdgeData>>();
  const theme = useRenderedTheme();
  const canvasColor = theme === "dark" ? "#171d20" : "#f7fafb";
  const stroke =
    theme === "export" ? (data?.stroke ?? "#27576b") : renderedColor(data?.stroke ?? "#27576b", canvasColor, 2.5);
  const labelFillSource = data?.labelFill ?? "#ffffff";
  const labelFill = rgba(labelFillSource, data?.labelFillOpacity ?? 100);
  const labelBorder = rgba(
    theme === "export"
      ? (data?.labelBorder ?? "#c9d9dd")
      : renderedColor(data?.labelBorder ?? "#c9d9dd", canvasColor, 1.7),
    data?.labelBorderOpacity ?? 100,
  );
  const labelText = rgba(
    theme === "export"
      ? (data?.labelColor ?? "#42606b")
      : renderedColor(data?.labelColor ?? "#42606b", labelFillSource, theme === "dark" ? 7 : 4.5),
    data?.labelTextOpacity ?? 100,
  );
  const labelAppearance = {
    ...(data ?? {}),
    labelFill,
    labelBorder,
    labelColor: labelText,
  };
  const updateSloppiness = (sloppiness: NonNullable<EdgeData["sloppiness"]>) => {
    const nodes = reactFlow.getNodes();
    const edges = reactFlow
      .getEdges()
      .map((edge) =>
        edge.id === id ? { ...edge, data: { ...required(edge.data, "Missing edge data"), sloppiness } } : edge,
      );
    useDiagram.getState().snapshot();
    reactFlow.setEdges(edges);
    useDiagram.getState().setDiagram(nodes, edges);
  };

  const sourceOutward = outward(sourcePosition);
  const targetOutward = outward(targetPosition);
  const arrowTipGap = 0;
  const lineSource = { x: sourceX, y: sourceY };
  const lineTarget = { x: targetX + targetOutward.x * arrowTipGap, y: targetY + targetOutward.y * arrowTipGap };
  const midX = lineSource.x + (lineTarget.x - lineSource.x) / 2;
  const curveDistance = Math.max(
    56,
    Math.min(150, Math.hypot(lineTarget.x - lineSource.x, lineTarget.y - lineSource.y) * 0.34),
  );
  const controlOne = {
    x: lineSource.x + sourceOutward.x * curveDistance,
    y: lineSource.y + sourceOutward.y * curveDistance,
  };
  const controlTwo = {
    x: lineTarget.x + targetOutward.x * curveDistance,
    y: lineTarget.y + targetOutward.y * curveDistance,
  };
  const verticalSource = [Position.Top, Position.Bottom].includes(sourcePosition);
  const verticalTarget = [Position.Top, Position.Bottom].includes(targetPosition);
  const midY = lineSource.y + (lineTarget.y - lineSource.y) / 2;
  const orthogonalPoints =
    verticalSource !== verticalTarget
      ? verticalSource
        ? [lineSource, { x: lineSource.x, y: lineTarget.y }, lineTarget]
        : [lineSource, { x: lineTarget.x, y: lineSource.y }, lineTarget]
      : verticalTarget
        ? [lineSource, { x: lineSource.x, y: midY }, { x: lineTarget.x, y: midY }, lineTarget]
        : [lineSource, { x: midX, y: lineSource.y }, { x: midX, y: lineTarget.y }, lineTarget];
  const explicitWaypoints = data?.waypoints?.length ? data.waypoints : undefined;
  const routePoints = explicitWaypoints
    ? [lineSource, ...explicitWaypoints, lineTarget]
    : data?.route === "orthogonal"
      ? orthogonalPoints
      : data?.route === "free"
        ? Array.from({ length: 33 }, (_, index) => {
            const t = index / 32;
            const inverse = 1 - t;
            return {
              x:
                inverse ** 3 * lineSource.x +
                3 * inverse ** 2 * t * controlOne.x +
                3 * inverse * t ** 2 * controlTwo.x +
                t ** 3 * lineTarget.x,
              y:
                inverse ** 3 * lineSource.y +
                3 * inverse ** 2 * t * controlOne.y +
                3 * inverse * t ** 2 * controlTwo.y +
                t ** 3 * lineTarget.y,
            };
          })
        : [lineSource, lineTarget];
  const path =
    explicitWaypoints || data?.route === "orthogonal"
      ? routePoints.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ")
      : data?.route === "free"
        ? `M ${lineSource.x} ${lineSource.y} C ${controlOne.x} ${controlOne.y}, ${controlTwo.x} ${controlTwo.y}, ${lineTarget.x} ${lineTarget.y}`
        : `M ${lineSource.x} ${lineSource.y} L ${lineTarget.x} ${lineTarget.y}`;
  const sloppyPaths =
    data?.sloppiness && data.sloppiness > 0
      ? data.route === "free" && !explicitWaypoints
        ? buildSloppyBezierPaths({
            id,
            points: [lineSource, controlOne, controlTwo, lineTarget],
            sloppiness: data.sloppiness === 2 ? 2 : 1,
          })
        : buildSloppyPolylinePaths({
            id,
            points: routePoints,
            sloppiness: data.sloppiness === 2 ? 2 : 1,
          })
      : null;
  const segments = routePoints.slice(1).map((end, index) => {
    const start = routePoints[index] ?? lineSource;
    return { start, end, length: Math.hypot(end.x - start.x, end.y - start.y) };
  });
  const totalLength = segments.reduce((total, segment) => total + segment.length, 0);
  let remaining = totalLength * Math.max(0, Math.min(1, data?.labelPosition ?? 0.5));
  const lastSegment = segments.at(-1);
  let labelSegment = lastSegment;
  for (const segment of segments) {
    labelSegment = segment;
    if (!(remaining > segment.length) || segment === lastSegment) {
      break;
    }
    remaining -= segment.length;
  }
  const segmentLength = labelSegment?.length || 1;
  const segmentStart = labelSegment?.start ?? lineSource;
  const segmentEnd = labelSegment?.end ?? lineTarget;
  const labelFraction = remaining / segmentLength;
  const labelOffset = data?.labelOffset ?? { x: 0, y: 0 };
  const labelX = segmentStart.x + (segmentEnd.x - segmentStart.x) * labelFraction + labelOffset.x;
  const labelY = segmentStart.y + (segmentEnd.y - segmentStart.y) * labelFraction + labelOffset.y;
  const firstPoint = routePoints[1] ?? lineTarget;
  const lastPoint = routePoints.at(-2) ?? lineSource;
  const endAngle = (Math.atan2(lineTarget.y - lastPoint.y, lineTarget.x - lastPoint.x) * 180) / Math.PI;
  const startAngle = (Math.atan2(firstPoint.y - lineSource.y, firstPoint.x - lineSource.x) * 180) / Math.PI;
  const labelAngle =
    data?.labelDirection === "vertical"
      ? 90
      : data?.labelDirection === "along"
        ? (Math.atan2(segmentEnd.y - segmentStart.y, segmentEnd.x - segmentStart.x) * 180) / Math.PI
        : 0;
  return (
    <>
      {sloppyPaths ? (
        sloppyPaths.map((sloppyPath, passIndex) => (
          <path
            key={passIndex}
            d={sloppyPath}
            fill="none"
            stroke={stroke}
            strokeWidth={(data?.width ?? 1) * (passIndex === 0 ? 1 : 0.85)}
            strokeOpacity={passIndex === 0 ? 1 : 0.82}
            strokeDasharray={data?.dashed ? `${data.dash} ${data.gap}` : undefined}
            strokeLinecap="round"
            strokeLinejoin="round"
            pointerEvents="none"
          />
        ))
      ) : (
        <BaseEdge
          id={id}
          path={path}
          style={{
            stroke,
            strokeWidth: data?.width,
            strokeDasharray: data?.dashed ? `${data.dash} ${data.gap}` : undefined,
          }}
        />
      )}
      <path
        d={path}
        fill="none"
        stroke="transparent"
        strokeWidth={16}
        className="edge-hit-area [pointer-events:stroke]"
      />
      {selected && theme !== "export" && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan nowheel absolute z-[1001] [.canvas-stage.exporting_&]:hidden"
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY - 30}px)`,
              pointerEvents: "all",
            }}
            role="toolbar"
            aria-label="Quick connector styles"
          >
            <SloppinessQuickControl value={data?.sloppiness ?? 0} onChange={updateSloppiness} />
          </div>
        </EdgeLabelRenderer>
      )}
      {data?.arrow !== "none" && (
        <polygon
          className="[pointer-events:none]"
          points="0,0 -10,-5 -10,5"
          transform={`translate(${lineTarget.x} ${lineTarget.y}) rotate(${endAngle})`}
          fill={stroke}
          stroke={stroke}
          strokeWidth="1"
        />
      )}
      {data?.arrow === "double" && (
        <polygon
          className="[pointer-events:none]"
          points="0,0 -10,-5 -10,5"
          transform={`translate(${lineSource.x} ${lineSource.y}) rotate(${startAngle + 180})`}
          fill={stroke}
          stroke={stroke}
          strokeWidth="1"
        />
      )}
      {data?.label && (
        <EdgeLabelRenderer>
          <button
            type="button"
            className="edge-label nodrag nopan [pointer-events:all] absolute z-[1001] box-border [display:inline-block] h-auto min-h-auto w-[max-content] max-w-[none] overflow-visible bg-white p-[3px_6px] text-center [overflow-wrap:normal] whitespace-pre-wrap text-[#42606b] [border:1px_solid_var(--color-ui-teal-490)] [font:var(--text-ui-10)_'Google_Sans',_monospace]"
            data-edge-id={id}
            style={{
              ...labelSurfaceStyle(labelAppearance),
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px) rotate(${labelAngle}deg)`,
            }}
            onDoubleClick={() => {
              const label = prompt("Connector label", data.label);
              if (label !== null) {
                const { nodes, edges, setDiagram } = useDiagram.getState();
                setDiagram(
                  nodes,
                  edges.map((e) =>
                    e.id === id ? { ...e, data: { ...required(e.data, "Missing edge data"), label } } : e,
                  ),
                );
              }
            }}
          >
            <LabelShapeArtwork {...labelAppearance} />
            <span style={labelTextStyle(labelAppearance)}>
              {data.labelHtml ? <RichLabel html={data.label} /> : data.label}
            </span>
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
