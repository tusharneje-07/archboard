import type { Edge, EdgeProps, Node, NodeProps } from "@xyflow/react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  Handle,
  NodeResizer,
  Position,
  useReactFlow,
  useUpdateNodeInternals,
} from "@xyflow/react";
import { ImagePlus } from "lucide-react";
import { Fragment, memo, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { DragEvent as ReactDragEvent } from "react";

import { RichLabel } from "../../components/richText";
import { Button } from "../../components/ui/Button";
import { Textarea } from "../../components/ui/Textarea";
import { isDomNode } from "../../lib/dom";
import { useDiagram } from "../projects/projectStorage";
import { renderedColor, useRenderedTheme } from "../themes/renderedColors";
import {
  absoluteNodePosition,
  connectionPointCount,
  connectionPointStyle,
  connectionPointsFor,
  IMAGE_UPLOAD_PLACEHOLDER_URL,
} from "./editorModel";
import { imageUploadFromFile, withUploadedImage } from "./imageUpload";
import { ImageUploadArea } from "./ImageUploadArea";
import { LabelShapeArtwork } from "./LabelShapeArtwork";
import { DEFAULT_LABEL_APPEARANCE, labelSurfaceStyle, labelTextStyle } from "./labelShapes";
import { lineConnectorData } from "./lineData";
import type { ConnectionSide, EdgeData, NodeData } from "./types";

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
    data: { ...node.data, width, height, lineAngle: angle },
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
    <Textarea
      ref={input}
      className={`${className} label-editor-input nodrag nopan nowheel [box-sizing:border-box] block [min-height:1.4em] [width:100%] [cursor:text] [resize:none] [padding:0] [text-align:inherit] [overflow-wrap:anywhere] whitespace-pre-wrap [color:inherit] [outline:0] [background:transparent] [border:0] [font:inherit] focus:[outline:2px_solid_rgb(28_141_165_/_70%)] focus:[outline-offset:2px]`}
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
      <div className={`${className} label-editor-display [min-width:0]`} style={style}>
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

export const ShapeNode = memo(function ShapeNode({
  id,
  data,
  selected,
  selectable,
  draggable,
}: NodeProps<Node<NodeData>>) {
  const theme = useRenderedTheme();
  const imageEditable = theme !== "export" && (selectable || draggable);
  const imageUrl = data.imageUrl === IMAGE_UPLOAD_PLACEHOLDER_URL ? "" : (data.imageUrl ?? "");
  const [imageUploadError, setImageUploadError] = useState("");
  const [imageDragActive, setImageDragActive] = useState(false);
  const canvasColor = theme === "dark" ? "#171d20" : "#f7fafb";
  const fill = data.fill;
  const border = theme === "export" ? data.border : renderedColor(data.border, canvasColor, 1.7);
  const textBackground =
    data.kind === "text" || data.kind === "line" || data.kind === "diamond" || data.kind === "freehand"
      ? canvasColor
      : fill;
  const textColor =
    theme === "export" ? data.textColor : renderedColor(data.textColor, textBackground, theme === "dark" ? 7 : 4.5);
  const lineStroke =
    theme === "export" ? (data.lineStroke ?? "#27576B") : renderedColor(data.lineStroke ?? "#27576B", canvasColor, 2.5);
  const freehandPoints = data.freehandPoints ?? [];
  const freehandStrokeDash =
    data.freehandStyle === "dotted"
      ? `${Math.max(1, data.borderWidth)} ${Math.max(2, data.borderWidth * 2.2)}`
      : data.freehandStyle === "dashed"
        ? `${Math.max(5, data.borderWidth * 4)} ${Math.max(4, data.borderWidth * 3)}`
        : undefined;
  const editing = useDiagram((s) => s.editingNodeId === id);
  const reactFlow = useReactFlow<Node<NodeData>, Edge<EdgeData>>();
  const updateNodeInternals = useUpdateNodeInternals();
  const lineControlDrag = useRef<LineControlDrag | null>(null);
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
  const uploadImageFile = async (file: File) => {
    const result = await imageUploadFromFile(file);
    if (!result.ok) {
      setImageUploadError(result.error);
      return;
    }
    const currentNodes = reactFlow.getNodes();
    const currentNode = currentNodes.find((node) => node.id === id);
    if (!currentNode || currentNode.data.kind !== "image") {
      return;
    }
    const nextNodes = currentNodes.map((node) =>
      node.id === id ? { ...node, data: withUploadedImage(node.data, result.image) } : node,
    );
    setImageUploadError("");
    useDiagram.getState().snapshot();
    reactFlow.setNodes(nextNodes);
    useDiagram.getState().setDiagram(nextNodes, reactFlow.getEdges());
  };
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
    const pointerStart = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    lineControlDrag.current = { pointerId: event.pointerId, control, pointerStart, ...endpoints };
    useDiagram.getState().snapshot();
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onLineControlPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = lineControlDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const point = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const delta = { x: point.x - drag.pointerStart.x, y: point.y - drag.pointerStart.y };
    const start =
      drag.control === "start"
        ? point
        : drag.control === "midpoint"
          ? { x: drag.start.x + delta.x, y: drag.start.y + delta.y }
          : drag.start;
    const end =
      drag.control === "end"
        ? point
        : drag.control === "midpoint"
          ? { x: drag.end.x + delta.x, y: drag.end.y + delta.y }
          : drag.end;
    const currentNodes = reactFlow.getNodes();
    const currentNode = currentNodes.find((item) => item.id === id);
    if (!currentNode) {
      return;
    }
    const nextNode = updateLineEndpoints(currentNode, currentNodes, start, end);
    const nextNodes = currentNodes.map((item) => (item.id === id ? nextNode : item));
    reactFlow.setNodes(nextNodes);
    useDiagram.getState().setDiagram(nextNodes, reactFlow.getEdges());
  };
  const onLineControlPointerEnd = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (lineControlDrag.current?.pointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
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
  const lineWidth = Number(data.width ?? 170);
  const lineArrowSize = 12;
  const lineStart = data.lineArrow === "double" ? lineArrowSize : 0;
  const lineEnd = data.lineArrow === "none" ? lineWidth : lineWidth - lineArrowSize;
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
      flex: "1 1 auto",
      width: "auto",
      minWidth: 0,
      minHeight: 0,
      alignItems: textAlignItems,
      justifyContent: textJustifyContent,
    });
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
  return (
    <div
      className={`diagram-node relative flex [height:100%] [width:100%] items-center justify-center overflow-visible [line-height:1.35] [transition:box-shadow_0.12s] ${data.kind} ${data.kind === "image" ? "image-node gap-2.5" : ""} ${selected ? "is-selected" : ""}`}
      style={{
        background:
          data.kind === "text" || data.kind === "line" || data.kind === "diamond" || data.kind === "freehand"
            ? "transparent"
            : rgba(fill, data.fillOpacity),
        borderColor: rgba(border, data.borderOpacity),
        borderWidth:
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
    >
      {data.kind === "freehand" && freehandPoints.length > 1 && (
        <svg
          className="freehand-face [pointer-events:none] absolute [inset:0] [z-index:1] [height:100%] [width:100%] overflow-visible"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polyline
            points={freehandPoints.map((point) => `${point.x * 100},${point.y * 100}`).join(" ")}
            fill="none"
            stroke={border}
            strokeWidth={data.borderWidth}
            strokeDasharray={freehandStrokeDash}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
      {data.kind === "line" && (
        <div
          className="line-face [pointer-events:none] absolute [inset:0] [z-index:0] [height:100%] [width:100%] overflow-visible"
          style={{ transform: `rotate(${data.lineAngle ?? 0}deg)` }}
        >
          <span
            className="line-stroke absolute block [height:0] [transform:translateY(-50%)]"
            style={{
              left: lineStart,
              right: lineWidth - lineEnd,
              top: "50%",
              borderTopWidth: data.lineWidth,
              borderTopStyle: data.lineDashed ? "dashed" : "solid",
              borderTopColor: lineStroke,
            }}
          />
          {data.lineArrow !== "none" && (
            <span
              className="line-arrow line-arrow-end absolute [top:50%] [right:0] [height:0] [width:0] [transform:translateY(-50%)] [border-bottom:6px_solid_transparent] [border-left:12px_solid] [border-top:6px_solid_transparent]"
              style={{ borderLeftColor: lineStroke }}
            />
          )}
          {data.lineArrow === "double" && (
            <span
              className="line-arrow line-arrow-start absolute [top:50%] [left:0] [height:0] [width:0] [transform:translateY(-50%)] [transform:translateY(-50%)_rotate(180deg)] [border-bottom:6px_solid_transparent] [border-left:12px_solid] [border-top:6px_solid_transparent]"
              style={{ borderLeftColor: lineStroke }}
            />
          )}
          <Handle type="target" position={Position.Left} id="start" />
          <Handle type="source" position={Position.Right} id="end" />
          {selected &&
            (["start", "midpoint", "end"] as const).map((control) => (
              <button
                key={control}
                type="button"
                className={`line-point-control line-point-control-${control} nodrag nopan`}
                aria-label={`Move line ${control} point`}
                onPointerDown={(event) => onLineControlPointerDown(event, control)}
                onPointerMove={onLineControlPointerMove}
                onPointerUp={onLineControlPointerEnd}
                onPointerCancel={onLineControlPointerEnd}
                onClick={(event) => event.stopPropagation()}
              />
            ))}
        </div>
      )}
      {data.kind === "line" && data.label && lineLabelAppearance && (
        <div
          className="line-label-box node-copy [box-shadow:0_1px_3px_rgb(34_76_87_/_8%)]"
          style={{ ...labelSurfaceStyle(lineLabelAppearance), maxWidth: "90%" }}
        >
          <LabelShapeArtwork {...lineLabelAppearance} />
          <NodeLabelEditor
            value={data.label}
            html={data.lineLabelHtml ?? false}
            editing={editing}
            label={`Label for ${data.kind}`}
            className="line-label-content"
            style={{ ...labelTextStyle(lineLabelAppearance), maxWidth: "100%" }}
            onCommit={(value) => {
              useDiagram.getState().snapshot();
              updateLabel(value);
              useDiagram.getState().setEditingNodeId(null);
            }}
            onCancel={() => useDiagram.getState().setEditingNodeId(null)}
          />
        </div>
      )}
      {data.kind === "diamond" && (
        <svg
          className="diamond-face [pointer-events:none] absolute [inset:0] [z-index:0] [height:100%] [width:100%] overflow-visible"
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
      {data.kind === "container" && data.borderWidth > 0 && (
        <svg
          className="container-border [pointer-events:none] absolute [inset:0] overflow-visible"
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
      {data.kind === "image" && (
        <div
          className={`image-media relative [min-height:0] [min-width:0] overflow-hidden${imageDragActive ? " is-drag-active" : ""}`}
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
            <span className="image-empty-export">No Image is Uploaded</span>
          ) : (
            <ImageUploadArea error={imageUploadError} onUpload={(file) => void uploadImageFile(file)} />
          )}
          {imageDragActive && imageUrl && (
            <div className="image-drop-overlay" aria-hidden="true">
              <ImagePlus size={24} />
              <strong>Drop to replace image</strong>
            </div>
          )}
          {imageUploadError && imageUrl && (
            <span className="image-upload-error" role="alert">
              {imageUploadError}
            </span>
          )}
        </div>
      )}
      {selected && data.kind !== "line" && (
        <NodeResizer
          minWidth={60}
          minHeight={32}
          color="#1c8da5"
          lineStyle={{ borderStyle: "dashed" }}
          onResizeEnd={(_, params) => {
            const { nodes, edges, snapshot, setDiagram } = useDiagram.getState();
            const node = nodes.find((item) => item.id === id);
            if (!node) {
              return;
            }
            const width =
              node.data.kind === "diamond"
                ? Math.max(
                    60,
                    Math.abs(params.width - Number(node.style?.width ?? node.data.width ?? 120)) >=
                      Math.abs(params.height - Number(node.style?.height ?? node.data.height ?? 120))
                      ? params.width
                      : params.height,
                  )
                : params.width;
            const height = node.data.kind === "diamond" ? width : params.height;
            snapshot();
            setDiagram(
              nodes.map((item) =>
                item.id === id
                  ? { ...item, style: { ...item.style, width, height }, data: { ...item.data, width, height } }
                  : item,
              ),
              edges,
            );
          }}
        />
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
          className="node-copy"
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
}: EdgeProps<Edge<EdgeData>>) {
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
      <BaseEdge
        id={id}
        path={path}
        style={{
          stroke,
          strokeWidth: data?.width,
          strokeDasharray: data?.dashed ? `${data.dash} ${data.gap}` : undefined,
        }}
      />
      <path
        d={path}
        fill="none"
        stroke="transparent"
        strokeWidth={16}
        className="edge-hit-area [pointer-events:stroke]"
      />
      {data?.arrow !== "none" && (
        <polygon
          className="edge-arrow [pointer-events:none]"
          points="0,0 -10,-5 -10,5"
          transform={`translate(${lineTarget.x} ${lineTarget.y}) rotate(${endAngle})`}
          fill={stroke}
          stroke={stroke}
          strokeWidth="1"
        />
      )}
      {data?.arrow === "double" && (
        <polygon
          className="edge-arrow [pointer-events:none]"
          points="0,0 -10,-5 -10,5"
          transform={`translate(${lineSource.x} ${lineSource.y}) rotate(${startAngle + 180})`}
          fill={stroke}
          stroke={stroke}
          strokeWidth="1"
        />
      )}
      {data?.label && (
        <EdgeLabelRenderer>
          <Button
            variant="bare"
            type="button"
            className="edge-label nodrag nopan"
            data-edge-id={id}
            style={{
              ...labelSurfaceStyle(labelAppearance),
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px) rotate(${labelAngle}deg)`,
              height: "auto",
              minHeight: "auto",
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
            <span className="edge-label-text" style={labelTextStyle(labelAppearance)}>
              {data.labelHtml ? <RichLabel html={data.label} /> : data.label}
            </span>
          </Button>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
