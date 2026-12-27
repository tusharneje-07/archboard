import type { Edge, Node } from "@xyflow/react";
import { Background, ReactFlow, ReactFlowProvider, useReactFlow, useViewport } from "@xyflow/react";
import { Effect } from "effect";
import {
  ChevronDown,
  Eraser,
  Hand,
  Highlighter,
  PenLine,
  Presentation as PresentationIcon,
  Trash2,
  X,
} from "lucide-react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ScreenMessage, ScreenStatus } from "../../components/ScreenState";
import { Button } from "../../components/ui/Button";
import { ColorPicker } from "../../components/ui/ColorPicker";
import { Slider } from "../../components/ui/Slider";
import { isDomNode, isHtmlElement } from "../../lib/dom";
import { loadGoogleFontStylesheets } from "../../lib/googleFonts";
import { edgeTypes, nodeTypes } from "../diagram/diagramNodeTypes";
import { connectionPointsFor, useCanvasWheelNavigation } from "../diagram/editorModel";
import type { Bounds } from "../diagram/eraser";
import { drawScribbleTrail, hitTestFreehandPoints } from "../diagram/eraser";
import { flowClassName } from "../diagram/flowStyles";
import type { FreehandPathData, FreehandPoint } from "../diagram/freehand";
import { buildFreehandPathData, isPenPressure } from "../diagram/freehand";
import type { EdgeData, NodeData, Project } from "../diagram/types";
import { fetchLivePresentation } from "../projects/project-api";

type LivePresentationProps = {
  shareId: string;
  projectFromViewPayload: (payload: unknown, id: string) => Project | null;
};

function LaserBeamIcon({
  size = 19,
  "aria-hidden": ariaHidden,
}: {
  size?: number;
  "aria-hidden"?: boolean | "true" | "false";
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={ariaHidden}
    >
      <path d="M4 20L14 10" />
      <circle cx="17" cy="7" r="2.2" fill="currentColor" stroke="none" />
      <path d="M17 2v1.6" />
      <path d="M22 7h-1.6" />
      <path d="M20.6 3.4l-1.2 1.2" />
      <path d="M13.4 3.4l1.2 1.2" />
      <path d="M20.6 10.6l-1.2-1.2" />
    </svg>
  );
}

const presentationTools = [
  { id: "hand", label: "Hand", shortcut: "M", Icon: Hand },
  { id: "laser", label: "Laser pointer", shortcut: "L", Icon: LaserBeamIcon },
  { id: "pencil", label: "Pencil", shortcut: "P", Icon: PenLine },
  { id: "highlighter", label: "Highlighter", shortcut: "H", Icon: Highlighter },
  { id: "eraser", label: "Eraser", shortcut: "E", Icon: Eraser },
] as const;
type PresentationTool = (typeof presentationTools)[number]["id"];
type PresentationStroke = {
  id: string;
  kind: "pencil" | "highlighter";
  color: string;
  strokeWidth: number;
  isPen: boolean;
  points: Array<FreehandPoint>;
  bounds: Bounds;
  path: FreehandPathData;
};
type ActivePresentationStroke = {
  pointerId: number;
  kind: "pencil" | "highlighter";
  color: string;
  strokeWidth: number;
  isPen: boolean;
  points: Array<FreehandPoint>;
  frame: number | null;
};
type ActivePresentationEraser = {
  pointerId: number;
  lastFlowPoint: { x: number; y: number };
  trail: Array<{ x: number; y: number }>;
  erasingIds: Set<string>;
  frame: number | null;
};

function computeStrokeBounds(points: ReadonlyArray<FreehandPoint>): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    if (point.x < minX) {
      minX = point.x;
    }
    if (point.y < minY) {
      minY = point.y;
    }
    if (point.x > maxX) {
      maxX = point.x;
    }
    if (point.y > maxY) {
      maxY = point.y;
    }
  }
  return { minX, minY, maxX, maxY };
}

export function PresentationView({
  project,
  showExit = true,
  showToolbar = true,
}: {
  project: Project;
  showExit?: boolean;
  showToolbar?: boolean;
}) {
  const reactFlow = useReactFlow();
  const viewport = useViewport();
  const [tool, setTool] = useState<PresentationTool>("laser");
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [inkSize, setInkSize] = useState(4);
  const [pencilColor, setPencilColor] = useState("#1f2528");
  const [highlighterColor, setHighlighterColor] = useState("#ffd700");
  const [strokes, setStrokes] = useState<Array<PresentationStroke>>([]);
  const [erasingStrokeIds, setErasingStrokeIds] = useState<ReadonlySet<string>>(() => new Set());
  const laserMarkerSize = Math.max(12, inkSize * 3);
  const drawing = useRef<HTMLCanvasElement>(null);
  const liveStrokePath = useRef<SVGPathElement>(null);
  const laserTrail = useRef<HTMLCanvasElement>(null);
  const laser = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const activeStroke = useRef<ActivePresentationStroke | null>(null);
  const activeEraser = useRef<ActivePresentationEraser | null>(null);
  const strokeCounter = useRef(0);
  const clearAnnotations = useCallback(() => {
    setStrokes([]);
    setErasingStrokeIds(new Set());
    if (liveStrokePath.current) {
      liveStrokePath.current.setAttribute("d", "");
    }
    const context = drawing.current?.getContext("2d");
    if (context && drawing.current) {
      context.clearRect(0, 0, drawing.current.width, drawing.current.height);
    }
    const trailContext = laserTrail.current?.getContext("2d");
    if (trailContext && laserTrail.current) {
      trailContext.clearRect(0, 0, laserTrail.current.width, laserTrail.current.height);
    }
  }, []);
  useCanvasWheelNavigation(reactFlow, surface, 0.5, 2);
  useEffect(() => {
    loadGoogleFontStylesheets([
      ...project.nodes.map((node) => node.data.fontFamily),
      ...project.edges.map((edge) => edge.data?.labelFontFamily ?? ""),
    ]);
  }, [project.edges, project.nodes]);
  const laserTrailTimeout = useRef<number | null>(null);
  const laserWipeTimeout = useRef<number | null>(null);
  const laserLastPoint = useRef<{ x: number; y: number } | null>(null);
  const nodes = useMemo(() => {
    const byId = new Map(project.nodes.map((node) => [node.id, node]));
    const absolutePositions = new Map<string, { x: number; y: number }>();
    const getAbsolutePosition = (node: Node<NodeData>, visiting = new Set<string>()): { x: number; y: number } => {
      const cached = absolutePositions.get(node.id);
      if (cached) {
        return cached;
      }
      if (!node.parentId || visiting.has(node.id)) {
        absolutePositions.set(node.id, node.position);
        return node.position;
      }
      const parent = byId.get(node.parentId);
      if (!parent) {
        absolutePositions.set(node.id, node.position);
        return node.position;
      }
      const parentPosition = getAbsolutePosition(parent, new Set(visiting).add(node.id));
      const parentWidth = Number(parent.style?.width ?? parent.data.width ?? 330);
      const parentHeight = Number(parent.style?.height ?? parent.data.height ?? 220);
      const positionIsAlreadyAbsolute = node.position.x > parentWidth || node.position.y > parentHeight;
      const position = positionIsAlreadyAbsolute
        ? node.position
        : { x: parentPosition.x + node.position.x, y: parentPosition.y + node.position.y };
      absolutePositions.set(node.id, position);
      return position;
    };
    const hiddenFrameIds = new Set(
      project.nodes
        .filter((node) => node.data.kind === "container" && !node.parentId && !String(node.data.label ?? "").trim())
        .map((node) => node.id),
    );
    return project.nodes
      .filter((node) => !hiddenFrameIds.has(node.id))
      .map((node) => {
        const { parentId: _parentId, extent: _extent, measured: _measured, ...flatNode } = node;
        const width = Number(node.width ?? node.measured?.width ?? node.style?.width ?? node.data.width ?? 170);
        const height = Number(node.height ?? node.measured?.height ?? node.style?.height ?? node.data.height ?? 76);
        return {
          ...flatNode,
          position: getAbsolutePosition(node),
          width,
          height,
          style: { ...node.style, width, height },
          draggable: false,
          selectable: false,
          connectable: false,
          deletable: false,
          focusable: false,
          selected: false,
        };
      });
  }, [project.nodes]);
  const edges = useMemo(() => {
    const nodesById = new Map(nodes.map((node) => [node.id, node]));
    const isValidHandle = (nodeId: string, handle: string | null | undefined, type: "source" | "target") => {
      if (!handle) {
        return true;
      }
      const node = nodesById.get(nodeId);
      if (!node) {
        return false;
      }
      if (node.data.kind === "line") {
        return type === "source" ? handle === "end" : handle === "start";
      }
      const points = connectionPointsFor(node.data.kind, node.data.connectionPoints);
      return points.some((point) => (type === "source" ? point.id === handle : `${point.id}-target` === handle));
    };
    return project.edges.flatMap(({ sourceHandle, targetHandle, ...edge }) => {
      if (!nodesById.has(edge.source) || !nodesById.has(edge.target)) {
        return [];
      }
      const result: Edge<EdgeData> = {
        ...edge,
        selectable: false,
        deletable: false,
        focusable: false,
        selected: false,
      };
      if (sourceHandle !== undefined && isValidHandle(edge.source, sourceHandle, "source")) {
        result.sourceHandle = sourceHandle;
      }
      if (targetHandle !== undefined && isValidHandle(edge.target, targetHandle, "target")) {
        result.targetHandle = targetHandle;
      }
      return [result];
    });
  }, [nodes, project.edges]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "Space") {
        setSpaceHeld(true);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") {
        setSpaceHeld(false);
      }
    };
    const onBlur = () => setSpaceHeld(false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);
  const clearEraserCanvas = useCallback(() => {
    const canvas = drawing.current;
    if (canvas) {
      drawScribbleTrail(canvas, []);
    }
  }, []);
  const cancelActive = useCallback(() => {
    const stroke = activeStroke.current;
    if (stroke) {
      if (stroke.frame !== null) {
        cancelAnimationFrame(stroke.frame);
      }
      activeStroke.current = null;
      if (liveStrokePath.current) {
        liveStrokePath.current.setAttribute("d", "");
      }
    }
    const eraser = activeEraser.current;
    if (eraser) {
      if (eraser.frame !== null) {
        cancelAnimationFrame(eraser.frame);
      }
      activeEraser.current = null;
      setErasingStrokeIds(new Set());
      clearEraserCanvas();
    }
  }, [clearEraserCanvas]);
  useEffect(() => {
    if (!showToolbar) {
      return;
    }
    const onShortcut = (event: KeyboardEvent) => {
      if (
        (isHtmlElement(event.target) && event.target.tagName === "INPUT") ||
        (isHtmlElement(event.target) && event.target.tagName === "TEXTAREA") ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        return;
      }
      const selected = presentationTools.find(({ shortcut }) => shortcut === event.key.toUpperCase());
      if (event.key === "Escape") {
        cancelActive();
      } else if (selected) {
        setTool(selected.id);
      } else if (event.key.toLowerCase() === "c") {
        clearAnnotations();
      } else if (event.key === "[") {
        setInkSize((size) => Math.max(1, size - 1));
      } else if (event.key === "]") {
        setInkSize((size) => Math.min(16, size + 1));
      } else {
        return;
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, [cancelActive, clearAnnotations, showToolbar]);
  useEffect(() => {
    const canvas = drawing.current;
    const trail = laserTrail.current;
    const host = surface.current;
    if (!canvas || !trail || !host) {
      return;
    }
    const resize = () => {
      const rect = host.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      const width = Math.max(1, Math.floor(rect.width * ratio));
      const height = Math.max(1, Math.floor(rect.height * ratio));
      if (canvas.width !== width) {
        canvas.width = width;
      }
      if (canvas.height !== height) {
        canvas.height = height;
      }
      const canvasContext = canvas.getContext("2d");
      canvasContext?.resetTransform();
      canvasContext?.scale(ratio, ratio);
      if (trail.width !== width) {
        trail.width = width;
      }
      if (trail.height !== height) {
        trail.height = height;
      }
      const trailContext = trail.getContext("2d");
      trailContext?.resetTransform();
      trailContext?.scale(ratio, ratio);
    };
    resize();
    window.addEventListener("resize", resize);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    observer?.observe(host);
    return () => {
      window.removeEventListener("resize", resize);
      observer?.disconnect();
    };
  }, []);
  useEffect(() => {
    if (!showToolbar) {
      return;
    }
    const clearTrail = (animate = false) => {
      const trail = laserTrail.current;
      if (!trail) {
        return;
      }
      if (!animate && laserWipeTimeout.current !== null) {
        window.clearTimeout(laserWipeTimeout.current);
        laserWipeTimeout.current = null;
      }
      if (animate) {
        trail.style.opacity = "0";
        if (laserWipeTimeout.current !== null) {
          window.clearTimeout(laserWipeTimeout.current);
        }
        laserWipeTimeout.current = window.setTimeout(() => {
          const currentTrail = laserTrail.current;
          const context = currentTrail?.getContext("2d");
          if (context && currentTrail) {
            context.clearRect(0, 0, currentTrail.width, currentTrail.height);
            currentTrail.style.opacity = "1";
          }
          laserWipeTimeout.current = null;
        }, 300);
      } else {
        trail.style.opacity = "1";
        trail.getContext("2d")?.clearRect(0, 0, trail.width, trail.height);
      }
      laserLastPoint.current = null;
    };
    if (tool !== "laser" || spaceHeld) {
      if (laser.current) {
        laser.current.style.opacity = "0";
      }
      if (laserTrailTimeout.current !== null) {
        window.clearTimeout(laserTrailTimeout.current);
      }
      clearTrail();
      return;
    }
    const move = (event: PointerEvent) => {
      const rect = surface.current?.getBoundingClientRect();
      const onCanvas =
        isDomNode(event.target) &&
        (event.target === drawing.current || Boolean(surface.current?.contains(event.target)));
      if (
        !onCanvas ||
        !rect ||
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      ) {
        if (laser.current) {
          laser.current.style.opacity = "0";
        }
        laserLastPoint.current = null;
        return;
      }
      const currentPoint = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      const isDrawing = (event.buttons & 1) === 1;
      if (isDrawing) {
        const previousPoint = laserLastPoint.current;
        const context = laserTrail.current?.getContext("2d");
        if (previousPoint && context) {
          context.save();
          context.strokeStyle = "rgba(239, 54, 62, .78)";
          context.lineWidth = inkSize;
          context.lineCap = "round";
          context.lineJoin = "round";
          context.shadowColor = "rgba(239, 54, 62, .65)";
          context.shadowBlur = inkSize * 2;
          context.beginPath();
          context.moveTo(previousPoint.x, previousPoint.y);
          context.lineTo(currentPoint.x, currentPoint.y);
          context.stroke();
          context.restore();
          if (laserTrail.current) {
            laserTrail.current.style.opacity = "1";
          }
        }
        laserLastPoint.current = currentPoint;
      } else {
        laserLastPoint.current = null;
      }
      if (laser.current) {
        laser.current.style.left = `${event.clientX - laserMarkerSize / 2}px`;
        laser.current.style.top = `${event.clientY - laserMarkerSize / 2}px`;
        laser.current.style.opacity = "1";
      }
      if (isDrawing) {
        if (laserTrailTimeout.current !== null) {
          window.clearTimeout(laserTrailTimeout.current);
        }
        laserTrailTimeout.current = window.setTimeout(() => {
          clearTrail(true);
          laserTrailTimeout.current = null;
        }, 1000);
      }
    };
    window.addEventListener("pointermove", move);
    return () => {
      window.removeEventListener("pointermove", move);
      if (laserTrailTimeout.current !== null) {
        window.clearTimeout(laserTrailTimeout.current);
      }
      if (laserWipeTimeout.current !== null) {
        window.clearTimeout(laserWipeTimeout.current);
      }
      clearTrail();
    };
  }, [inkSize, laserMarkerSize, showToolbar, spaceHeld, tool]);
  const renderLiveStroke = () => {
    const stroke = activeStroke.current;
    const pathEl = liveStrokePath.current;
    if (!pathEl) {
      return;
    }
    if (!stroke) {
      pathEl.setAttribute("d", "");
      return;
    }
    const pathData = buildFreehandPathData(stroke.points, {
      strokeWidth: stroke.strokeWidth,
      style: "solid",
      isPen: stroke.isPen,
      isHighlighter: stroke.kind === "highlighter",
      last: false,
    });
    pathEl.setAttribute("d", pathData.d);
    pathEl.setAttribute("fill", stroke.color);
    pathEl.setAttribute("fill-opacity", stroke.kind === "highlighter" ? "0.36" : "1");
  };
  const scheduleLiveStroke = (stroke: ActivePresentationStroke) => {
    if (stroke.frame !== null) {
      return;
    }
    stroke.frame = requestAnimationFrame(() => {
      stroke.frame = null;
      renderLiveStroke();
    });
  };
  const scheduleEraserTrail = (eraser: ActivePresentationEraser) => {
    if (eraser.frame !== null) {
      return;
    }
    eraser.frame = requestAnimationFrame(() => {
      eraser.frame = null;
      if (drawing.current) {
        drawScribbleTrail(drawing.current, eraser.trail, "rgba(120, 140, 148, 0.36)", 12);
      }
    });
  };
  const sweepPresentationEraser = (
    eraser: ActivePresentationEraser,
    from: { x: number; y: number },
    to: { x: number; y: number },
  ) => {
    const margin = Math.max(6, inkSize) / Math.max(0.1, reactFlow.getZoom());
    let changed = false;
    for (const stroke of strokes) {
      if (eraser.erasingIds.has(stroke.id)) {
        continue;
      }
      if (hitTestFreehandPoints(stroke.points, stroke.bounds, from, to, margin + stroke.strokeWidth / 2)) {
        eraser.erasingIds.add(stroke.id);
        changed = true;
      }
    }
    if (changed) {
      setErasingStrokeIds(new Set(eraser.erasingIds));
    }
  };
  const flowPointFromEvent = (event: Pick<PointerEvent, "clientX" | "clientY">) =>
    reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: false });
  const screenPointFromEvent = (event: Pick<PointerEvent, "clientX" | "clientY">) => {
    const rect = surface.current?.getBoundingClientRect();
    return rect ? { x: event.clientX - rect.left, y: event.clientY - rect.top } : null;
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (tool === "laser" || tool === "hand" || event.button !== 0 || !event.isPrimary) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    const flowPoint = flowPointFromEvent(event.nativeEvent);
    if (tool === "eraser") {
      const screenPoint = screenPointFromEvent(event.nativeEvent);
      const eraser: ActivePresentationEraser = {
        pointerId: event.pointerId,
        lastFlowPoint: flowPoint,
        trail: screenPoint ? [screenPoint] : [],
        erasingIds: new Set(),
        frame: null,
      };
      activeEraser.current = eraser;
      sweepPresentationEraser(eraser, flowPoint, flowPoint);
      scheduleEraserTrail(eraser);
      return;
    }
    const isPen = isPenPressure(event.pointerType, event.pressure);
    const zoom = Math.max(0.1, reactFlow.getZoom());
    const baseWidth = tool === "highlighter" ? inkSize * 4 : inkSize;
    const stroke: ActivePresentationStroke = {
      pointerId: event.pointerId,
      kind: tool,
      color: tool === "highlighter" ? highlighterColor : pencilColor,
      strokeWidth: Math.max(0.5, baseWidth / zoom),
      isPen,
      points: [isPen ? { ...flowPoint, pressure: event.pressure } : flowPoint],
      frame: null,
    };
    activeStroke.current = stroke;
    renderLiveStroke();
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (tool === "laser" || tool === "hand") {
      return;
    }
    const eraser = activeEraser.current;
    if (eraser && eraser.pointerId === event.pointerId) {
      const nativeSamples = "getCoalescedEvents" in event.nativeEvent ? event.nativeEvent.getCoalescedEvents() : [];
      const samples = nativeSamples.length > 0 ? nativeSamples : [event.nativeEvent];
      for (const sample of samples) {
        const flowPoint = flowPointFromEvent(sample);
        sweepPresentationEraser(eraser, eraser.lastFlowPoint, flowPoint);
        eraser.lastFlowPoint = flowPoint;
        const screenPoint = screenPointFromEvent(sample);
        if (screenPoint) {
          eraser.trail.push(screenPoint);
          if (eraser.trail.length > 18) {
            eraser.trail.shift();
          }
        }
      }
      scheduleEraserTrail(eraser);
      return;
    }
    const stroke = activeStroke.current;
    if (!stroke || stroke.pointerId !== event.pointerId) {
      return;
    }
    const zoom = Math.max(0.1, reactFlow.getZoom());
    const minDist = 1 / zoom;
    const nativeSamples = "getCoalescedEvents" in event.nativeEvent ? event.nativeEvent.getCoalescedEvents() : [];
    const samples = nativeSamples.length > 0 ? nativeSamples : [event.nativeEvent];
    for (const sample of samples) {
      const flowPoint = flowPointFromEvent(sample);
      const last = stroke.points.at(-1);
      if (!last || Math.hypot(flowPoint.x - last.x, flowPoint.y - last.y) >= minDist) {
        stroke.points.push(stroke.isPen ? { ...flowPoint, pressure: sample.pressure } : flowPoint);
      }
    }
    scheduleLiveStroke(stroke);
  };
  const endStroke = () => {
    const eraser = activeEraser.current;
    if (eraser) {
      if (eraser.frame !== null) {
        cancelAnimationFrame(eraser.frame);
      }
      const idsToDelete = eraser.erasingIds;
      activeEraser.current = null;
      clearEraserCanvas();
      setErasingStrokeIds(new Set());
      if (idsToDelete.size > 0) {
        setStrokes((current) => current.filter((item) => !idsToDelete.has(item.id)));
      }
      return;
    }
    const stroke = activeStroke.current;
    if (!stroke) {
      return;
    }
    if (stroke.frame !== null) {
      cancelAnimationFrame(stroke.frame);
    }
    activeStroke.current = null;
    if (liveStrokePath.current) {
      liveStrokePath.current.setAttribute("d", "");
    }
    const path = buildFreehandPathData(stroke.points, {
      strokeWidth: stroke.strokeWidth,
      style: "solid",
      isPen: stroke.isPen,
      isHighlighter: stroke.kind === "highlighter",
      last: true,
    });
    if (!path.d) {
      return;
    }
    strokeCounter.current += 1;
    const committed: PresentationStroke = {
      id: `pstroke-${strokeCounter.current}`,
      kind: stroke.kind,
      color: stroke.color,
      strokeWidth: stroke.strokeWidth,
      isPen: stroke.isPen,
      points: stroke.points,
      bounds: computeStrokeBounds(stroke.points),
      path,
    };
    setStrokes((current) => [...current, committed]);
  };
  const presentationNodes = nodes;
  return (
    <main className="presentation-shell relative flex [height:100vh] [min-height:100dvh] [width:100vw] [min-width:0] flex-col overflow-hidden [background:var(--color-ui-blue-20)] dark:bg-(--surface-page) dark:text-(--text-primary)">
      {showToolbar && (
        <header className="pointer-events-none absolute inset-0 z-[30]" aria-label="Presentation controls">
          <div
            className="[pointer-events:auto] absolute top-[max(12px,_env(safe-area-inset-top))] left-[max(12px,_env(safe-area-inset-left))] inline-flex min-h-9.5 max-w-[min(60vw,_calc(100vw_-_88px))] items-center gap-2 rounded-(--ui-radius) bg-(--surface-panel) p-[0_12px] text-(--text-primary) shadow-[0_6px_20px_rgb(30_57_64_/_10%)] [border:1px_solid_var(--border-subtle)] max-[700px]:min-h-8.5 max-[700px]:max-w-[calc(100vw_-_76px)] max-[700px]:[padding-inline:9px] [&>strong]:overflow-hidden [&>strong]:text-ui-13 [&>strong]:[font-weight:650] [&>strong]:text-ellipsis [&>strong]:whitespace-nowrap max-[700px]:[&>strong]:text-ui-12 [&>svg]:[flex:0_0_auto] [&>svg]:text-(--text-secondary)"
            title={project.name}
          >
            <PresentationIcon size={16} aria-hidden="true" />
            <strong>{project.name}</strong>
          </div>
          {showExit && (
            <div className="[pointer-events:auto] absolute top-[max(12px,_env(safe-area-inset-top))] right-[max(12px,_env(safe-area-inset-right))] inline-flex h-9.5 min-h-9.5 w-9.5 items-center justify-center rounded-(--ui-radius) bg-(--surface-panel) p-0 text-(--text-secondary) shadow-[0_6px_20px_rgb(30_57_64_/_10%)] [border:1px_solid_var(--border-subtle)] hover:border-(--button-hover-border) hover:bg-(--button-hover-background) hover:text-(--button-hover-color) focus-visible:[box-shadow:none] focus-visible:[outline:2px_solid_var(--control-border-hover)] focus-visible:[outline-offset:2px] max-[700px]:h-8.5 max-[700px]:min-h-8.5 max-[700px]:w-8.5">
              <Button
                variant="quiet"
                iconOnly
                type="button"
                onClick={() => window.close()}
                aria-label="Close presentation"
                title="Close presentation"
              >
                <X size={18} aria-hidden="true" />
              </Button>
            </div>
          )}
          <div
            className={`[pointer-events:auto] absolute bottom-[max(14px,_env(safe-area-inset-bottom))] left-[50%] flex w-[max-content] max-w-[calc(100vw_-_24px)] [transform:translateX(-50%)] [scrollbar-width:none] items-center gap-1 overflow-x-auto rounded-(--ui-radius) bg-(--surface-panel) p-[6px_8px] text-(--text-primary) shadow-[0_8px_26px_rgb(30_57_64_/_12%),_0_1px_3px_rgb(30_57_64_/_6%)] [border:1px_solid_var(--border-subtle)] [interpolate-size:allow-keywords] [transition:bottom_220ms_cubic-bezier(0.2,_0.75,_0.25,_1),_width_220ms_cubic-bezier(0.2,_0.75,_0.25,_1),_height_220ms_cubic-bezier(0.2,_0.75,_0.25,_1),_min-height_220ms_cubic-bezier(0.2,_0.75,_0.25,_1),_padding_220ms_ease,_border-radius_220ms_ease,_box-shadow_180ms_ease] motion-reduce:[transition:none] max-[700px]:bottom-[max(8px,_env(safe-area-inset-bottom))] max-[700px]:max-w-[calc(100vw_-_16px)] max-[700px]:p-[4px_6px] [&.collapsed]:bottom-0 [&.collapsed]:h-7.5 [&.collapsed]:min-h-7.5 [&.collapsed]:w-10 [&.collapsed]:max-w-10 [&.collapsed]:justify-center [&.collapsed]:overflow-hidden [&.collapsed]:rounded-[var(--ui-radius)_var(--ui-radius)_0_0] [&.collapsed]:p-0.5 [&::-webkit-scrollbar]:hidden presentation-toolbar${panelCollapsed ? " collapsed" : ""}`}
            role="toolbar"
            aria-label="Presentation tools"
          >
            <div
              className="presentation-tools flex min-w-[max-content] items-center gap-1 [opacity:1] [transition:opacity_160ms_ease,_transform_180ms_ease,_visibility_0s] motion-reduce:[transition:none] max-[700px]:gap-0.5 [&_button_svg]:h-[19px] [&_button_svg]:w-[19px] [&_button_svg]:[flex-shrink:0] [&>button]:inline-flex [&>button]:min-h-9.5 [&>button]:cursor-pointer [&>button]:items-center [&>button]:justify-center [&>button]:gap-1 [&>button]:rounded-(--ui-radius) [&>button]:bg-transparent [&>button]:p-[0_8px] [&>button]:whitespace-nowrap [&>button]:text-(--text-secondary) [&>button]:[border:1px_solid_transparent] [&>button]:[transition:var(--control-transition)] [.presentation-toolbar.collapsed_&]:pointer-events-none [.presentation-toolbar.collapsed_&]:[visibility:hidden] [.presentation-toolbar.collapsed_&]:absolute [.presentation-toolbar.collapsed_&]:top-[50%] [.presentation-toolbar.collapsed_&]:left-[50%] [.presentation-toolbar.collapsed_&]:[transform:translate(-50%,_8px)] [.presentation-toolbar.collapsed_&]:[opacity:0] [.presentation-toolbar.collapsed_&]:[transition:opacity_140ms_ease,_transform_180ms_ease,_visibility_0s_linear_180ms] motion-reduce:[.presentation-toolbar.collapsed_&]:[transition:none]"
              id="presentation-tool-content"
            >
              {presentationTools.map(({ id, label, shortcut, Icon }) => (
                <button
                  key={id}
                  type="button"
                  className={`[.presentation-toolbar_.presentation-tools>&.active:hover]:border-(--control-border-hover) [.presentation-toolbar_.presentation-tools>&.active:hover]:bg-(--surface-hover) [.presentation-toolbar_.presentation-tools>&.active:hover]:text-(--button-hover-color) [.presentation-tools>&]:grid [.presentation-tools>&]:h-11.5 [.presentation-tools>&]:min-h-11.5 [.presentation-tools>&]:w-10.5 [.presentation-tools>&]:min-w-10.5 [.presentation-tools>&]:grid-rows-[23px_10px] [.presentation-tools>&]:[align-content:center] [.presentation-tools>&]:[justify-items:center] [.presentation-tools>&]:gap-px [.presentation-tools>&]:rounded-(--ui-radius) [.presentation-tools>&]:bg-transparent [.presentation-tools>&]:p-[4px_6px] [.presentation-tools>&]:text-(--text-secondary) [.presentation-tools>&]:[border:1px_solid_transparent] max-[700px]:[.presentation-tools>&]:h-10.5 max-[700px]:[.presentation-tools>&]:min-h-10.5 max-[700px]:[.presentation-tools>&]:w-9.5 max-[700px]:[.presentation-tools>&]:min-w-9.5 [.presentation-tools>&.active]:border-(--control-border-hover) [.presentation-tools>&.active]:bg-(--surface-hover) [.presentation-tools>&.active]:text-(--button-hover-color) [.presentation-tools>&:focus-visible]:[box-shadow:none] [.presentation-tools>&:focus-visible]:[outline:2px_solid_var(--control-border-hover)] [.presentation-tools>&:focus-visible]:[outline-offset:2px] [.presentation-tools>&:hover]:border-(--button-hover-border) [.presentation-tools>&:hover]:bg-(--button-hover-background) [.presentation-tools>&:hover]:text-(--button-hover-color) [.presentation-tools>&>svg]:h-[19px] [.presentation-tools>&>svg]:w-[19px] presentation-tool-button${tool === id ? " active" : ""}`}
                  onClick={() => setTool(id)}
                  title={`${label} (${shortcut})`}
                  aria-label={label}
                  aria-pressed={tool === id}
                >
                  <Icon size={19} aria-hidden="true" />
                  <span
                    className="text-ui-9 leading-[1] font-semibold text-(--text-secondary) [.presentation-tools>button.presentation-tool-button.active_&]:text-(--button-hover-color)"
                    aria-hidden="true"
                  >
                    {shortcut}
                  </span>
                </button>
              ))}
              <Button
                variant="secondary"
                type="button"
                onClick={clearAnnotations}
                title="Delete annotations (C)"
                aria-label="Delete annotations"
              >
                <Trash2 size={17} aria-hidden="true" />
                <span
                  className="text-ui-9 leading-[1] font-semibold text-(--text-secondary) [.presentation-tools>button.presentation-tool-button.active_&]:text-(--button-hover-color)"
                  aria-hidden="true"
                >
                  C
                </span>
              </Button>
              <span className="m-[0_3px] h-7.5 w-[1px] [flex:0_0_1px] bg-(--border-subtle)" aria-hidden="true" />
              <div
                className="inline-flex min-h-9.5 items-center gap-ui-7 p-[0_6px] text-ui-10 font-semibold whitespace-nowrap text-(--text-secondary) [&_.color-swatch:focus-visible]:[outline:2px_solid_var(--control-border-hover)] [&_.color-swatch:focus-visible]:[outline-offset:2px] [&:has(.color-swatch:focus-visible)]:[outline:2px_solid_var(--control-border-hover)] [&:has(.color-swatch:focus-visible)]:[outline-offset:2px]"
                role="group"
                aria-label="Annotation color"
              >
                <div className="w-6.5 [flex:0_0_26px] [&_.color-swatch:disabled]:cursor-not-allowed [&_.color-swatch:disabled]:[opacity:0.4]">
                  <ColorPicker
                    size="compact"
                    aria-label="Annotation color"
                    showOpacity={false}
                    value={tool === "highlighter" ? highlighterColor : pencilColor}
                    disabled={tool === "hand" || tool === "laser" || tool === "eraser"}
                    onChange={(color) => (tool === "highlighter" ? setHighlighterColor(color) : setPencilColor(color))}
                  />
                </div>
              </div>
              <label className="presentation-thickness inline-flex min-h-9.5 items-center gap-ui-7 p-[0_6px] text-ui-10 font-semibold whitespace-nowrap text-(--text-secondary) [&_.ui-slider-thumb:focus-visible]:[outline:2px_solid_var(--control-border-hover)] [&_.ui-slider-thumb:focus-visible]:[outline-offset:2px] [&_b]:min-w-7.5 [&_b]:tracking-[0] [&_b]:text-(--text-primary) [&_b]:[text-transform:none] [&_b]:[font:var(--text-ui-10)_'Google_Sans',_monospace] [&:has(.ui-slider-thumb:focus-visible)]:[outline:2px_solid_var(--control-border-hover)] [&:has(.ui-slider-thumb:focus-visible)]:[outline-offset:2px]">
                <div className="[.presentation-thickness_&]:w-19 [.presentation-thickness_&]:[flex:0_0_76px] max-[700px]:[.presentation-thickness_&]:w-15 max-[700px]:[.presentation-thickness_&]:[flex-basis:60px]">
                  <Slider
                    aria-label="Annotation size"
                    min="1"
                    max="16"
                    value={inkSize}
                    onChange={(event) => setInkSize(+event.target.value)}
                  />
                </div>
                <b>{inkSize}px</b>
              </label>
              <span className="m-[0_3px] h-7.5 w-[1px] [flex:0_0_1px] bg-(--border-subtle)" aria-hidden="true" />
            </div>
            <button
              className="sticky right-0 z-[1] grid h-9.5 min-h-9.5 w-9.5 min-w-9.5 [flex:0_0_38px] place-items-center rounded-(--ui-radius) bg-(--surface-panel) p-0 text-(--text-secondary) [border:1px_solid_transparent] focus-visible:[box-shadow:none] focus-visible:[outline:2px_solid_var(--control-border-hover)] focus-visible:[outline-offset:2px] [&>svg]:[transition:transform_180ms_ease] motion-reduce:[&>svg]:[transition:none] [.presentation-toolbar_&:not(:disabled):active]:[border-color:transparent] [.presentation-toolbar_&:not(:disabled):active]:bg-(--surface-panel) [.presentation-toolbar_&:not(:disabled):active]:text-(--text-secondary) [.presentation-toolbar_&:not(:disabled):active]:[box-shadow:none] [.presentation-toolbar_&:not(:disabled):hover]:[border-color:transparent] [.presentation-toolbar_&:not(:disabled):hover]:bg-(--surface-panel) [.presentation-toolbar_&:not(:disabled):hover]:text-(--text-secondary) [.presentation-toolbar_&:not(:disabled):hover]:[box-shadow:none] [.presentation-toolbar_&[aria-expanded='true']]:[border-color:transparent] [.presentation-toolbar_&[aria-expanded='true']]:bg-(--surface-panel) [.presentation-toolbar_&[aria-expanded='true']]:text-(--text-secondary) [.presentation-toolbar_&[aria-expanded='true']]:[box-shadow:none] [.presentation-toolbar.collapsed_&]:[position:static] [.presentation-toolbar.collapsed_&]:h-6 [.presentation-toolbar.collapsed_&]:min-h-6 [.presentation-toolbar.collapsed_&]:w-8.5 [.presentation-toolbar.collapsed_&]:min-w-8.5 [.presentation-toolbar.collapsed_&]:[flex-basis:34px] [.presentation-toolbar.collapsed_&>svg]:[transform:rotate(180deg)]"
              type="button"
              onClick={() => setPanelCollapsed((collapsed) => !collapsed)}
              aria-label={panelCollapsed ? "Expand presentation controls" : "Collapse presentation controls"}
              title={panelCollapsed ? "Expand controls" : "Collapse controls"}
              aria-expanded={!panelCollapsed}
              aria-controls="presentation-tool-content"
            >
              <ChevronDown size={18} aria-hidden="true" />
            </button>
          </div>
        </header>
      )}
      <section
        className="relative [min-height:0] [min-width:0] flex-1 [touch-action:none] overflow-hidden dark:bg-(--surface-page)"
        ref={surface}
        onPointerLeave={() => {
          if (laser.current) {
            laser.current.style.opacity = "0";
          }
          laserLastPoint.current = null;
        }}
      >
        <ReactFlow
          className={`${flowClassName} presentation-flow h-full w-full${tool === "hand" || spaceHeld ? String.raw` [&_.react-flow\_\_pane]:cursor-grab! [&_.react-flow\_\_pane.dragging]:cursor-grabbing!` : ""}`}
          nodes={presentationNodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          fitView
          onlyRenderVisibleElements={false}
          nodesConnectable={false}
          nodesDraggable={false}
          nodesFocusable={false}
          elementsSelectable={false}
          panOnDrag
          panActivationKeyCode="Space"
          zoomOnScroll={false}
          zoomOnPinch
          zoomOnDoubleClick={false}
          defaultEdgeOptions={{ type: "smart" }}
        >
          <Background gap={20} size={2} color="#d7e2e4" />
        </ReactFlow>
        {showToolbar && (
          <>
            <p id="presentation-canvas-status" className="sr-only" role="status" aria-live="polite">
              Active presentation tool: {tool}.{" "}
              {spaceHeld || tool === "hand"
                ? "Canvas panning is enabled. Drag to move around the diagram."
                : tool === "laser"
                  ? "Laser pointer mode is active."
                  : "Drawing mode is active."}
            </p>
            <svg
              className="pointer-events-none absolute inset-0 z-[18] h-full w-full overflow-visible"
              aria-hidden="true"
            >
              <g transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.zoom})`}>
                {strokes.map((stroke) => (
                  <path
                    key={stroke.id}
                    d={stroke.path.d}
                    fill={stroke.color}
                    fillOpacity={
                      erasingStrokeIds.has(stroke.id)
                        ? stroke.kind === "highlighter"
                          ? 0.12
                          : 0.3
                        : stroke.kind === "highlighter"
                          ? 0.36
                          : 1
                    }
                  />
                ))}
                <path ref={liveStrokePath} />
              </g>
            </svg>
            <canvas
              ref={drawing}
              className={`[pointer-events:none] absolute [inset:0] [z-index:20] [height:100%] [width:100%] [touch-action:none] [&.drawing]:[pointer-events:auto] [&.drawing]:cursor-crosshair [&.eraser-active]:[cursor:url('/cursors/eraser.svg')_3_21,_crosshair] [&.highlighter-active]:[cursor:url('/cursors/highlighter.svg')_3_21,_crosshair] [&.laser-active]:[pointer-events:auto] [&.laser-active]:cursor-none [&.pencil-active]:[cursor:url('/cursors/pencil.svg')_3_21,_crosshair] [&.space-held]:pointer-events-none [&.space-held]:cursor-grab ${spaceHeld || tool === "hand" ? "space-held" : tool === "laser" ? "laser-active" : `drawing ${tool}-active`}`}
              role="img"
              aria-label={`Presentation drawing canvas. Active tool: ${tool}.`}
              aria-describedby="presentation-canvas-status"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endStroke}
              onPointerCancel={cancelActive}
              onPointerLeave={() => {
                if (laser.current) {
                  laser.current.style.opacity = "0";
                }
                if (tool !== "laser") {
                  endStroke();
                }
              }}
            />
            <canvas
              ref={laserTrail}
              className="[pointer-events:none] absolute [inset:0] [z-index:19] [height:100%] [width:100%] [opacity:1] [transition:opacity_0.3s_ease-out]"
              role="img"
              aria-label="Laser pointer trail canvas."
              aria-describedby="presentation-canvas-status"
            />
            <div
              ref={laser}
              className="[pointer-events:none] fixed [z-index:1000] [border-radius:50%] [opacity:0] [box-shadow:0_0_0_3px_rgb(238_61_69_/_28%),_0_0_20px_6px_rgb(238_61_69_/_70%)] [background:#ee3d45] [border:2px_solid_#fff] [transition:opacity_0.1s,_width_0.12s,_height_0.12s]"
              style={{ width: laserMarkerSize, height: laserMarkerSize }}
            />
          </>
        )}
      </section>
    </main>
  );
}
export function PresentationRoute({
  project,
  showExit = true,
  showToolbar = true,
}: {
  project: Project;
  showExit?: boolean;
  showToolbar?: boolean;
}) {
  return (
    <ReactFlowProvider>
      <PresentationView project={project} showExit={showExit} showToolbar={showToolbar} />
    </ReactFlowProvider>
  );
}

export function LivePresentationView({ shareId, projectFromViewPayload }: LivePresentationProps) {
  const [project, setProject] = useState<Project | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing">("loading");
  const [requestedShare, setRequestedShare] = useState(shareId);
  if (requestedShare !== shareId) {
    setRequestedShare(shareId);
    setStatus("loading");
    setProject(null);
  }
  useEffect(() => {
    let active = true;
    Effect.runFork(
      Effect.gen(function* () {
        const payload = yield* fetchLivePresentation(shareId);
        if (!active) {
          return;
        }
        const next = projectFromViewPayload(payload, `live-${shareId}`);
        if (!next) {
          setStatus("missing");
          return;
        }
        setProject(next);
        setStatus("ready");
      }).pipe(
        Effect.catchCause(() =>
          Effect.sync(() => {
            if (active) {
              setStatus("missing");
            }
          }),
        ),
      ),
    );
    return () => {
      active = false;
    };
  }, [shareId, projectFromViewPayload]);
  if (status === "loading") {
    return (
      <ScreenMessage>
        <span>Loading presentation…</span>
      </ScreenMessage>
    );
  }
  if (status === "missing" || !project) {
    return <ScreenStatus>This presentation link is not available.</ScreenStatus>;
  }
  return (
    <ReactFlowProvider>
      <PresentationView project={project} showExit={false} showToolbar={project.presentation === true} />
    </ReactFlowProvider>
  );
}
