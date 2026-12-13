import type { Edge, EdgeTypes, Node, NodeTypes } from "@xyflow/react";
import { Background, ReactFlow, ReactFlowProvider, useReactFlow } from "@xyflow/react";
import {
  ChevronDown,
  Eraser,
  Highlighter,
  MousePointer2,
  PenLine,
  Presentation as PresentationIcon,
  Trash2,
  X,
} from "lucide-react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "../../components/ui/Button";
import { ColorPicker } from "../../components/ui/ColorPicker";
import { Slider } from "../../components/ui/Slider";
import { isHtmlElement } from "../../lib/dom";
import { loadGoogleFontStylesheets } from "../../lib/googleFonts";
import type { CanvasFlow, ConnectionPoint, EdgeData, NodeData, Project, ShapeKind } from "../diagram/types";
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
  connectionPointsFor: (kind: ShapeKind, value?: number) => Array<ConnectionPoint>;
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
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [inkSize, setInkSize] = useState(4);
  const [pencilColor, setPencilColor] = useState("#1f2528");
  const [highlighterColor, setHighlighterColor] = useState("#ffd700");
  const laserMarkerSize = Math.max(12, inkSize * 3);
  const drawing = useRef<HTMLCanvasElement>(null);
  const laserTrail = useRef<HTMLCanvasElement>(null);
  const laser = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const clearAnnotations = useCallback(() => {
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
  }, [nodes, project.edges, connectionPointsFor]);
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
      if (event.key.toLowerCase() === "l") {
        setTool("laser");
      } else if (event.key.toLowerCase() === "p") {
        setTool("pencil");
      } else if (event.key.toLowerCase() === "h") {
        setTool("highlighter");
      } else if (event.key.toLowerCase() === "e") {
        setTool("eraser");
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
  }, [clearAnnotations, showToolbar]);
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
      if (laserTimeout.current !== null) {
        window.clearTimeout(laserTimeout.current);
      }
      if (laserTrailTimeout.current !== null) {
        window.clearTimeout(laserTrailTimeout.current);
      }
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
        if (laser.current) {
          laser.current.style.opacity = "0";
        }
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
      if (laserTimeout.current !== null) {
        window.clearTimeout(laserTimeout.current);
      }
      laserTimeout.current = window.setTimeout(() => {
        if (laser.current) {
          laser.current.style.opacity = "0";
        }
        laserTimeout.current = null;
      }, 1000);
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
      if (laserTimeout.current !== null) {
        window.clearTimeout(laserTimeout.current);
      }
      if (laserTrailTimeout.current !== null) {
        window.clearTimeout(laserTrailTimeout.current);
      }
      if (laserWipeTimeout.current !== null) {
        window.clearTimeout(laserWipeTimeout.current);
      }
      clearTrail();
    };
  }, [inkSize, laserMarkerSize, showToolbar, spaceHeld, tool]);
  const drawPending = () => {
    frame.current = null;
    const point = pendingPoint.current;
    const previous = lastPoint.current;
    const context = drawing.current?.getContext("2d");
    if (!point || !previous || !context) {
      return;
    }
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
  const pointFromEvent = (event: Pick<PointerEvent, "clientX" | "clientY">) => {
    const rect = surface.current?.getBoundingClientRect();
    return rect ? { x: event.clientX - rect.left, y: event.clientY - rect.top } : null;
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (tool === "laser") {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    lastPoint.current = pointFromEvent(event);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const point = pointFromEvent(event);
    if (!point) {
      return;
    }
    if (tool === "laser") {
      if (laser.current) {
        laser.current.style.left = `${event.clientX - laserMarkerSize / 2}px`;
        laser.current.style.top = `${event.clientY - laserMarkerSize / 2}px`;
        laser.current.style.opacity = "1";
      }
      return;
    }
    if (!lastPoint.current) {
      return;
    }
    pendingPoint.current = point;
    if (frame.current === null) {
      frame.current = requestAnimationFrame(drawPending);
    }
  };
  const endStroke = () => {
    lastPoint.current = null;
    pendingPoint.current = null;
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current);
      frame.current = null;
    }
  };
  const presentationNodes = nodes;
  return (
    <main className="presentation-shell relative flex [height:100vh] [min-height:100dvh] [width:100vw] [min-width:0] flex-col overflow-hidden [background:#f7fafb]">
      {showToolbar && (
        <header className="presentation-chrome" aria-label="Presentation controls">
          <div className="presentation-project-name" title={project.name}>
            <PresentationIcon size={16} aria-hidden="true" />
            <strong>{project.name}</strong>
          </div>
          {showExit && (
            <Button
              variant="bare"
              className="presentation-close"
              type="button"
              onClick={() => window.close()}
              aria-label="Close presentation"
              title="Close presentation"
            >
              <X size={18} aria-hidden="true" />
            </Button>
          )}
          <div
            className={`presentation-toolbar${panelCollapsed ? " collapsed" : ""}`}
            role="toolbar"
            aria-label="Presentation tools"
          >
            <div className="presentation-tools" id="presentation-tool-content">
              <Button
                variant="bare"
                type="button"
                className={`presentation-tool-button${tool === "laser" ? " active" : ""}`}
                onClick={() => setTool("laser")}
                title="Laser pointer (L)"
                aria-label="Laser pointer"
                aria-pressed={tool === "laser"}
              >
                <MousePointer2 size={19} aria-hidden="true" />
                <span className="presentation-tool-shortcut" aria-hidden="true">
                  L
                </span>
              </Button>
              <Button
                variant="bare"
                type="button"
                className={`presentation-tool-button${tool === "pencil" ? " active" : ""}`}
                onClick={() => setTool("pencil")}
                title="Pencil (P)"
                aria-label="Pencil"
                aria-pressed={tool === "pencil"}
              >
                <PenLine size={19} aria-hidden="true" />
                <span className="presentation-tool-shortcut" aria-hidden="true">
                  P
                </span>
              </Button>
              <Button
                variant="bare"
                type="button"
                className={`presentation-tool-button${tool === "highlighter" ? " active" : ""}`}
                onClick={() => setTool("highlighter")}
                title="Highlighter (H)"
                aria-label="Highlighter"
                aria-pressed={tool === "highlighter"}
              >
                <Highlighter size={19} aria-hidden="true" />
                <span className="presentation-tool-shortcut" aria-hidden="true">
                  H
                </span>
              </Button>
              <Button
                variant="bare"
                type="button"
                className={`presentation-tool-button${tool === "eraser" ? " active" : ""}`}
                onClick={() => setTool("eraser")}
                title="Eraser (E)"
                aria-label="Eraser"
                aria-pressed={tool === "eraser"}
              >
                <Eraser size={19} aria-hidden="true" />
                <span className="presentation-tool-shortcut" aria-hidden="true">
                  E
                </span>
              </Button>
              <Button
                variant="bare"
                className="presentation-clear"
                type="button"
                onClick={clearAnnotations}
                title="Delete annotations (C)"
                aria-label="Delete annotations"
              >
                <Trash2 size={17} aria-hidden="true" />
                <span className="presentation-tool-shortcut" aria-hidden="true">
                  C
                </span>
              </Button>
              <span className="presentation-divider" aria-hidden="true" />
              <div className="presentation-color" role="group" aria-label="Annotation color">
                <ColorPicker
                  className="presentation-color-picker"
                  aria-label="Annotation color"
                  showOpacity={false}
                  value={tool === "highlighter" ? highlighterColor : pencilColor}
                  disabled={tool === "laser" || tool === "eraser"}
                  onChange={(color) => (tool === "highlighter" ? setHighlighterColor(color) : setPencilColor(color))}
                />
              </div>
              <label className="presentation-thickness">
                <Slider
                  className="presentation-size-slider"
                  aria-label="Annotation size"
                  min="1"
                  max="16"
                  value={inkSize}
                  onChange={(event) => setInkSize(+event.target.value)}
                />
                <b>{inkSize}px</b>
              </label>
              <span className="presentation-divider" aria-hidden="true" />
            </div>
            <Button
              variant="bare"
              className="presentation-panel-toggle"
              type="button"
              onClick={() => setPanelCollapsed((collapsed) => !collapsed)}
              aria-label={panelCollapsed ? "Expand presentation controls" : "Collapse presentation controls"}
              title={panelCollapsed ? "Expand controls" : "Collapse controls"}
              aria-expanded={!panelCollapsed}
              aria-controls="presentation-tool-content"
            >
              <ChevronDown size={18} aria-hidden="true" />
            </Button>
          </div>
        </header>
      )}
      <section
        className="presentation-stage relative [min-height:0] [min-width:0] flex-1 [touch-action:none] overflow-hidden"
        ref={surface}
        onPointerMove={showToolbar && tool === "laser" ? onPointerMove : undefined}
        onPointerLeave={() => {
          if (laser.current) {
            laser.current.style.opacity = "0";
          }
        }}
      >
        <ReactFlow
          className="presentation-flow [height:100%] [width:100%]"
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
            <p
              id="presentation-canvas-status"
              className="sr-only absolute [margin:-1px] [height:1px] [width:1px] overflow-hidden [padding:0] whitespace-nowrap [border:0] [clip:rect(0,_0,_0,_0)]"
              role="status"
              aria-live="polite"
            >
              Active presentation tool: {tool}.{" "}
              {spaceHeld
                ? "Canvas navigation is enabled while Space is held."
                : tool === "laser"
                  ? "Laser pointer mode is active."
                  : "Drawing mode is active."}
            </p>
            <canvas
              ref={drawing}
              className={`presentation-ink [pointer-events:none] absolute [inset:0] [z-index:20] [height:100%] [width:100%] [touch-action:none] ${spaceHeld ? "space-held" : tool === "laser" ? "laser-active" : "drawing"}`}
              role="img"
              aria-label={`Presentation drawing canvas. Active tool: ${tool}.`}
              aria-describedby="presentation-canvas-status"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endStroke}
              onPointerCancel={endStroke}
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
              className="presentation-laser-trail [pointer-events:none] absolute [inset:0] [z-index:19] [height:100%] [width:100%] [opacity:1] [transition:opacity_0.3s_ease-out]"
              role="img"
              aria-label="Laser pointer trail canvas."
              aria-describedby="presentation-canvas-status"
            />
            <div
              ref={laser}
              className="presentation-laser [pointer-events:none] fixed [z-index:1000] [border-radius:50%] [opacity:0] [box-shadow:0_0_0_3px_rgb(238_61_69_/_28%),_0_0_20px_6px_rgb(238_61_69_/_70%)] [background:#ee3d45] [border:2px_solid_#fff] [transition:opacity_0.1s,_width_0.12s,_height_0.12s]"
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
  const [requestedShare, setRequestedShare] = useState(shareId);
  if (requestedShare !== shareId) {
    setRequestedShare(shareId);
    setStatus("loading");
    setProject(null);
  }
  useEffect(() => {
    let active = true;
    void fetchLivePresentation(shareId)
      .then((payload) => {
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
      })
      .catch(() => {
        if (active) {
          setStatus("missing");
        }
      });
    return () => {
      active = false;
    };
  }, [shareId, projectFromViewPayload]);
  if (status === "loading") {
    return (
      <div className="auth-loading grid [height:100vh] [width:100%] [place-items:center] text-center [font-size:16px] [color:#55727a] [background:#f5f7f7]">
        <span>Loading presentation…</span>
      </div>
    );
  }
  if (status === "missing" || !project) {
    return <div className="presentation-missing">This presentation link is not available.</div>;
  }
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
