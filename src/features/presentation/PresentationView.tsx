import {
  Background,
  type EdgeTypes,
  MiniMap,
  type Node,
  type NodeTypes,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import {
  ChevronDown,
  ChevronUp,
  Eraser,
  Highlighter,
  PenLine,
  Presentation as PresentationIcon,
  X,
} from "lucide-react";
import type * as React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CanvasFlow, ConnectionPoint, NodeData, Project, ShapeKind } from "../diagram/types";
import { fetchLivePresentation } from "../projects/project-api";

export type UseCanvasWheelNavigation = (
  reactFlow: CanvasFlow,
  target: { current: HTMLElement | null },
  minZoom: number,
  maxZoom: number,
) => void;

export type PresentationDependencies = {
  nodeTypes: NodeTypes;
  edgeTypes: EdgeTypes;
  useCanvasWheelNavigation: UseCanvasWheelNavigation;
  connectionPointsFor: (kind: ShapeKind, value?: number) => ConnectionPoint[];
};

type LivePresentationProps = PresentationDependencies & {
  shareId: string;
  projectFromViewPayload: (payload: unknown, id: string) => Project | null;
};

type PresentationTool = "laser" | "pencil" | "highlighter" | "eraser";
export function PresentationView({
  project,
  showExit = true,
  showToolbar = true,
  nodeTypes,
  edgeTypes,
  useCanvasWheelNavigation,
  connectionPointsFor,
}: PresentationDependencies & {
  project: Project;
  showExit?: boolean;
  showToolbar?: boolean;
}) {
  const reactFlow = useReactFlow();
  const [tool, setTool] = useState<PresentationTool>("laser");
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [inkSize, setInkSize] = useState(4);
  const [pencilColor, setPencilColor] = useState("#1f2528");
  const [highlighterColor, setHighlighterColor] = useState("#ffd700");
  const [toolbarCollapsed, setToolbarCollapsed] = useState(false);
  const laserMarkerSize = Math.max(12, inkSize * 3);
  const drawing = useRef<HTMLCanvasElement>(null);
  const laserTrail = useRef<HTMLCanvasElement>(null);
  const laser = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  useCanvasWheelNavigation(reactFlow, surface, 0.5, 2);
  const lastPoint = useRef<{ x: number; y: number } | null>(null);
  const pendingPoint = useRef<{ x: number; y: number } | null>(null);
  const frame = useRef<number | null>(null);
  const laserTimeout = useRef<number | null>(null);
  const laserTrailTimeout = useRef<number | null>(null);
  const laserWipeTimeout = useRef<number | null>(null);
  const laserLastPoint = useRef<{ x: number; y: number } | null>(null);
  const nodes = useMemo(() => {
    const byId = new Map(project.nodes.map((node) => [node.id, node]));
    const absolutePositions = new Map<string, { x: number; y: number }>();
    const getAbsolutePosition = (node: Node<NodeData>, visiting = new Set<string>()): { x: number; y: number } => {
      const cached = absolutePositions.get(node.id);
      if (cached) return cached;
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
        return {
          ...flatNode,
          position: getAbsolutePosition(node),
          width: Number(node.style?.width ?? node.data.width ?? 170),
          height: Number(node.style?.height ?? node.data.height ?? 76),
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
      if (!handle) return true;
      const node = nodesById.get(nodeId);
      if (!node) return false;
      if (node.data.kind === "line") return type === "source" ? handle === "end" : handle === "start";
      const points = connectionPointsFor(node.data.kind, node.data.connectionPoints);
      return points.some((point) => (type === "source" ? point.id === handle : `${point.id}-target` === handle));
    };
    return project.edges
      .filter((edge) => nodesById.has(edge.source) && nodesById.has(edge.target))
      .map(({ sourceHandle, targetHandle, ...edge }) => ({
        ...edge,
        ...(sourceHandle !== undefined && isValidHandle(edge.source, sourceHandle, "source") ? { sourceHandle } : {}),
        ...(targetHandle !== undefined && isValidHandle(edge.target, targetHandle, "target") ? { targetHandle } : {}),
        selectable: false,
        deletable: false,
        focusable: false,
        selected: false,
      }));
  }, [nodes, project.edges, connectionPointsFor]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "Space") setSpaceHeld(true);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") setSpaceHeld(false);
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
  useEffect(() => {
    if (!showToolbar) return;
    const onShortcut = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      )
        return;
      if (event.key.toLowerCase() === "l") setTool("laser");
      else if (event.key.toLowerCase() === "p") setTool("pencil");
      else if (event.key.toLowerCase() === "h") setTool("highlighter");
      else if (event.key.toLowerCase() === "e") setTool("eraser");
      else if (event.key === "[") setInkSize((size) => Math.max(1, size - 1));
      else if (event.key === "]") setInkSize((size) => Math.min(16, size + 1));
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, [showToolbar]);
  useEffect(() => {
    const canvas = drawing.current;
    const trail = laserTrail.current;
    const host = surface.current;
    if (!canvas || !trail || !host) return;
    const resize = () => {
      const rect = host.getBoundingClientRect(),
        ratio = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.floor(rect.width * ratio));
      canvas.height = Math.max(1, Math.floor(rect.height * ratio));
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      const canvasContext = canvas.getContext("2d");
      canvasContext?.resetTransform();
      canvasContext?.scale(ratio, ratio);
      trail.width = Math.max(1, Math.floor(rect.width * ratio));
      trail.height = Math.max(1, Math.floor(rect.height * ratio));
      trail.style.width = `${rect.width}px`;
      trail.style.height = `${rect.height}px`;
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
    if (!showToolbar) return;
    const clearTrail = (animate = false) => {
      const trail = laserTrail.current;
      if (!trail) return;
      if (!animate && laserWipeTimeout.current !== null) {
        window.clearTimeout(laserWipeTimeout.current);
        laserWipeTimeout.current = null;
      }
      if (animate) {
        trail.style.opacity = "0";
        if (laserWipeTimeout.current !== null) window.clearTimeout(laserWipeTimeout.current);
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
      if (laser.current) laser.current.style.opacity = "0";
      if (laserTimeout.current !== null) window.clearTimeout(laserTimeout.current);
      if (laserTrailTimeout.current !== null) window.clearTimeout(laserTrailTimeout.current);
      clearTrail();
      return;
    }
    const move = (event: PointerEvent) => {
      const rect = surface.current?.getBoundingClientRect();
      if (
        !rect ||
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      ) {
        if (laser.current) laser.current.style.opacity = "0";
        return;
      }
      const currentPoint = { x: event.clientX - rect.left, y: event.clientY - rect.top },
        isDrawing = (event.buttons & 1) === 1;
      if (isDrawing) {
        const previousPoint = laserLastPoint.current,
          context = laserTrail.current?.getContext("2d");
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
          if (laserTrail.current) laserTrail.current.style.opacity = "1";
        }
        laserLastPoint.current = currentPoint;
      } else laserLastPoint.current = null;
      if (laser.current) {
        laser.current.style.left = `${event.clientX - laserMarkerSize / 2}px`;
        laser.current.style.top = `${event.clientY - laserMarkerSize / 2}px`;
        laser.current.style.opacity = "1";
      }
      if (laserTimeout.current !== null) window.clearTimeout(laserTimeout.current);
      laserTimeout.current = window.setTimeout(() => {
        if (laser.current) laser.current.style.opacity = "0";
        laserTimeout.current = null;
      }, 1000);
      if (isDrawing) {
        if (laserTrailTimeout.current !== null) window.clearTimeout(laserTrailTimeout.current);
        laserTrailTimeout.current = window.setTimeout(() => {
          clearTrail(true);
          laserTrailTimeout.current = null;
        }, 1000);
      }
    };
    window.addEventListener("pointermove", move);
    return () => {
      window.removeEventListener("pointermove", move);
      if (laserTimeout.current !== null) window.clearTimeout(laserTimeout.current);
      if (laserTrailTimeout.current !== null) window.clearTimeout(laserTrailTimeout.current);
      if (laserWipeTimeout.current !== null) window.clearTimeout(laserWipeTimeout.current);
      clearTrail();
    };
  }, [inkSize, laserMarkerSize, showToolbar, spaceHeld, tool]);
  const drawPending = () => {
    frame.current = null;
    const point = pendingPoint.current,
      previous = lastPoint.current,
      context = drawing.current?.getContext("2d");
    if (!point || !previous || !context) return;
    context.save();
    context.strokeStyle =
      tool === "highlighter" ? `${highlighterColor}5c` : tool === "eraser" ? "rgba(0,0,0,1)" : pencilColor;
    context.lineWidth = tool === "highlighter" ? inkSize * 4 : tool === "eraser" ? inkSize * 3 : inkSize;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.globalCompositeOperation = tool === "eraser" ? "destination-out" : "source-over";
    context.beginPath();
    context.moveTo(previous.x, previous.y);
    context.lineTo(point.x, point.y);
    context.stroke();
    context.restore();
    lastPoint.current = point;
    pendingPoint.current = null;
  };
  const pointFromEvent = (event: React.PointerEvent) => {
    const rect = surface.current?.getBoundingClientRect();
    return rect ? { x: event.clientX - rect.left, y: event.clientY - rect.top } : null;
  };
  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (tool === "laser") return;
    event.currentTarget.setPointerCapture(event.pointerId);
    lastPoint.current = pointFromEvent(event);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const point = pointFromEvent(event);
    if (!point) return;
    if (tool === "laser") {
      if (laser.current) {
        laser.current.style.left = `${event.clientX - laserMarkerSize / 2}px`;
        laser.current.style.top = `${event.clientY - laserMarkerSize / 2}px`;
        laser.current.style.opacity = "1";
      }
      return;
    }
    if (!lastPoint.current) return;
    pendingPoint.current = point;
    if (frame.current === null) frame.current = requestAnimationFrame(drawPending);
  };
  const endStroke = () => {
    lastPoint.current = null;
    pendingPoint.current = null;
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current);
      frame.current = null;
    }
  };
  const clearAnnotations = () => {
    const context = drawing.current?.getContext("2d");
    if (context && drawing.current) context.clearRect(0, 0, drawing.current.width, drawing.current.height);
    const trailContext = laserTrail.current?.getContext("2d");
    if (trailContext && laserTrail.current)
      trailContext.clearRect(0, 0, laserTrail.current.width, laserTrail.current.height);
  };
  const presentationNodes = nodes;
  return (
    <main className="presentation-shell">
      {showToolbar && (
        <header className={`presentation-toolbar ${toolbarCollapsed ? "collapsed" : ""}`}>
          <div className="presentation-brand">
            <PresentationIcon size={17} />
            <strong>{project.name}</strong>
          </div>
          <div className="presentation-tools">
            <button
              type="button"
              className={tool === "laser" ? "active laser-tool" : ""}
              onClick={() => setTool("laser")}
              title="Red laser pointer (L)"
            >
              <span className="laser-tool-dot" /> Laser
            </button>
            <button
              type="button"
              className={tool === "pencil" ? "active" : ""}
              onClick={() => setTool("pencil")}
              title="Pencil (P)"
            >
              <PenLine size={15} /> Pencil
            </button>
            <button
              type="button"
              className={tool === "highlighter" ? "active" : ""}
              onClick={() => setTool("highlighter")}
              title="Highlighter (H)"
            >
              <Highlighter size={15} /> Highlighter
            </button>
            <button
              type="button"
              className={tool === "eraser" ? "active" : ""}
              onClick={() => setTool("eraser")}
              title="Eraser (E)"
            >
              <Eraser size={15} /> Eraser
            </button>
            <span className="presentation-divider" />
            <label className="presentation-color">
              Color{" "}
              <input
                type="color"
                value={tool === "highlighter" ? highlighterColor : pencilColor}
                disabled={tool === "laser" || tool === "eraser"}
                onChange={(event) =>
                  tool === "highlighter" ? setHighlighterColor(event.target.value) : setPencilColor(event.target.value)
                }
              />
            </label>
            <label className="presentation-thickness">
              Size{" "}
              <input
                type="range"
                min="1"
                max="16"
                value={inkSize}
                onChange={(event) => setInkSize(+event.target.value)}
              />
              <b>{inkSize}px</b>
              <small>[ ]</small>
            </label>
            <button type="button" onClick={clearAnnotations} title="Clear annotations">
              <Eraser size={15} /> Clear
            </button>
            {showExit && (
              <>
                <span className="presentation-divider" />
                <button
                  type="button"
                  className="presentation-exit"
                  onClick={() => window.close()}
                  title="Close presentation"
                >
                  <X size={16} /> Exit
                </button>
              </>
            )}
            <button
              type="button"
              className="presentation-collapse"
              onClick={() => setToolbarCollapsed((collapsed) => !collapsed)}
              title={toolbarCollapsed ? "Expand toolbar" : "Collapse toolbar"}
            >
              {toolbarCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
            </button>
          </div>
        </header>
      )}
      <section
        className="presentation-stage"
        ref={surface}
        onPointerMove={showToolbar && tool === "laser" ? onPointerMove : undefined}
        onPointerLeave={() => {
          if (laser.current) laser.current.style.opacity = "0";
        }}
      >
        <ReactFlow
          className="presentation-flow"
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
          <MiniMap
            className="presentation-minimap"
            pannable
            zoomable
            nodeColor={(node) => (node.data as NodeData).fill}
            maskColor="rgba(248,250,252,.78)"
          />
        </ReactFlow>
        {showToolbar && (
          <>
            <p id="presentation-canvas-status" className="sr-only" role="status" aria-live="polite">
              Active presentation tool: {tool}.{" "}
              {spaceHeld
                ? "Canvas navigation is enabled while Space is held."
                : tool === "laser"
                  ? "Laser pointer mode is active."
                  : "Drawing mode is active."}
            </p>
            <canvas
              ref={drawing}
              className={`presentation-ink ${spaceHeld ? "space-held" : tool === "laser" ? "laser-active" : "drawing"}`}
              role="img"
              aria-label={`Presentation drawing canvas. Active tool: ${tool}.`}
              aria-describedby="presentation-canvas-status"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endStroke}
              onPointerCancel={endStroke}
              onPointerLeave={() => {
                if (laser.current) laser.current.style.opacity = "0";
                if (tool !== "laser") endStroke();
              }}
            />
            <canvas
              ref={laserTrail}
              className="presentation-laser-trail"
              role="img"
              aria-label="Laser pointer trail canvas."
              aria-describedby="presentation-canvas-status"
            />
            <div
              ref={laser}
              className="presentation-laser"
              style={{ width: laserMarkerSize, height: laserMarkerSize }}
            />
          </>
        )}
      </section>
    </main>
  );
}
export function LivePresentationView({ shareId, projectFromViewPayload, ...dependencies }: LivePresentationProps) {
  const [project, setProject] = useState<Project | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing">("loading");
  useEffect(() => {
    let active = true;
    setStatus("loading");
    setProject(null);
    void fetchLivePresentation(shareId)
      .then((payload) => {
        if (!active) return;
        const next = projectFromViewPayload(payload, `live-${shareId}`);
        if (!next) {
          setStatus("missing");
          return;
        }
        setProject(next);
        setStatus("ready");
      })
      .catch(() => {
        if (active) setStatus("missing");
      });
    return () => {
      active = false;
    };
  }, [shareId, projectFromViewPayload]);
  if (status === "loading")
    return (
      <div className="auth-loading">
        <span>Loading presentation…</span>
      </div>
    );
  if (status === "missing" || !project)
    return <div className="presentation-missing">This presentation link is not available.</div>;
  return (
    <ReactFlowProvider>
      <PresentationView
        project={project}
        showExit={false}
        showToolbar={project.presentation === true}
        {...dependencies}
      />
    </ReactFlowProvider>
  );
}
