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
import { Fragment, useEffect, useRef, useState } from "react";

import { RichLabel } from "../../components/richText";
import { Button } from "../../components/ui/Button";
import { Textarea } from "../../components/ui/Textarea";
import { useDiagram } from "../projects/projectStorage";
import { renderedColor, renderedPaint, useRenderedTheme } from "../themes/renderedColors";
import { connectionPointCount, connectionPointStyle, connectionPointsFor, connectionSidePosition } from "./editorModel";
import type { EdgeData, NodeData } from "./types";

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

export function NodeLabelEditor({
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
  const [draft, setDraft] = useState(value);
  const input = useRef<HTMLTextAreaElement>(null);
  const cancelled = useRef(false);

  const [previousEdit, setPreviousEdit] = useState({ editing, value });
  if (previousEdit.editing !== editing || previousEdit.value !== value) {
    setPreviousEdit({ editing, value });
    if (editing) {
      setDraft(value);
    }
  }

  useEffect(() => {
    if (!editing) {
      return;
    }
    cancelled.current = false;
    input.current?.focus();
    input.current?.select();
  }, [editing, value]);

  if (!editing) {
    return (
      <div className={`${className} label-editor-display [min-width:0]`} style={style}>
        {html ? <RichLabel html={value} fullHtml /> : value}
      </div>
    );
  }

  return (
    <Textarea
      ref={input}
      className={`${className} label-editor-input block [box-sizing:border-box] [width:100%] [min-height:1.4em] [padding:0] [border:0] [outline:0] [background:transparent] [color:inherit] [font:inherit] [text-align:inherit] whitespace-pre-wrap [overflow-wrap:anywhere] [resize:none] [cursor:text] focus:[outline:2px_solid_rgb(28_141_165_/_70%)] focus:[outline-offset:2px] nodrag nopan nowheel`}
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

export function ShapeNode({ id, data, selected }: NodeProps<Node<NodeData>>) {
  const theme = useRenderedTheme();
  const canvasColor = theme === "dark" ? "#171d20" : "#f7fafb";
  const fill = theme === "export" ? data.fill : renderedPaint(data.fill, canvasColor, 1.35);
  const border = theme === "export" ? data.border : renderedColor(data.border, canvasColor, 1.7);
  const textBackground = data.kind === "text" || data.kind === "line" || data.kind === "diamond" ? canvasColor : fill;
  const textColor =
    theme === "export" ? data.textColor : renderedColor(data.textColor, textBackground, theme === "dark" ? 7 : 4.5);
  const lineStroke =
    theme === "export" ? (data.lineStroke ?? "#27576B") : renderedColor(data.lineStroke ?? "#27576B", canvasColor, 2.5);
  const update = useDiagram((s) => s.setDiagram);
  const snapshot = useDiagram((s) => s.snapshot);
  const editing = useDiagram((s) => s.editingNodeId === id);
  const setEditingNodeId = useDiagram((s) => s.setEditingNodeId);
  const nodes = useDiagram((s) => s.nodes);
  const edges = useDiagram((s) => s.edges);
  const reactFlow = useReactFlow<Node<NodeData>, Edge<EdgeData>>();
  const updateNodeInternals = useUpdateNodeInternals();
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
    const nextNodes = nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, label: value } } : n));
    reactFlow.setNodes(nextNodes);
    update(nextNodes, edges);
  };
  const imagePosition = data.imagePosition ?? "left";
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
  const lineStart = data.lineArrow === "double" ? lineArrowSize : 4;
  const lineEnd = data.lineArrow === "none" ? lineWidth - 4 : lineWidth - lineArrowSize;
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
  return (
    <div
      className={`diagram-node [width:100%] [height:100%] flex items-center justify-center relative overflow-visible [line-height:1.35] [transition:box-shadow_0.12s] ${data.kind} ${data.kind === "image" ? "image-node gap-2.5" : ""} ${selected ? "is-selected" : ""}`}
      style={{
        background:
          data.kind === "text" || data.kind === "line" || data.kind === "diamond"
            ? "transparent"
            : rgba(fill, data.fillOpacity),
        borderColor: rgba(border, data.borderOpacity),
        borderWidth:
          data.kind === "text" || data.kind === "container" || data.kind === "line" || data.kind === "diamond"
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
          data.kind === "line"
            ? 0
            : `${data.labelPadding ?? data.paddingY ?? data.padding}px ${data.labelPadding ?? data.paddingX ?? data.padding}px`,
        overflow: data.kind === "container" && data.clipContent ? "hidden" : "visible",
      }}
    >
      {data.kind === "line" && (
        <div
          className="line-face absolute [inset:0] [z-index:0] [width:100%] [height:100%] overflow-visible [pointer-events:none]"
          aria-hidden="true"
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
              className="line-arrow absolute [top:50%] [width:0] [height:0] [transform:translateY(-50%)] [border-top:6px_solid_transparent] [border-bottom:6px_solid_transparent] [border-left:12px_solid] line-arrow-end [right:0]"
              style={{ borderLeftColor: lineStroke }}
            />
          )}
          {data.lineArrow === "double" && (
            <span
              className="line-arrow absolute [top:50%] [width:0] [height:0] [transform:translateY(-50%)] [border-top:6px_solid_transparent] [border-bottom:6px_solid_transparent] [border-left:12px_solid] line-arrow-start [left:0] [transform:translateY(-50%)_rotate(180deg)]"
              style={{ borderLeftColor: lineStroke }}
            />
          )}
        </div>
      )}
      {data.kind === "line" && data.label && (
        <NodeLabelEditor
          value={data.label}
          html={data.lineLabelHtml ?? false}
          editing={editing}
          label={`Label for ${data.kind}`}
          className="line-label-box [width:max-content] [max-width:90%] [overflow-wrap:anywhere] [box-shadow:0_1px_3px_rgb(34_76_87_/_8%)] node-copy"
          style={{
            background: rgba(fill, data.fillOpacity),
            borderColor: rgba(border, data.borderOpacity),
            borderWidth: data.borderWidth,
            borderStyle: data.borderStyle,
            borderRadius: data.radius,
            color: rgba(textColor, data.textOpacity),
            fontFamily: data.fontFamily,
            fontSize: data.fontSize,
            fontWeight: data.fontWeight,
            textAlign: data.align,
            padding: `${data.labelPadding ?? data.padding}px`,
            lineHeight: data.lineHeight ?? 1.35,
            whiteSpace: data.wrapMode === "nowrap" ? "nowrap" : "pre-wrap",
            overflowWrap: data.wrapMode === "break-word" ? "anywhere" : "normal",
          }}
          onCommit={(value) => {
            snapshot();
            updateLabel(value);
            setEditingNodeId(null);
          }}
          onCancel={() => setEditingNodeId(null)}
        />
      )}
      {data.kind === "diamond" && (
        <svg
          className="diamond-face absolute [inset:0] [z-index:0] [width:100%] [height:100%] overflow-visible [pointer-events:none]"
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
          className="container-border absolute [inset:0] overflow-visible [pointer-events:none]"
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
          className="image-media relative overflow-hidden [min-width:0] [min-height:0]"
          style={{
            flex: `0 0 ${data.imageSize ?? 42}%`,
            width: imageCentered ? `${data.imageSize ?? 42}%` : undefined,
            minWidth: imageHorizontal ? 0 : undefined,
            minHeight: imageHorizontal ? undefined : 0,
            borderRadius: data.imageRadius ?? 4,
          }}
        >
          <img
            src={data.imageUrl}
            alt={data.label}
            draggable={false}
            style={{
              objectFit: data.imageFit ?? "contain",
              opacity: (data.imageOpacity ?? 100) / 100,
              borderRadius: data.imageRadius ?? 4,
            }}
          />
        </div>
      )}
      {selected && (
        <NodeResizer
          minWidth={60}
          minHeight={32}
          color="#1c8da5"
          lineStyle={{ borderStyle: "dashed" }}
          onResizeEnd={(_, params) => {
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
            update(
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
      {data.kind === "line" ? (
        <>
          <Handle type="target" position={Position.Left} id="start" />
          <Handle type="source" position={Position.Right} id="end" />
        </>
      ) : (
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
        ))
      )}
      {data.kind !== "line" && !(data.kind === "image" && !data.label.trim()) && (
        <NodeLabelEditor
          value={data.label}
          html={data.html}
          editing={editing}
          label={`Label for ${data.kind}`}
          className="node-copy"
          style={labelStyle}
          onCommit={(value) => {
            snapshot();
            updateLabel(value);
            setEditingNodeId(null);
          }}
          onCancel={() => setEditingNodeId(null)}
        />
      )}
    </div>
  );
}

export function SmartEdge({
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
  const labelFill =
    theme === "export"
      ? (data?.labelFill ?? "#ffffff")
      : renderedColor(data?.labelFill ?? "#ffffff", canvasColor, 1.35);
  const labelBorder =
    theme === "export"
      ? (data?.labelBorder ?? "#c9d9dd")
      : renderedColor(data?.labelBorder ?? "#c9d9dd", canvasColor, 1.7);
  const labelText =
    theme === "export"
      ? (data?.labelColor ?? "#42606b")
      : renderedColor(data?.labelColor ?? "#42606b", labelFill, theme === "dark" ? 7 : 4.5);
  const update = useDiagram((s) => s.setDiagram);
  const nodes = useDiagram((s) => s.nodes);
  const edges = useDiagram((s) => s.edges);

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
  const verticalTarget = [Position.Top, Position.Bottom].includes(targetPosition);
  const midY = lineSource.y + (lineTarget.y - lineSource.y) / 2;
  const orthogonalPoints = verticalTarget
    ? [lineSource, { x: lineSource.x, y: midY }, { x: lineTarget.x, y: midY }, lineTarget]
    : [lineSource, { x: midX, y: lineSource.y }, { x: midX, y: lineTarget.y }, lineTarget];
  const bezierPoints = Array.from({ length: 33 }, (_, index) => {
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
  });
  const explicitWaypoints = data?.waypoints?.length ? data.waypoints : undefined;
  const routePoints = explicitWaypoints
    ? [lineSource, ...explicitWaypoints, lineTarget]
    : data?.route === "orthogonal"
      ? orthogonalPoints
      : data?.route === "free"
        ? bezierPoints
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
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px) rotate(${labelAngle}deg)`,
              color: labelText,
              background: labelFill,
              borderColor: labelBorder,
              borderWidth: data?.labelBorderWidth ?? 1,
              borderRadius: data?.labelRadius ?? 0,
              padding: `${data?.labelPadding ?? 3}px ${Math.max(4, (data?.labelPadding ?? 3) + 3)}px`,
              fontFamily: data?.labelFontFamily ?? "Google Sans",
              fontSize: data?.labelFontSize ?? 10,
              lineHeight: data?.labelLineHeight ?? 1.25,
              height: "auto",
              minHeight: "auto",
              whiteSpace: "pre-wrap",
              overflowWrap: "normal",
              overflow: "hidden",
              fontWeight: data?.labelFontWeight ?? 400,
              textAlign: data?.labelAlign ?? "center",
            }}
            onDoubleClick={() => {
              const label = prompt("Connector label", data.label);
              if (label !== null) {
                update(
                  nodes,
                  edges.map((e) =>
                    e.id === id ? { ...e, data: { ...required(e.data, "Missing edge data"), label } } : e,
                  ),
                );
              }
            }}
          >
            <span
              className="edge-label-text inline-block [width:max-content] [max-width:none] [line-height:1.25] whitespace-pre-wrap [overflow-wrap:normal]"
              style={{
                display: "inline-block",
                width: "max-content",
                maxWidth: "none",
                lineHeight: data.labelLineHeight ?? 1.25,
              }}
            >
              {data.labelHtml ? <RichLabel html={data.label} /> : data.label}
            </span>
          </Button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
