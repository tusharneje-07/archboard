import type { Connection, Edge, Node, Viewport } from "@xyflow/react";
import {
  addEdge,
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  reconnectEdge,
  SelectionMode,
  useEdgesState,
  useNodesState,
  useReactFlow,
  useViewport,
  ViewportPortal,
} from "@xyflow/react";
import { Effect, Fiber, Schema } from "effect";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Code2,
  Copy,
  Download,
  FileJson,
  Hand,
  ImagePlus,
  Link2,
  LogIn,
  Maximize2,
  Minimize2,
  Minus,
  Map as MapIcon,
  MousePointer2,
  PanelRight,
  Plus,
  Presentation as PresentationIcon,
  RefreshCw,
  Share2,
  Settings2,
  Trash2,
  Undo2,
  Redo2,
  Upload,
  X,
} from "lucide-react";
import md5 from "md5";
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { lazy, Suspense, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";

import { NounProjectAiIcon } from "@/components/ui/NounProjectAiIcon";
import { CollaboratorAvatars } from "@/features/collaboration/CollaboratorAvatars";
import { RemoteCursors } from "@/features/collaboration/RemoteCursors";
import { getLocalTunnelConfig, isRemoteBrowserHost } from "@/features/collaboration/tunnelConfig";
import { useCollaboration } from "@/features/collaboration/useCollaboration";
import type { ProjectSave } from "@/features/projects/latestProjectSave";
import { useProjectPersistence } from "@/features/projects/useProjectPersistence";

import { Button } from "../../components/ui/Button";
import { Checkbox } from "../../components/ui/Checkbox";
import { Eyebrow } from "../../components/ui/Eyebrow";
import { Heading } from "../../components/ui/Heading";
import { Select } from "../../components/ui/Select";
import { Slider } from "../../components/ui/Slider";
import { Text } from "../../components/ui/Text";
import { useLatestValue } from "../../components/useLatestValue";
import { isDomNode, isElement } from "../../lib/dom";
import { logger } from "../../lib/logger";
import type { Metadata } from "../../lib/validation";
import { isError, isRecord } from "../../lib/validation";
import { ASSISTANT_OPERATIONS_ENABLED } from "../assistant/assistant.constants";
import type { AssistantShapeMention } from "../assistant/AssistantChat";
import { AssistantWorkingOverlay } from "../assistant/AssistantWorkingOverlay";
import { connectionPointCount } from "../diagram/dataSchemas";
import { drawScribbleTrail, hitTestNodeSegment, pointInBounds } from "../diagram/eraser";
import { flowClassName } from "../diagram/flowStyles";
import { buildFreehandPathData, isPenPressure } from "../diagram/freehand";
import { ProjectRequestError } from "../projects/projectRequest";
import { copyText, copyPng } from "./clipboard";
import { InspectorTabButton } from "./InspectorField";
import { EditorError, EditorHint } from "./InspectorLayout";
const AssistantPanel = lazy(() => import("../assistant/AssistantPanel").then((m) => ({ default: m.AssistantPanel })));
import { useAssistantChat } from "../assistant/useAssistantChat";
import { useAssistantPopupControls } from "../assistant/useAssistantPopupControls";
import type { DiagramReference } from "../diagram/diagram";
import { applyDiagramPatch, diagramSchema, readDiagram } from "../diagram/diagram";
import { edgeTypes, nodeTypes } from "../diagram/diagramNodeTypes";
import {
  absoluteNodePosition,
  baseData,
  collectDescendantNodeIds,
  normalizeDiagramEdges,
  normalizeDiagramNodes,
  normalizeDiamondNode,
  normalizeNodeDimensions,
  positionNodeInFrame,
  remapConnectionHandles,
  useCanvasWheelNavigation,
  useInitialFocus,
} from "../diagram/editorModel";
import {
  extractSvgMarkup,
  readImageUpload,
  imageUploadFromSvg,
  withUploadedImage,
  withoutImageContent,
} from "../diagram/imageUpload";
import type { UploadedImage } from "../diagram/imageUpload";
import { lineConnectorData, lineNodePatch } from "../diagram/lineData";
import type { EdgeData, NodeData, Project, ShapeKind } from "../diagram/types";
import { CollaboratorsSharePanel } from "../projects/CollaboratorsSharePanel";
import { LocalTunnelSharePanel } from "../projects/LocalTunnelSharePanel";
import type { ShareFormat } from "../projects/project-api";
import {
  deleteProjectShare,
  getLiveShareSettings,
  getProjectShares,
  saveProjectShare,
  shareFormatSchema,
  confirmLiveShareSettings,
} from "../projects/project-api";
import type {
  AssistantRenderOptions,
  ExportFormat,
  ExportSettings,
  InspectorScrollPositions,
  InspectorTab,
} from "../projects/projectStorage";
import {
  clampExportMargin,
  escapeHtmlAttribute,
  exportSettingsKey,
  limitProjectName,
  MAX_PROJECT_NAME_LENGTH,
  navigate,
  readExportSettings,
  readInspectorScrollPositions,
  readInspectorTab,
  renameProjectRecord,
  useDiagram,
  writeInspectorScrollPositions,
  writeInspectorTab,
} from "../projects/projectStorage";
import { readLocalSkills } from "../skills/skills-storage";
import { SKILL_DOWNLOADS } from "../skills/skills.constants";
import { useRenderedTheme } from "../themes/renderedColors";
import {
  readCanvasBackgroundColorPreference,
  readCanvasGridStylePreference,
  writeCanvasBackgroundColorPreference,
  writeCanvasGridStylePreference,
} from "./canvasPreferences";
import { CanvasToolbar, canvasToolShortcuts, PencilOptionsPanel } from "./CanvasToolbar";
import type { CanvasTool, PencilSettings } from "./CanvasToolbar";
import { CodeEditor } from "./CodeEditor";
import type { CodeEditorHandle } from "./CodeEditor";
import type { NodeUpdate } from "./InspectorPanels";
import { AppearancePanel, ConnectorPanel, Field, Layers, TextPanel, ThemePanel } from "./InspectorPanels";
import { InvertedCanvasCursor } from "./InvertedCanvasCursor";
import {
  getShapeStylePreset,
  readKeepShapePropertiesPreference,
  recordShapeStylePreset,
  writeKeepShapePropertiesPreference,
} from "./shapePreferences";
import { TrialFeaturePrompt } from "./TrialFeaturePrompt";
import { WorkspaceMenu } from "./WorkspaceMenu";

const waitForCanvasRender = () =>
  new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(fallback);
      resolve();
    };
    const fallback = window.setTimeout(finish, 100);
    requestAnimationFrame(() => requestAnimationFrame(finish));
  });

const missingExportImageOptions = {
  imagePlaceholder: "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=",
  onImageErrorHandler: () => undefined,
};

const safeMermaidId = (id: string, index: number) => {
  const clean = id.replaceAll(/[^A-Za-z0-9_]/g, "_");
  return /^[_A-Za-z]/.test(clean) ? clean : `node_${index}_${clean || index}`;
};
const ARCHBOARD_SHAPES_CLIPBOARD_TYPE = "application/x-archboard-shapes";

const cleanMermaidText = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("{", "&#123;")
    .replaceAll("}", "&#125;")
    .replaceAll("[", "&#91;")
    .replaceAll("]", "&#93;")
    .replaceAll("\n", "<br/>")
    .trim();

const parseDiagramJson = (source: string) => {
  const value: unknown = JSON.parse(source);
  if (!isRecord(value) || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) {
    throw new Error("JSON must contain nodes and edges arrays.");
  }
  return {
    nodes: normalizeDiagramNodes(value.nodes),
    edges: normalizeDiagramEdges(value.edges),
  };
};

const LIVE_JSON_APPLY_DELAY_MS = 350;

const mermaidDiagram = (nodes: Array<Node<NodeData>>, edges: Array<Edge<EdgeData>>) => {
  const ids = new Map(nodes.map((node, index) => [node.id, safeMermaidId(node.id, index)]));
  const lines = ["flowchart TB"];
  nodes.forEach((node) => {
    const id = required(ids.get(node.id), "Missing node id mapping");
    const label = cleanMermaidText(node.data.label || node.id);
    const kind = node.data.kind;
    if (kind === "container") {
      lines.push(`  subgraph ${id}["${label}"]`);
      nodes
        .filter((child) => child.parentId === node.id)
        .forEach((child) => {
          const childId = required(ids.get(child.id), "Missing node id mapping");
          const childLabel = cleanMermaidText(child.data.label || child.id);
          if (child.data.kind === "ellipse") {
            lines.push(`    ${childId}(["${childLabel}"])`);
          } else if (child.data.kind === "diamond") {
            lines.push(`    ${childId}{"${childLabel}"}`);
          } else {
            lines.push(`    ${childId}["${childLabel}"]`);
          }
        });
      lines.push("  end");
    } else if (!node.parentId) {
      if (kind === "ellipse") {
        lines.push(`  ${id}(["${label}"])`);
      } else if (kind === "diamond") {
        lines.push(`  ${id}{"${label}"}`);
      } else {
        lines.push(`  ${id}["${label}"]`);
      }
    }
  });

  edges.forEach((edge) => {
    const source = ids.get(edge.source);
    const target = ids.get(edge.target);
    if (!source || !target) {
      return;
    }
    const label = edge.data?.label ? `|${cleanMermaidText(edge.data.label)}|` : "";
    if (edge.data?.arrow === "double") {
      lines.push(`  ${source} <--${label}--> ${target}`);
    } else if (edge.data?.arrow === "none") {
      lines.push(`  ${source} ---${label} ${target}`);
    } else {
      lines.push(`  ${source} -->${label} ${target}`);
    }
  });
  return lines.join("\n");
};

const sourcePosition = (source: string, index: number): [number, number] => {
  const before = source.slice(0, index);
  return [before.split("\n").length - 1, index - before.lastIndexOf("\n") - 1];
};

function ReferenceImageLayer({
  reference,
  visible,
  onDimensions,
}: {
  reference: DiagramReference | null;
  visible: boolean;
  onDimensions: (width: number, height: number) => void;
}) {
  if (!reference || !visible) {
    return null;
  }
  return (
    <ViewportPortal>
      <img
        className="diagram-reference-layer pointer-events-none absolute -z-1 block [max-height:none] [max-width:none] object-fill select-none [border:0]"
        src={reference.src}
        alt=""
        draggable={false}
        style={{
          left: reference.position.x,
          top: reference.position.y,
          width: reference.width && reference.height ? reference.width : undefined,
          height: reference.width && reference.height ? reference.height : undefined,
          opacity: reference.opacity,
        }}
        onLoad={(event) => {
          const image = event.currentTarget;
          if (image.naturalWidth !== reference.width || image.naturalHeight !== reference.height) {
            onDimensions(image.naturalWidth, image.naturalHeight);
          }
        }}
      />
    </ViewportPortal>
  );
}

function getTextOverflowNodeIds(root: HTMLElement | null) {
  if (!root) {
    return [];
  }
  return [...root.querySelectorAll<HTMLElement>(".react-flow__node[data-id]")].flatMap((node) => {
    const copy = node.querySelector<HTMLElement>(".node-copy");
    if (!copy) {
      return [];
    }
    const nodeRect =
      node.querySelector<HTMLElement>(".diagram-node")?.getBoundingClientRect() ?? node.getBoundingClientRect();
    const copyRect = copy.getBoundingClientRect();
    const overflow =
      copy.scrollWidth > copy.clientWidth + 1 ||
      copy.scrollHeight > copy.clientHeight + 1 ||
      copyRect.left < nodeRect.left - 1 ||
      copyRect.right > nodeRect.right + 1 ||
      copyRect.top < nodeRect.top - 1 ||
      copyRect.bottom > nodeRect.bottom + 1;
    const id = node.dataset.id;
    return overflow && id ? [id] : [];
  });
}

function required<T>(value: T | null | undefined, message: string): NonNullable<T> {
  if (value === null || value === undefined) {
    throw new Error(message);
  }
  return value;
}

type CanvasPoint = { x: number; y: number };
type DrawingGesture = {
  pointerId: number;
  tool: CanvasTool;
  flowStart: CanvasPoint;
  flowEnd: CanvasPoint;
  screenStart: CanvasPoint;
  screenEnd: CanvasPoint;
  constrain: boolean;
  flowPoints?: Array<{ x: number; y: number; pressure?: number }>;
  screenPoints?: Array<{ x: number; y: number; pressure?: number }>;
  isPen?: boolean;
  pencil?: PencilSettings;
};
type ShapePlacement = {
  width?: number;
  height?: number;
  lineArrow?: "none" | "single";
  lineAngle?: number;
  select?: boolean;
  freehand?: {
    points: Array<CanvasPoint>;
    color: string;
    thickness: number;
    style: PencilSettings["style"];
    isHighlighter?: boolean;
    opacity?: number;
  };
};

function snapDrawingPoint(point: CanvasPoint, shouldSnap: boolean): CanvasPoint {
  return shouldSnap ? { x: Math.round(point.x / 16) * 16, y: Math.round(point.y / 16) * 16 } : point;
}

function drawingPreviewStyle(gesture: DrawingGesture): CSSProperties {
  if (gesture.tool === "pencil" || gesture.tool === "highlighter") {
    return {};
  }
  const deltaX = gesture.screenEnd.x - gesture.screenStart.x;
  const deltaY = gesture.screenEnd.y - gesture.screenStart.y;
  if (gesture.tool === "arrow" || gesture.tool === "line") {
    const length = Math.max(16, Math.hypot(deltaX, deltaY));
    const rawAngle = Math.atan2(deltaY, deltaX);
    const angle = gesture.constrain ? Math.round(rawAngle / (Math.PI / 4)) * (Math.PI / 4) : rawAngle;
    return {
      left: (gesture.screenStart.x + gesture.screenEnd.x - length) / 2,
      top: (gesture.screenStart.y + gesture.screenEnd.y) / 2,
      width: length,
      transform: `rotate(${(angle * 180) / Math.PI}deg)`,
    };
  }
  const width = Math.abs(deltaX);
  const height = Math.abs(deltaY);
  const size = gesture.tool === "diamond" || gesture.constrain ? Math.max(width, height, 8) : undefined;
  const center = {
    x: (gesture.screenStart.x + gesture.screenEnd.x) / 2,
    y: (gesture.screenStart.y + gesture.screenEnd.y) / 2,
  };
  return {
    left: size === undefined ? Math.min(gesture.screenStart.x, gesture.screenEnd.x) : center.x - size / 2,
    top: size === undefined ? Math.min(gesture.screenStart.y, gesture.screenEnd.y) : center.y - size / 2,
    width: Math.max(size ?? width, 8),
    height: Math.max(size ?? height, 8),
  };
}

function withSelection<T extends { id: string; selected?: boolean }>(
  items: Array<T>,
  selectedId: string | null,
): Array<T> {
  let changed = false;
  const next = items.map((item) => {
    const selected = selectedId !== null && item.id === selectedId;
    if (Boolean(item.selected) === selected) {
      return item;
    }
    changed = true;
    return { ...item, selected };
  });
  return changed ? next : items;
}

type DrawingPreviewHandle = {
  setPreview: (gesture: DrawingGesture | null) => void;
  updatePencilPath: (gesture: DrawingGesture | null) => void;
  updateEraserTrail: (points: ReadonlyArray<CanvasPoint> | null) => void;
};

type EraserGesture = {
  pointerId: number;
  lastFlowPoint: CanvasPoint;
  trail: Array<CanvasPoint>;
  excludedIds: Set<string>;
  erasingIds: Set<string>;
  frame: number | null;
};

function DrawingPreviewOverlay({ overlayRef }: { overlayRef: RefObject<DrawingPreviewHandle | null> }) {
  const [drawingPreview, setDrawingPreview] = useState<DrawingGesture | null>(null);
  const pencilSvgRef = useRef<SVGSVGElement | null>(null);
  const pencilPathRef = useRef<SVGPathElement | null>(null);
  const eraserCanvasRef = useRef<HTMLCanvasElement | null>(null);
  useImperativeHandle(
    overlayRef,
    () => ({
      setPreview: setDrawingPreview,
      updatePencilPath: (gesture) => {
        const svg = pencilSvgRef.current;
        const path = pencilPathRef.current;
        if (!svg || !path) {
          return;
        }
        if (!gesture || (gesture.tool !== "pencil" && gesture.tool !== "highlighter")) {
          svg.style.display = "none";
          path.setAttribute("d", "");
          return;
        }
        const isHighlighter = gesture.tool === "highlighter";
        const settings =
          gesture.pencil ??
          (isHighlighter
            ? { color: "#FFD700", thickness: 18, style: "solid", opacity: 36 }
            : { color: "#176b7d", thickness: 2, style: "solid", opacity: 100 });
        const opacity = (settings.opacity ?? (isHighlighter ? 36 : 100)) / 100;
        const points = gesture.screenPoints ?? [gesture.screenStart];
        const pathData = buildFreehandPathData(points, {
          strokeWidth: settings.thickness,
          style: settings.style,
          isPen: gesture.isPen ?? false,
          isHighlighter,
          last: false,
        });
        svg.style.display = pathData.d ? "block" : "none";
        path.setAttribute("d", pathData.d);
        if (pathData.mode === "fill") {
          path.setAttribute("fill", settings.color);
          path.setAttribute("fill-opacity", String(opacity));
          path.setAttribute("stroke", "none");
          path.removeAttribute("stroke-opacity");
          path.removeAttribute("stroke-width");
          path.removeAttribute("stroke-dasharray");
        } else {
          path.setAttribute("fill", "none");
          path.removeAttribute("fill-opacity");
          path.setAttribute("stroke", settings.color);
          path.setAttribute("stroke-opacity", String(opacity));
          path.setAttribute("stroke-width", String(pathData.strokeWidth));
          path.setAttribute("stroke-linecap", "round");
          path.setAttribute("stroke-linejoin", "round");
          if (pathData.strokeDasharray) {
            path.setAttribute("stroke-dasharray", pathData.strokeDasharray);
          } else {
            path.removeAttribute("stroke-dasharray");
          }
        }
      },
      updateEraserTrail: (points) => {
        const canvas = eraserCanvasRef.current;
        if (!canvas) {
          return;
        }
        const rect = canvas.parentElement?.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        if (rect) {
          const width = Math.max(1, Math.floor(rect.width * dpr));
          const height = Math.max(1, Math.floor(rect.height * dpr));
          if (canvas.width !== width) {
            canvas.width = width;
          }
          if (canvas.height !== height) {
            canvas.height = height;
          }
        }
        drawScribbleTrail(canvas, points ?? [], "rgba(120, 140, 148, 0.36)", 12);
      },
    }),
    [],
  );

  return (
    <>
      <svg
        ref={pencilSvgRef}
        className="pointer-events-none absolute inset-0 z-[18] hidden h-full w-full overflow-visible [.canvas-stage.exporting_&]:hidden"
        aria-hidden="true"
      >
        <path ref={pencilPathRef} />
      </svg>
      <canvas
        ref={eraserCanvasRef}
        className="pointer-events-none absolute inset-0 z-[18] h-full w-full [.canvas-stage.exporting_&]:hidden"
        aria-hidden="true"
      />
      {drawingPreview &&
        drawingPreview.tool !== "pencil" &&
        drawingPreview.tool !== "highlighter" &&
        drawingPreview.tool !== "eraser" && (
          <div
            className={`pointer-events-none absolute z-[18] box-border [background:rgb(22_135_155_/_12%)] [border:2px_dashed_var(--color-ui-teal-770)] dark:border-ui-teal-610 dark:[background:rgb(74_174_189_/_16%)] [&.drawing-arrow::after]:absolute [&.drawing-arrow::after]:top-[50%] [&.drawing-arrow::after]:right-[-1px] [&.drawing-arrow::after]:h-0 [&.drawing-arrow::after]:w-0 [&.drawing-arrow::after]:[transform:translateY(-50%)] [&.drawing-arrow::after]:[content:''] [&.drawing-arrow::after]:[border-bottom:5px_solid_transparent] [&.drawing-arrow::after]:[border-left:8px_solid_var(--color-ui-teal-770)] [&.drawing-arrow::after]:[border-top:5px_solid_transparent] dark:[&.drawing-arrow::after]:[border-left-color:var(--color-ui-teal-610)] [&.drawing-container]:[background:rgb(22_135_155_/_4%)] dark:[&.drawing-container]:[background:rgb(74_174_189_/_5%)] [&.drawing-diamond]:[clip-path:polygon(50%_0,_100%_50%,_50%_100%,_0_50%)] [&.drawing-ellipse]:rounded-full [&:is(.drawing-arrow,_.drawing-line)]:h-0.5 [&:is(.drawing-arrow,_.drawing-line)]:[transform-origin:center] [&:is(.drawing-arrow,_.drawing-line)]:bg-ui-teal-770 [&:is(.drawing-arrow,_.drawing-line)]:[border:0] dark:[&:is(.drawing-arrow,_.drawing-line)]:bg-ui-teal-610 [.canvas-stage.exporting_&]:hidden drawing-${drawingPreview.tool}`}
            style={drawingPreviewStyle(drawingPreview)}
            aria-hidden="true"
          />
        )}
    </>
  );
}

type EditorProps = {
  project: Project;
  getAccessToken: () => Promise<string | null>;
  syncProjectToRemote: ProjectSave<Project>;
  isDev: boolean;
  isTrial: boolean;
  onSignIn: () => void;
  userId?: string;
  userName?: string;
  userEmail?: string;
};

function changedAssistantNodeIds(
  beforeNodes: Array<Node<NodeData>>,
  afterNodes: Array<Node<NodeData>>,
  beforeEdges: Array<Edge<EdgeData>>,
  afterEdges: Array<Edge<EdgeData>>,
): Array<string> {
  const changed = new Set<string>();
  const previousNodes = new Map(beforeNodes.map((node) => [node.id, node]));
  const nextNodes = new Map(afterNodes.map((node) => [node.id, node]));
  for (const id of new Set([...previousNodes.keys(), ...nextNodes.keys()])) {
    if (JSON.stringify(previousNodes.get(id)) !== JSON.stringify(nextNodes.get(id))) {
      changed.add(id);
    }
  }

  const previousEdges = new Map(beforeEdges.map((edge) => [edge.id, edge]));
  const nextEdges = new Map(afterEdges.map((edge) => [edge.id, edge]));
  for (const id of new Set([...previousEdges.keys(), ...nextEdges.keys()])) {
    if (JSON.stringify(previousEdges.get(id)) === JSON.stringify(nextEdges.get(id))) {
      continue;
    }
    const edge = nextEdges.get(id) ?? previousEdges.get(id);
    if (edge) {
      changed.add(edge.source);
      changed.add(edge.target);
    }
  }
  return [...changed];
}

export function Editor({
  project,
  getAccessToken,
  syncProjectToRemote,
  isDev,
  isTrial,
  onSignIn,
  userId = "",
  userName = "",
  userEmail = "",
}: EditorProps) {
  const hasCoarsePointer = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
  const renderedTheme = useRenderedTheme();
  const documentTitleInputRef = useInitialFocus<HTMLInputElement>();
  const setEditingNodeId = useDiagram((s) => s.setEditingNodeId);
  const snapshot = useDiagram((s) => s.snapshot);
  const undo = useDiagram((s) => s.undo);
  const redo = useDiagram((s) => s.redo);
  const setDiagram = useDiagram((s) => s.setDiagram);
  const [nodes, setNodes, onNodesChange] = useNodesState(project.nodes.map(normalizeDiamondNode));
  const [edges, setEdges, onEdgesChange] = useEdgesState(project.edges);
  const singleLineSelection =
    nodes.filter((node) => node.selected).length === 1 &&
    nodes.some((node) => node.selected && node.data.kind === "line");
  const assistantShapeOptions = useMemo(
    () =>
      nodes.map((node) => ({
        id: node.id,
        name: node.data.label.trim() || node.data.kind,
        kind: node.data.kind,
      })),
    [nodes],
  );
  const referenceImage = useDiagram((s) => s.referenceImage);
  const setReferenceImage = useDiagram((s) => s.setReferenceImage);
  useEffect(() => {
    setReferenceImage(project.referenceImage ?? null);
  }, [project.referenceImage, setReferenceImage]);
  const [referenceVisible, setReferenceVisible] = useState(true);
  const [assistantWorkingNodeIds, setAssistantWorkingNodeIds] = useState<ReadonlyArray<string> | null>(null);
  const assistantDiagramRef = useRef({ nodes, edges, referenceImage, projectName: project.name });
  useLatestValue(assistantDiagramRef, { nodes, edges, referenceImage, projectName: project.name });
  const dispatchAssistantTool = async (name: string, args: Metadata): Promise<Metadata> => {
    const current = assistantDiagramRef.current;
    const diagram = Schema.decodeUnknownSync(diagramSchema)({
      ...current,
      referenceImage: current.referenceImage ?? undefined,
    });
    if (name === "read_diagram") {
      return { ok: true, ...readDiagram(diagram) };
    }
    if (name === "edit_diagram") {
      const result = applyDiagramPatch(diagram, args.patch);
      if (!result.ok) {
        return result;
      }
      const normalizedNodes = normalizeDiagramNodes(result.diagram.nodes);
      const normalizedEdges = normalizeDiagramEdges(result.diagram.edges);
      setAssistantWorkingNodeIds(
        changedAssistantNodeIds(current.nodes, normalizedNodes, current.edges, normalizedEdges),
      );
      snapshot();
      setNodes(normalizedNodes);
      setEdges(normalizedEdges);
      setReferenceImage(result.diagram.referenceImage ?? null);
      try {
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => resolve());
          });
        });
        const overflowNodeIds = getTextOverflowNodeIds(canvas.current);
        return {
          ok: true,
          warnings: overflowNodeIds.length
            ? [
                {
                  code: "text_overflow",
                  ids: overflowNodeIds,
                  message: `Rendered text overflows nodes: ${overflowNodeIds.join(", ")}.`,
                },
              ]
            : [],
          rendererLint: { textOverflowNodeIds: overflowNodeIds },
        };
      } finally {
        setAssistantWorkingNodeIds(null);
      }
    }
    if (name === "look_diagram") {
      if (!assistantImageExportRef.current) {
        return { ok: false, error: "The diagram image exporter is not ready." };
      }
      const region = isRecord(args.region) ? args.region : undefined;
      const width = Math.max(1, Math.round(Number(region?.width ?? args.width ?? 1200)));
      const height = Math.max(1, Math.round(Number(region?.height ?? args.height ?? 800)));
      const scale = Math.max(0.05, Math.min(8, Number(args.scale ?? 1)));
      const originX = Number(region?.x ?? args.originX ?? 0);
      const originY = Number(region?.y ?? args.originY ?? 0);
      const previousReferenceVisibility = referenceVisible;
      const badges: Array<HTMLElement> = [];
      try {
        setReferenceVisible(args.showReference !== false);
        if (args.showIds === true) {
          for (const node of current.nodes) {
            const host = canvas.current?.querySelector<HTMLElement>(
              `.react-flow__node[data-id="${CSS.escape(node.id)}"]`,
            );
            if (!host) {
              continue;
            }
            const badge = document.createElement("span");
            badge.textContent = node.id;
            Object.assign(badge.style, {
              position: "absolute",
              top: "-18px",
              right: "0",
              zIndex: "10000",
              padding: "2px 5px",
              borderRadius: "var(--ui-radius)",
              background: "#17313d",
              color: "white",
              font: "11px monospace",
              pointerEvents: "none",
            });
            host.append(badge);
            badges.push(badge);
          }
        }
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => resolve());
          });
        });
        const image = await assistantImageExportRef.current({ width, height, scale, originX, originY });
        const overflowNodeIds = getTextOverflowNodeIds(canvas.current);
        const transform = assistantTransformRef.current;
        return image
          ? { ok: true, image, width, height, transform, rendererLint: { textOverflowNodeIds: overflowNodeIds } }
          : {
              ok: false,
              error: "Could not render an image of the diagram.",
              expected: "{width?:number,height?:number,scale?:number,originX?:number,originY?:number}",
            };
      } finally {
        badges.forEach((badge) => {
          badge.remove();
        });
        setReferenceVisible(previousReferenceVisibility);
      }
    }
    return { ok: false, error: "Unknown Archboard diagram tool." };
  };
  const assistant = useAssistantChat({
    projectId: project.id,
    projectName: project.name,
    dispatch: dispatchAssistantTool,
  });
  const assistantDraftRef = useRef("");
  const assistantMentionRef = useRef<((name: string) => void) | null>(null);
  const [assistantInitialInput, setAssistantInitialInput] = useState("");
  const [selectedId, setSelectedIdState] = useState(
    () => project.nodes.find((node) => node.selected)?.id ?? project.edges.find((edge) => edge.selected)?.id ?? "",
  );
  const [labelShapeConfigurationTarget, setLabelShapeConfigurationTarget] = useState("");
  const labelShapeConfigurationOpen =
    labelShapeConfigurationTarget !== "" && labelShapeConfigurationTarget === selectedId;
  const setSelectedId = useCallback((id: string) => {
    setLabelShapeConfigurationTarget("");
    setSelectedIdState(id);
  }, []);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(project.name);
  const [tab, setTab] = useState<InspectorTab>(readInspectorTab);
  const [canvasGridStyle, setCanvasGridStyle] = useState(readCanvasGridStylePreference);
  const [canvasBackgroundColor, setCanvasBackgroundColor] = useState(readCanvasBackgroundColorPreference);
  const [keepShapeProperties, setKeepShapeProperties] = useState(readKeepShapePropertiesPreference);
  const [snap] = useState(false);
  const [leftTab, setLeftTab] = useState<"layers" | "code">("layers");
  const [leftPanelOpen, setLeftPanelOpen] = useState(false);
  const [miniMapOpen, setMiniMapOpen] = useState(false);
  const [activeTool, setActiveTool] = useState<CanvasTool>("select");
  const [pencilSettings, setPencilSettings] = useState<PencilSettings>({
    color: "#176b7d",
    thickness: 2,
    style: "solid",
  });
  const [highlighterSettings, setHighlighterSettings] = useState<PencilSettings>({
    color: "#FFD700",
    thickness: 18,
    style: "solid",
    opacity: 36,
  });
  const drawingPreviewRef = useRef<DrawingPreviewHandle | null>(null);
  const pencilPreviewFrame = useRef<number | null>(null);
  const eraserGesture = useRef<EraserGesture | null>(null);
  const draggingSnapshotTaken = useRef(false);
  const [leftWidth, setLeftWidth] = useState(250);
  const [rightWidth, setRightWidth] = useState(250);
  const [assistantPopupOpen, setAssistantPopupOpen] = useState(false);
  const [assistantShapePicking, setAssistantShapePicking] = useState(false);
  const openAssistantPopup = () => {
    setAssistantInitialInput(assistantDraftRef.current);
    assistantPopupControls.prepareToOpen();
    setAssistantPopupOpen(true);
    if (ASSISTANT_OPERATIONS_ENABLED) {
      void assistant.initializeAssistant().catch((error: unknown) => {
        logger.warn("Assistant initialization failed:", error);
      });
    }
  };
  const closeAssistantPopup = () => {
    setAssistantPopupOpen(false);
    setAssistantShapePicking(false);
  };
  const [assistantShapeMentions, setAssistantShapeMentions] = useState<Array<AssistantShapeMention>>([]);
  const handleAssistantInputChange = useCallback(
    (value: string) => {
      assistantDraftRef.current = value;
      setAssistantShapeMentions((mentions) => {
        if (mentions.length === 0) {
          return mentions;
        }
        const next = mentions.filter((mention) => value.includes(`#${mention.name}`));
        return next.length === mentions.length ? mentions : next;
      });
    },
    [setAssistantShapeMentions],
  );
  const [exportOpen, setExportOpen] = useState(false);
  const [exportTab, setExportTab] = useState<"export" | "link" | "share">("export");
  const [exportBusy, setExportBusy] = useState(false);
  const [showExportLoading, setShowExportLoading] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>(() => readExportSettings().format);
  const [exportTransparent, setExportTransparent] = useState(() => readExportSettings().transparent);
  const [exportQuality, setExportQuality] = useState(() => readExportSettings().quality);
  const [exportDpi, setExportDpi] = useState(() => readExportSettings().dpi);
  const [exportMargin, setExportMargin] = useState(() => readExportSettings().margin);
  const [exportPreview, setExportPreview] = useState("");
  const [exportPreviewPending, setExportPreviewLoading] = useState(false);
  const exportPreviewLoading = exportOpen && exportPreviewPending;
  const [exportPreviewFailed, setExportPreviewFailed] = useState(false);
  const [exportPreviewOpen, setExportPreviewOpen] = useState(false);
  const [exportPreviewZoom, setExportPreviewZoom] = useState(100);
  const [liveShareEnabled, setLiveShareEnabled] = useState(false);
  const [liveShareTools, setLiveShareTools] = useState(false);
  const [liveSharePath, setLiveSharePath] = useState("");
  const [liveLoadedKey, setLiveLoadedKey] = useState("");
  const [liveShareBusy, setLiveShareBusy] = useState(false);
  const [liveShareError, setLiveShareError] = useState("");
  const [liveShareCopied, setLiveShareCopied] = useState<"" | "link" | "iframe">("");
  const [copyPngBusy, setCopyPngBusy] = useState(false);
  const [copyPngDone, setCopyPngDone] = useState(false);
  const [shareFormat, setShareFormat] = useState<ShareFormat>("png");
  const [shareUrl, setShareUrl] = useState("");
  const [shareError, setShareError] = useState("");
  const [shareRevision, setShareRevision] = useState("");
  const [shareLoadedKey, setShareLoadedKey] = useState("");
  const [shareBusy, setShareBusy] = useState(false);
  const [shareDeleteBusy, setShareDeleteBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importDragActive, setImportDragActive] = useState(false);
  const [importFileName, setImportFileName] = useState("");
  const [importDraft, setImportDraft] = useState("");
  const [importError, setImportError] = useState("");
  const [codeDraftOverride, setCodeDraftOverride] = useState<{ base: string; value: string; error: string } | null>(
    null,
  );
  const codeApplyTimer = useRef<number | null>(null);
  const pendingCodeApplyDraft = useRef<string | null>(null);
  const [codeFormat, setCodeFormat] = useState<"json" | "mermaid">("json");
  const [codeCopied, setCodeCopied] = useState(false);
  const [codeFullscreen, setCodeFullscreen] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    nodeId: string;
    nodeIds: Array<string>;
  } | null>(null);
  const [codeHighlightId, setCodeHighlightId] = useState("");
  const reactFlow = useReactFlow();
  const viewport = useViewport();
  const canvas = useRef<HTMLDivElement>(null);
  const assistantPopupControls = useAssistantPopupControls(canvas);
  const drawingGesture = useRef<DrawingGesture | null>(null);
  const suppressPaneClick = useRef(false);
  const exportBusyRef = useRef(false);
  const previewOriginalRef = useRef<{
    width: string;
    height: string;
    flex: string;
    overflow: string;
    viewport: Viewport;
  } | null>(null);
  const assistantTransformRef = useRef({ scale: 1, translateX: 0, translateY: 0 });
  const assistantImageExportRef = useRef<((options: AssistantRenderOptions) => Promise<string | null>) | null>(null);
  const latestDiagram = useRef({ nodes, edges });
  useLatestValue(latestDiagram, { nodes, edges });
  const diagramRevision = useCallback(
    (items = nodes, connections = edges) => md5(JSON.stringify({ nodes: items, edges: connections })),
    [nodes, edges],
  );
  const sharedImageStale = useMemo(
    () =>
      Boolean(shareRevision) &&
      ((leftPanelOpen && leftTab === "layers") || exportOpen) &&
      shareRevision !== diagramRevision(),
    [shareRevision, leftPanelOpen, leftTab, exportOpen, diagramRevision],
  );
  const shareKey = `${project.id}:${shareFormat}`;
  const shareLoading = shareLoadedKey !== shareKey;
  const liveKey = project.id;
  const liveShareLoading = liveLoadedKey !== liveKey;
  useEffect(() => {
    if (isTrial) {
      return;
    }
    let active = true;
    const load = Effect.gen(function* () {
      const result = yield* getProjectShares(getAccessToken, project.id);
      if (active) {
        const current = result.shares.find((share) => share.format === shareFormat);
        setShareRevision(current?.revision ?? "");
        setShareUrl(current?.url ?? "");
      }
    }).pipe(Effect.ignore);
    Effect.runFork(
      load.pipe(
        Effect.ensuring(
          Effect.sync(() => {
            if (active) {
              setShareLoadedKey(shareKey);
            }
          }),
        ),
      ),
    );
    return () => {
      active = false;
    };
  }, [getAccessToken, isTrial, project.id, shareFormat, shareKey]);
  useCanvasWheelNavigation(reactFlow, canvas, 0.2, 5);
  const codeEditorRef = useRef<CodeEditorHandle | null>(null);
  const selectionStart = useRef<{ x: number; y: number } | null>(null);
  const layerAnchor = useRef("");
  const inspectorScrollRef = useRef<HTMLDivElement | null>(null);
  const [initialInspectorScroll] = useState(readInspectorScrollPositions);
  const inspectorScrollPositions = useRef<InspectorScrollPositions>(initialInspectorScroll);
  const inspectorScrollSaveTimer = useRef<number | null>(null);
  const saveInspectorScroll = (tabToSave: InspectorTab, top: number) => {
    inspectorScrollPositions.current[tabToSave] = Math.max(0, top);
    if (inspectorScrollSaveTimer.current !== null) {
      window.clearTimeout(inspectorScrollSaveTimer.current);
    }
    inspectorScrollSaveTimer.current = window.setTimeout(() => {
      writeInspectorScrollPositions(inspectorScrollPositions.current);
      inspectorScrollSaveTimer.current = null;
    }, 120);
  };
  useEffect(() => {
    writeInspectorTab(tab);
  }, [tab]);
  useEffect(() => {
    const flush = () => {
      if (inspectorScrollSaveTimer.current !== null) {
        window.clearTimeout(inspectorScrollSaveTimer.current);
        inspectorScrollSaveTimer.current = null;
      }
      writeInspectorScrollPositions(inspectorScrollPositions.current);
    };
    window.addEventListener("beforeunload", flush);
    return () => {
      window.removeEventListener("beforeunload", flush);
      flush();
    };
  }, []);
  useEffect(() => {
    localStorage.setItem(
      exportSettingsKey,
      JSON.stringify({
        format: exportFormat,
        transparent: exportTransparent,
        quality: exportQuality,
        dpi: exportDpi,
        margin: exportMargin,
      } satisfies ExportSettings),
    );
  }, [exportFormat, exportTransparent, exportQuality, exportDpi, exportMargin]);
  useEffect(() => {
    if (isTrial) {
      return;
    }
    let active = true;
    const load = Effect.gen(function* () {
      const settings = yield* getLiveShareSettings(getAccessToken, project.id);
      if (active) {
        setLiveShareEnabled(settings.enabled);
        setLiveShareTools(settings.tools);
        setLiveSharePath(settings.sharePath);
      }
    }).pipe(
      Effect.catch(() =>
        Effect.sync(() => {
          if (active) {
            setLiveShareError("Could not load sharing settings.");
          }
        }),
      ),
    );
    Effect.runFork(
      load.pipe(
        Effect.ensuring(
          Effect.sync(() => {
            if (active) {
              setLiveLoadedKey(liveKey);
            }
          }),
        ),
      ),
    );
    return () => {
      active = false;
    };
  }, [getAccessToken, isTrial, liveKey, project.id]);
  const liveShareUrl = liveShareEnabled && liveSharePath ? `${window.location.origin}${liveSharePath}` : "";
  const liveShareIframe = liveShareUrl
    ? `<iframe src="${liveShareUrl}" title="${escapeHtmlAttribute(`${project.name} — Archboard presentation`)}" width="960" height="600" loading="lazy" allowfullscreen style="border:0;width:100%;height:600px"></iframe>`
    : "";
  const undoDiagram = useCallback(() => {
    const previous = undo();
    if (previous) {
      setNodes(previous.nodes);
      setEdges(previous.edges);
    }
  }, [undo, setNodes, setEdges]);
  const redoDiagram = useCallback(() => {
    const next = redo();
    if (next) {
      setNodes(next.nodes);
      setEdges(next.edges);
    }
  }, [redo, setNodes, setEdges]);
  const saveProjectName = () => {
    const name = limitProjectName(nameDraft.trim());
    if (name) {
      renameProjectRecord(project.id, name);
      setNameDraft(name);
    } else {
      setNameDraft(project.name);
    }
    setEditingName(false);
  };
  const applyLayerSelection = useCallback(
    (ids: Array<string>, primary: string) => {
      const selected = new Set(ids);
      setSelectedId(primary);
      setNodes((items) =>
        items.map((item) =>
          item.selected === selected.has(item.id) ? item : { ...item, selected: selected.has(item.id) },
        ),
      );
      setEdges((items) =>
        items.map((item) =>
          item.selected === selected.has(item.id) ? item : { ...item, selected: selected.has(item.id) },
        ),
      );
    },
    [setNodes, setEdges, setSelectedId],
  );
  const clearCanvasSelection = useCallback(() => {
    setSelectedId("");
    setNodes((items) =>
      items.some((item) => item.selected) ? items.map((item) => ({ ...item, selected: false })) : items,
    );
    setEdges((items) =>
      items.some((item) => item.selected) ? items.map((item) => ({ ...item, selected: false })) : items,
    );
  }, [setEdges, setNodes, setSelectedId]);
  const selectLayer = useCallback(
    (id: string, options: { toggle: boolean; range: boolean; order: Array<string> }) => {
      const selectedNow = new Set([
        ...nodes.filter((item) => item.selected).map((item) => item.id),
        ...edges.filter((item) => item.selected).map((item) => item.id),
      ]);
      if (options.range && layerAnchor.current) {
        const from = options.order.indexOf(layerAnchor.current);
        const to = options.order.indexOf(id);
        if (from >= 0 && to >= 0) {
          const [start, end] = from <= to ? [from, to] : [to, from];
          applyLayerSelection(options.order.slice(start, end + 1), id);
          return;
        }
      }
      if (options.toggle) {
        const next = new Set(selectedNow);
        if (next.has(id)) {
          next.delete(id);
        } else {
          next.add(id);
        }
        layerAnchor.current = id;
        applyLayerSelection([...next], next.has(id) ? id : next.has(selectedId) ? selectedId : ([...next][0] ?? ""));
        return;
      }
      layerAnchor.current = id;
      applyLayerSelection([id], id);
    },
    [nodes, edges, applyLayerSelection, selectedId],
  );
  const diagramJson = useCallback(
    () => JSON.stringify({ nodes: nodes.map(normalizeNodeDimensions), edges }, null, 2),
    [nodes, edges],
  );

  // Keep the timer canceler stable for the draft synchronization effect.
  const cancelPendingCodeApply = useCallback(() => {
    if (codeApplyTimer.current !== null) {
      window.clearTimeout(codeApplyTimer.current);
      codeApplyTimer.current = null;
    }
    pendingCodeApplyDraft.current = null;
  }, []);
  const synchronizedCode = useMemo(() => {
    if ((!leftPanelOpen || leftTab !== "code") && !codeFullscreen) {
      return "";
    }
    return diagramJson();
  }, [leftPanelOpen, leftTab, codeFullscreen, diagramJson]);
  const codeDraft = codeDraftOverride?.base === synchronizedCode ? codeDraftOverride.value : synchronizedCode;
  const codeError = codeDraftOverride?.base === synchronizedCode ? codeDraftOverride.error : "";

  const applyDiagramJson = (source: string, closeImport = false) => {
    cancelPendingCodeApply();
    try {
      const value = parseDiagramJson(source);
      setNodes(value.nodes);
      setEdges(value.edges);
      setCodeDraftOverride(null);
      setImportError("");
      if (closeImport) {
        setImportOpen(false);
      }
    } catch (error) {
      const message = isError(error) ? error.message : "Invalid diagram JSON.";
      if (closeImport) {
        setImportError(message);
      } else {
        setCodeDraftOverride({ base: synchronizedCode, value: source, error: message });
      }
    }
  };
  const updateCodeDraft = (source: string) => {
    setCodeDraftOverride({ base: synchronizedCode, value: source, error: "" });
    cancelPendingCodeApply();
    pendingCodeApplyDraft.current = source;
    codeApplyTimer.current = window.setTimeout(() => {
      codeApplyTimer.current = null;
      pendingCodeApplyDraft.current = null;
      applyDiagramJson(source);
    }, LIVE_JSON_APPLY_DELAY_MS);
  };
  useEffect(() => {
    if (pendingCodeApplyDraft.current !== null && pendingCodeApplyDraft.current !== codeDraft) {
      cancelPendingCodeApply();
    }
  }, [cancelPendingCodeApply, codeDraft]);
  useEffect(() => {
    return () => {
      if (codeApplyTimer.current !== null) {
        window.clearTimeout(codeApplyTimer.current);
      }
    };
  }, []);
  const refreshCodeSource = () => {
    cancelPendingCodeApply();
    setCodeCopied(false);
    setCodeDraftOverride(null);
  };
  const copyCodeSource = () => {
    const source = codeFormat === "mermaid" ? mermaidDiagram(nodes, edges) : codeDraft;
    const copy = Effect.gen(function* () {
      yield* copyText(source);
      setCodeDraftOverride((current) => (current?.base === synchronizedCode ? { ...current, error: "" } : current));
      setCodeCopied(true);
      window.setTimeout(() => setCodeCopied(false), 1400);
    });
    Effect.runFork(
      copy.pipe(
        Effect.catch(() =>
          Effect.sync(() => {
            setCodeCopied(false);
            setCodeDraftOverride({
              base: synchronizedCode,
              value: codeDraft,
              error: "Could not copy the code. Select it and copy it manually.",
            });
          }),
        ),
      ),
    );
  };
  const downloadMermaidMarkdown = () => {
    const source = mermaidDiagram(nodes, edges);
    const blob = new Blob([`## ${project.name}\n\n\`\`\`mermaid\n${source}\n\`\`\`\n`], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${
      project.name
        .replaceAll(/[^a-z0-9]+/gi, "-")
        .replaceAll(/^-|-$/g, "")
        .toLowerCase() || "diagram"
    }.md`;
    anchor.click();
    URL.revokeObjectURL(url);
  };
  const openImportDialog = () => {
    setImportDraft(diagramJson());
    setImportError("");
    setImportFileName("");
    setImportOpen(true);
  };
  const readImportFile = (file: File) => {
    setImportFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      setImportDraft(String(reader.result));
      setImportError("");
    };
    reader.onerror = () => setImportError("Could not read that file.");
    reader.readAsText(file);
  };
  useEffect(() => {
    if (leftTab !== "code" || !codeHighlightId || !codeEditorRef.current) {
      return;
    }
    const editor = codeEditorRef.current;
    const source = editor.getValue();
    const marker = `"id": "${codeHighlightId}"`;
    const start = source.indexOf(marker);
    if (start < 0) {
      return;
    }
    const objectStartIndex = source.lastIndexOf("{", start - 1);
    if (objectStartIndex < 0) {
      return;
    }
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let index = objectStartIndex; index < source.length; index++) {
      const character = source[index];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (character === "\\" && inString) {
        escaped = true;
        continue;
      }
      if (character === '"') {
        inString = !inString;
        continue;
      }
      if (inString) {
        continue;
      }
      if (character === "{") {
        depth += 1;
      }
      if (character === "}" && --depth === 0) {
        end = index + 1;
        break;
      }
    }
    if (end < 0) {
      return;
    }
    const startPosition = sourcePosition(source, objectStartIndex);
    const endPosition = sourcePosition(source, end);
    const frame = requestAnimationFrame(() => {
      editor.revealRange(startPosition, endPosition);
    });
    return () => cancelAnimationFrame(frame);
  }, [leftTab, codeHighlightId]);
  const startPanelResize = (side: "left" | "right", event: React.PointerEvent) => {
    event.preventDefault();
    const start = event.clientX;
    const width = side === "left" ? leftWidth : rightWidth;
    document.body.classList.add("panel-resizing");
    const move = (current: PointerEvent) => {
      const next = Math.max(
        190,
        Math.min(420, width + (side === "left" ? current.clientX - start : start - current.clientX)),
      );
      if (side === "left") {
        setLeftWidth(next);
      } else {
        setRightWidth(next);
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.body.classList.remove("panel-resizing");
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  const skipNextCloudSaveRef = useRef(false);
  const syncStatus = useProjectPersistence({
    projectId: project.id,
    nodes,
    edges,
    referenceImage,
    setDiagram,
    syncProjectToRemote,
    localDatabase: isDev,
    skipNextCloudSaveRef,
  });
  const latestDiagramRef = useRef({ nodes, edges, referenceImage });
  useEffect(() => {
    latestDiagramRef.current = { nodes, edges, referenceImage };
  }, [nodes, edges, referenceImage]);
  const [localTunnelEnabled, setLocalTunnelEnabled] = useState(
    () => isDev && isRemoteBrowserHost(window.location.hostname),
  );
  useEffect(() => {
    if (!isDev) {
      return;
    }
    let active = true;
    const fiber = Effect.runFork(
      getLocalTunnelConfig().pipe(
        Effect.match({
          onSuccess: ({ config }) => {
            if (active && (config.enabled || !isRemoteBrowserHost(window.location.hostname))) {
              setLocalTunnelEnabled(config.enabled && config.sharedProjectId === project.id);
            }
          },
          onFailure: () => {
            // Keep default local-only state if dev tunnel endpoint is unavailable.
          },
        }),
      ),
    );
    return () => {
      active = false;
      Effect.runFork(Fiber.interrupt(fiber));
    };
  }, [isDev, project.id]);
  const collaborationEnabled = !isTrial && (!isDev || localTunnelEnabled);
  const {
    peers: collabPeers,
    status: collabStatus,
    broadcastCursor,
    broadcastSelection,
    broadcastPositions,
    broadcastDiagram,
  } = useCollaboration({
    enabled: collaborationEnabled,
    projectId: project.id,
    userId,
    userName,
    userEmail,
    getAccessToken,
    getCurrentDiagram: () => latestDiagramRef.current,
    onRemoteDiagram: (remote) => {
      skipNextCloudSaveRef.current = true;
      const incomingNodes = normalizeDiagramNodes(remote.nodes).map(normalizeDiamondNode);
      const incomingEdges = normalizeDiagramEdges(remote.edges);
      setNodes((current) => {
        const localSelected = new Set(current.filter((node) => node.selected).map((node) => node.id));
        return incomingNodes.map((node) => ({
          ...node,
          selected: localSelected.has(node.id),
        }));
      });
      setEdges((current) => {
        const localSelected = new Set(current.filter((edge) => edge.selected).map((edge) => edge.id));
        return incomingEdges.map((edge) => ({
          ...edge,
          selected: localSelected.has(edge.id),
        }));
      });
      if (remote.referenceImage === null) {
        setReferenceImage(null);
      }
    },
    onRemotePositions: (updates) => {
      skipNextCloudSaveRef.current = true;
      const byId = new Map(updates.map((update) => [update.id, update]));
      setNodes((current) =>
        current.map((node) => {
          const update = byId.get(node.id);
          if (!update) {
            return node;
          }
          if (update.parentId) {
            return {
              ...node,
              position: { x: update.position.x, y: update.position.y },
              parentId: update.parentId,
            };
          }
          return {
            ...node,
            position: { x: update.position.x, y: update.position.y },
          };
        }),
      );
    },
  });
  const hasMountedCollabRef = useRef(false);
  useEffect(() => {
    if (!hasMountedCollabRef.current) {
      hasMountedCollabRef.current = true;
      return;
    }
    broadcastDiagram({ nodes, edges, referenceImage });
  }, [nodes, edges, referenceImage, broadcastDiagram]);
  const setNodeErasingVisual = useCallback((id: string, erasing: boolean) => {
    const stage = canvas.current;
    if (!stage) {
      return;
    }
    const element = stage.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
    if (element) {
      element.style.opacity = erasing ? "0.3" : "";
    }
  }, []);
  const clearEraserVisuals = useCallback(
    (gesture: EraserGesture) => {
      for (const id of gesture.erasingIds) {
        setNodeErasingVisual(id, false);
      }
      if (gesture.frame !== null) {
        cancelAnimationFrame(gesture.frame);
        gesture.frame = null;
      }
      drawingPreviewRef.current?.updateEraserTrail(null);
    },
    [setNodeErasingVisual],
  );
  const deleteDiagramObjects = useCallback(
    (nodeIds: Array<string>, edgeIds: Array<string>) => {
      if (!nodeIds.length && !edgeIds.length) {
        return;
      }
      snapshot();
      const removed = new Set(nodeIds);
      setNodes((items) => {
        const absolute = (node: Node<NodeData>, seen = new Set<string>()): Node<NodeData>["position"] => {
          const parent = node.parentId ? items.find((item) => item.id === node.parentId) : undefined;
          if (!parent || seen.has(node.id)) {
            return node.position;
          }
          seen.add(node.id);
          const point = absolute(parent, seen);
          return { x: point.x + node.position.x, y: point.y + node.position.y };
        };
        const hasRemovedAncestor = (node: Node<NodeData>) => {
          const seen = new Set<string>();
          let parentId = node.parentId;
          while (parentId && !seen.has(parentId)) {
            if (removed.has(parentId)) {
              return true;
            }
            seen.add(parentId);
            parentId = items.find((item) => item.id === parentId)?.parentId;
          }
          return false;
        };
        return items
          .map((item) => (hasRemovedAncestor(item) ? positionNodeInFrame(item, absolute(item)) : item))
          .filter((item) => !removed.has(item.id));
      });
      setEdges((items) =>
        items.filter((edge) => !edgeIds.includes(edge.id) && !removed.has(edge.source) && !removed.has(edge.target)),
      );
      setSelectedId("");
    },
    [snapshot, setNodes, setEdges, setSelectedId],
  );
  const deleteSelected = useCallback(() => {
    const selectedNodes = nodes.filter((n) => n.selected || n.id === selectedId).map((n) => n.id);
    const selectedEdges = edges.filter((e) => e.selected || e.id === selectedId).map((e) => e.id);
    deleteDiagramObjects(selectedNodes, selectedEdges);
  }, [nodes, edges, selectedId, deleteDiagramObjects]);
  const deleteShapes = useCallback((ids: Array<string>) => deleteDiagramObjects(ids, []), [deleteDiagramObjects]);
  const clipboard = useRef<{
    nodes: Array<Node<NodeData>>;
    edges: Array<Edge<EdgeData>>;
  } | null>(null);
  const pasteStep = useRef(0);
  const copySelectedShapes = useCallback((): Array<string> | null => {
    const ids = new Set(nodes.filter((node) => node.selected || node.id === selectedId).map((node) => node.id));
    if (!ids.size) {
      return null;
    }
    let expanded = true;
    while (expanded) {
      expanded = false;
      nodes.forEach((node) => {
        if (node.parentId && ids.has(node.parentId) && !ids.has(node.id)) {
          ids.add(node.id);
          expanded = true;
        }
      });
    }
    clipboard.current = {
      nodes: nodes
        .filter((node) => ids.has(node.id))
        .map((node) => ({
          ...node,
          data: { ...node.data },
          style: { ...node.style },
          selected: false,
        })),
      edges: edges
        .filter((edge) => ids.has(edge.source) && ids.has(edge.target))
        .map(({ data, ...edge }) => {
          const result: Edge<EdgeData> = { ...edge, selected: false };
          if (data !== undefined) {
            result.data = { ...data };
          }
          return result;
        }),
    };
    pasteStep.current = 0;
    return [...ids];
  }, [nodes, edges, selectedId]);
  const pasteShapes = useCallback(() => {
    const payload = clipboard.current;
    if (!payload?.nodes.length) {
      return;
    }
    snapshot();
    pasteStep.current += 1;
    const offset = 24 * pasteStep.current;
    const stamp = Date.now();
    const ids = new Map<string, string>();
    payload.nodes.forEach((node, index) => {
      ids.set(node.id, `${node.data.kind}-${stamp}-${index}`);
    });
    const pastedNodes = payload.nodes.map((original) => {
      const { parentId: oldParentId, extent, ...node } = original;
      const parentId = oldParentId ? ids.get(oldParentId) : undefined;
      const position = oldParentId && !parentId ? absoluteNodePosition(original, nodes) : node.position;
      const result: Node<NodeData> = {
        ...node,
        id: required(ids.get(node.id), "Missing node id mapping"),
        position: { x: position.x + offset, y: position.y + offset },
        selected: true,
        dragging: false,
      };
      if (parentId) {
        result.parentId = parentId;
        if (extent !== undefined) {
          result.extent = extent;
        }
      }
      return result;
    });
    const pastedEdges: Array<Edge<EdgeData>> = payload.edges.map((edge, index) => ({
      ...edge,
      id: `edge-${stamp}-${index}`,
      source: required(ids.get(edge.source), "Missing node id mapping"),
      target: required(ids.get(edge.target), "Missing node id mapping"),
      selected: false,
    }));
    setNodes((items) => [...items.map((item) => ({ ...item, selected: false })), ...pastedNodes]);
    setEdges((items) => [...items.map((item) => ({ ...item, selected: false })), ...pastedEdges]);
    setSelectedId(pastedNodes[0]?.id ?? "");
    setContextMenu(null);
  }, [snapshot, setNodes, setEdges, nodes, setContextMenu, setSelectedId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          redoDiagram();
        } else {
          undoDiagram();
        }
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "y") {
        redoDiagram();
      }
      const target = e.target;
      if (!isDomNode(target) || !isElement(target)) {
        return;
      }
      const typing =
        ("isContentEditable" in target && target.isContentEditable === true) ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        const key = e.key.toLowerCase();
        if (key === "escape") {
          const erasing = eraserGesture.current;
          if (erasing) {
            clearEraserVisuals(erasing);
            eraserGesture.current = null;
          }
          if (pencilPreviewFrame.current !== null) {
            cancelAnimationFrame(pencilPreviewFrame.current);
            pencilPreviewFrame.current = null;
          }
          drawingGesture.current = null;
          drawingPreviewRef.current?.updatePencilPath(null);
          drawingPreviewRef.current?.setPreview(null);
          setActiveTool("select");
        } else {
          const tool = canvasToolShortcuts.get(key);
          if (tool) {
            setActiveTool(tool);
            e.preventDefault();
          }
        }
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (typing) {
          return;
        }
        e.preventDefault();
        deleteSelected();
      }
    };
    const onCopy = (event: ClipboardEvent) => {
      const target = event.target;
      if (
        isDomNode(target) &&
        isElement(target) &&
        target.closest("input, textarea, select, [contenteditable='true']")
      ) {
        return;
      }
      const copied = copySelectedShapes();
      if (!copied || !event.clipboardData) {
        return;
      }
      try {
        event.clipboardData.setData(ARCHBOARD_SHAPES_CLIPBOARD_TYPE, "1");
      } catch {
        return;
      }
      event.preventDefault();
    };
    const onCut = (event: ClipboardEvent) => {
      const target = event.target;
      if (
        isDomNode(target) &&
        isElement(target) &&
        target.closest("input, textarea, select, [contenteditable='true']")
      ) {
        return;
      }
      const copied = copySelectedShapes();
      if (!copied || !event.clipboardData) {
        return;
      }
      try {
        event.clipboardData.setData(ARCHBOARD_SHAPES_CLIPBOARD_TYPE, "1");
      } catch {
        return;
      }
      event.preventDefault();
      deleteShapes(copied);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("copy", onCopy);
    window.addEventListener("cut", onCut);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("copy", onCopy);
      window.removeEventListener("cut", onCut);
    };
  }, [redoDiagram, undoDiagram, copySelectedShapes, deleteSelected, deleteShapes, clearEraserVisuals]);
  const selected = nodes.find((n) => n.id === selectedId);
  const selectedEdge = edges.find((e) => e.id === selectedId);
  const activeFreehandMode: "pencil" | "highlighter" =
    selected?.data.kind === "freehand"
      ? selected.data.freehandHighlighter
        ? "highlighter"
        : "pencil"
      : activeTool === "highlighter"
        ? "highlighter"
        : "pencil";
  const showPencilOptions =
    activeTool === "pencil" || activeTool === "highlighter" || selected?.data.kind === "freehand";
  const selectedPencilSettings =
    selected?.data.kind === "freehand"
      ? {
          color: selected.data.border,
          thickness: Number((selected.data.borderWidth * (viewport.zoom || 1)).toFixed(1)),
          style: selected.data.freehandStyle ?? "solid",
          ...(selected.data.freehandHighlighter
            ? { opacity: selected.data.borderOpacity ?? 36 }
            : selected.data.borderOpacity !== undefined
              ? { opacity: selected.data.borderOpacity }
              : {}),
        }
      : activeFreehandMode === "highlighter"
        ? highlighterSettings
        : pencilSettings;
  const inspectorPopupVisible = Boolean(selected || selectedEdge || showPencilOptions);
  const setLabelShapeConfigurationOpen = useCallback(
    (isOpen: boolean) => setLabelShapeConfigurationTarget(isOpen ? selectedId : ""),
    [selectedId],
  );
  const availableTabs: [InspectorTab, ...Array<InspectorTab>] = selectedEdge
    ? ["connector"]
    : selected?.data.kind === "line"
      ? ["connector", "appearance"]
      : selected?.data.kind === "freehand"
        ? ["appearance"]
        : ["text", "appearance", "themes"];
  const activeTab = availableTabs.includes(tab) ? tab : availableTabs[0];
  useEffect(() => {
    const node = inspectorScrollRef.current;
    if (node) {
      node.scrollTop = inspectorScrollPositions.current[activeTab] ?? 0;
    }
  }, [activeTab]);
  const absolutePosition = useCallback(
    function absolutePosition(node: Node<NodeData>, allNodes = nodes): { x: number; y: number } {
      const parent = node.parentId ? allNodes.find((item) => item.id === node.parentId) : undefined;
      if (!parent) {
        return node.position;
      }
      const parentPosition = absolutePosition(parent, allNodes);
      const parentWidth = Number(parent.style?.width ?? parent.data.width ?? 330);
      const parentHeight = Number(parent.style?.height ?? parent.data.height ?? 220);
      const savedAsAbsolute = node.position.x > parentWidth || node.position.y > parentHeight;
      return savedAsAbsolute
        ? node.position
        : { x: node.position.x + parentPosition.x, y: node.position.y + parentPosition.y };
    },
    [nodes],
  );
  const getExportBounds = useCallback(
    (includedNodeIds?: ReadonlySet<string>) => {
      const items = nodes
        .filter((node) => !includedNodeIds || includedNodeIds.has(node.id))
        .map((node) => ({
          position: absolutePosition(node),
          width: Number(node.style?.width ?? node.data.width ?? 170),
          height: Number(node.style?.height ?? node.data.height ?? 76),
        }));
      if (!items.length) {
        return null;
      }
      let minX = Math.min(...items.map((item) => item.position.x));
      let minY = Math.min(...items.map((item) => item.position.y));
      let maxX = Math.max(...items.map((item) => item.position.x + item.width));
      let maxY = Math.max(...items.map((item) => item.position.y + item.height));

      const canvasElement = canvas.current;
      if (canvasElement) {
        const canvasRect = canvasElement.getBoundingClientRect();
        const viewport = reactFlow.getViewport();
        const zoom = viewport.zoom || 1;
        const includedEdgeIds = includedNodeIds
          ? new Set(
              edges
                .filter((edge) => includedNodeIds.has(edge.source) && includedNodeIds.has(edge.target))
                .map((edge) => edge.id),
            )
          : null;
        canvasElement.querySelectorAll<HTMLElement>(".edge-label").forEach((label) => {
          if (includedEdgeIds) {
            const edgeId = label.dataset.edgeId ?? label.closest<HTMLElement>(".react-flow__edge")?.dataset.id;
            if (!edgeId || !includedEdgeIds.has(edgeId)) {
              return;
            }
          }
          const rect = label.getBoundingClientRect();
          const labelMinX = (rect.left - canvasRect.left - viewport.x) / zoom;
          const labelMinY = (rect.top - canvasRect.top - viewport.y) / zoom;
          const labelMaxX = (rect.right - canvasRect.left - viewport.x) / zoom;
          const labelMaxY = (rect.bottom - canvasRect.top - viewport.y) / zoom;
          minX = Math.min(minX, labelMinX);
          minY = Math.min(minY, labelMinY);
          maxX = Math.max(maxX, labelMaxX);
          maxY = Math.max(maxY, labelMaxY);
        });
      }

      return { minX, minY, maxX, maxY };
    },
    [nodes, edges, absolutePosition, reactFlow],
  );
  const frameAt = useCallback(
    (position: { x: number; y: number }, width: number, height: number, ignoredId?: string) =>
      nodes.find((frame) => {
        if (frame.data.kind !== "container" || frame.id === ignoredId) {
          return false;
        }
        const framePosition = absolutePosition(frame);
        const frameWidth = Number(frame.style?.width ?? frame.data.width ?? 330);
        const frameHeight = Number(frame.style?.height ?? frame.data.height ?? 220);
        const overlaps =
          position.x < framePosition.x + frameWidth &&
          position.x + width > framePosition.x &&
          position.y < framePosition.y + frameHeight &&
          position.y + height > framePosition.y;
        return overlaps;
      }),
    [nodes, absolutePosition],
  );
  const arrangeFrame = useCallback((frameId: string, items: Array<Node<NodeData>>) => {
    const frame = items.find((item) => item.id === frameId);
    const children = items.filter((item) => item.parentId === frameId && item.data.kind !== "container");
    if (!frame || !children.length) {
      return items;
    }
    const columns =
      frame.data.layout === "horizontal"
        ? children.length
        : frame.data.layout === "vertical"
          ? 1
          : Math.max(1, Math.ceil(Math.sqrt(children.length)));
    const gap = 18;
    const padding = 24;
    const titleSpace = 48;
    const cellWidth = Math.max(150, ...children.map((child) => Number(child.style?.width ?? child.data.width ?? 170)));
    const cellHeight = Math.max(56, ...children.map((child) => Number(child.style?.height ?? child.data.height ?? 76)));
    const rows = Math.ceil(children.length / columns);
    const width = padding * 2 + columns * cellWidth + (columns - 1) * gap;
    const height = titleSpace + padding + rows * cellHeight + (rows - 1) * gap + padding;
    return items.map((item) => {
      if (item.id === frameId) {
        return { ...item, style: { ...item.style, width, height }, data: { ...item.data, width, height } };
      }
      const index = children.findIndex((child) => child.id === item.id);
      return index === -1
        ? item
        : {
            ...item,
            zIndex: 2,
            position: {
              x: padding + (index % columns) * (cellWidth + gap),
              y: titleSpace + Math.floor(index / columns) * (cellHeight + gap),
            },
          };
    });
  }, []);
  useEffect(() => {
    if (nodes.some((n) => n.dragging)) {
      return;
    }
    let next = nodes;
    let changed = false;
    const framesToArrange = new Set<string>();
    nodes
      .filter((item) => !item.parentId && item.data.kind !== "container")
      .forEach((item) => {
        const position = absolutePosition(item);
        const width = Number(item.style?.width ?? item.data.width ?? 170);
        const height = Number(item.style?.height ?? item.data.height ?? 76);
        const frame = nodes.find((candidate) => {
          if (candidate.data.kind !== "container") {
            return false;
          }
          const framePosition = absolutePosition(candidate),
            frameWidth = Number(candidate.style?.width ?? candidate.data.width ?? 330),
            frameHeight = Number(candidate.style?.height ?? candidate.data.height ?? 220);
          return (
            position.x >= framePosition.x &&
            position.y >= framePosition.y &&
            position.x + width <= framePosition.x + frameWidth &&
            position.y + height <= framePosition.y + frameHeight
          );
        });
        if (frame) {
          const framePosition = absolutePosition(frame);
          next = next.map((candidate) =>
            candidate.id === item.id
              ? {
                  ...candidate,
                  parentId: frame.id,
                  extent: "parent" as const,
                  position: { x: position.x - framePosition.x, y: position.y - framePosition.y },
                }
              : candidate,
          );
          framesToArrange.add(frame.id);
          changed = true;
        }
      });
    framesToArrange.forEach((frameId) => {
      next = arrangeFrame(frameId, next);
    });
    if (changed) {
      setNodes(next);
    }
  }, [nodes, setNodes, arrangeFrame, absolutePosition]);
  const moveNodeToFrame = useCallback(
    (nodeId: string, frameId?: string) => {
      const node = nodes.find((item) => item.id === nodeId);
      const frame = frameId ? nodes.find((item) => item.id === frameId && item.data.kind === "container") : undefined;
      if (!node || node.data.kind === "container" || node.parentId === frameId) {
        return;
      }
      const absolute = absolutePosition(node);
      const framePosition = frame ? absolutePosition(frame) : undefined;
      snapshot();
      setNodes((items) => {
        let next = items.map((item) =>
          item.id === nodeId
            ? positionNodeInFrame(
                item,
                framePosition ? { x: absolute.x - framePosition.x, y: absolute.y - framePosition.y } : absolute,
                frame?.id,
              )
            : item,
        );
        if (frame) {
          next = arrangeFrame(frame.id, next);
        }
        if (node.parentId) {
          next = arrangeFrame(node.parentId, next);
        }
        return next;
      });
    },
    [nodes, absolutePosition, snapshot, setNodes, arrangeFrame],
  );
  const selectedLayerIds = useMemo(
    () =>
      leftPanelOpen && leftTab === "layers"
        ? new Set([
            ...nodes.filter((item) => item.selected).map((item) => item.id),
            ...edges.filter((item) => item.selected).map((item) => item.id),
          ])
        : new Set<string>(),
    [leftPanelOpen, leftTab, nodes, edges],
  );
  const arrangeSelectedFrame = () => {
    if (selected?.data.kind !== "container") {
      return;
    }
    snapshot();
    setNodes((items) => arrangeFrame(selected.id, items));
  };
  const addShape = useCallback(
    (kind: ShapeKind, pos = { x: 240, y: 160 }, placement: ShapePlacement = {}) => {
      snapshot();
      const id = `${kind}-${Date.now()}`;
      const defaultWidth =
        kind === "text"
          ? 180
          : kind === "image"
            ? 300
            : kind === "container"
              ? 330
              : kind === "diamond"
                ? 120
                : kind === "line"
                  ? 170
                  : 170;
      const defaultHeight =
        kind === "text"
          ? 48
          : kind === "image"
            ? 180
            : kind === "container"
              ? 220
              : kind === "diamond"
                ? 120
                : kind === "line"
                  ? 32
                  : 76;
      const width = placement.width ?? defaultWidth;
      const height = placement.height ?? defaultHeight;
      const frame = kind === "container" ? undefined : frameAt(pos, width, height);
      const framePosition = frame ? absolutePosition(frame) : undefined;
      const savedPreset = getShapeStylePreset(kind);
      const data: NodeData = { ...baseData(kind), ...savedPreset, width, height };
      if (kind === "line") {
        if (placement.lineArrow !== undefined) {
          data.lineArrow = placement.lineArrow;
        }
        if (placement.lineAngle !== undefined) {
          data.lineAngle = placement.lineAngle;
        }
      }
      if (kind === "freehand" && placement.freehand) {
        data.freehandPoints = placement.freehand.points;
        data.freehandStyle = placement.freehand.style;
        data.border = placement.freehand.color;
        data.borderWidth = placement.freehand.thickness;
        if (placement.freehand.isHighlighter) {
          data.freehandHighlighter = true;
        }
        if (placement.freehand.opacity !== undefined) {
          data.borderOpacity = placement.freehand.opacity;
        }
      }
      const node: Node<NodeData> = {
        id,
        type: kind === "freehand" ? "freehand" : "shape",
        draggable: kind !== "line",
        position: framePosition ? { x: pos.x - framePosition.x, y: pos.y - framePosition.y } : pos,
        zIndex: kind === "container" ? 0 : 2,
        style: { width, height },
        data,
      };
      if (frame) {
        node.parentId = frame.id;
        node.extent = "parent";
      }
      const shouldSelect = placement.select !== false;
      setNodes((ns) => {
        const next = shouldSelect
          ? [...ns.map((item) => ({ ...item, selected: false })), { ...node, selected: true }]
          : [...ns, { ...node, selected: false }];
        return frame ? arrangeFrame(frame.id, next) : next;
      });
      if (shouldSelect) {
        setSelectedId(id);
      }
      return id;
    },
    [setNodes, snapshot, frameAt, absolutePosition, arrangeFrame, setSelectedId],
  );
  const pasteImageIntoDiagram = useCallback(
    (image: UploadedImage) => {
      const selectedImage =
        nodes.find((node) => node.id === selectedId && node.data.kind === "image") ??
        nodes.find((node) => node.selected && node.data.kind === "image");
      if (selectedImage) {
        snapshot();
        setNodes((items) =>
          items.map((item) =>
            item.id === selectedImage.id && item.data.kind === "image"
              ? { ...item, data: withUploadedImage(item.data, image) }
              : item,
          ),
        );
        setSelectedId(selectedImage.id);
        setContextMenu(null);
        return;
      }

      const bounds = canvas.current?.getBoundingClientRect();
      const center = bounds
        ? reactFlow.screenToFlowPosition({ x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 })
        : reactFlow.screenToFlowPosition({ x: 0, y: 0 });
      const imageNodeId = addShape("image", { x: center.x - 150, y: center.y - 90 });
      setNodes((items) =>
        items.map((item) =>
          item.id === imageNodeId && item.data.kind === "image"
            ? { ...item, data: withUploadedImage(item.data, image) }
            : item,
        ),
      );
      setContextMenu(null);
    },
    [addShape, nodes, reactFlow, selectedId, setNodes, snapshot, setContextMenu, setSelectedId],
  );
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target;
      if (
        isDomNode(target) &&
        isElement(target) &&
        target.closest("input, textarea, select, [contenteditable='true']")
      ) {
        return;
      }
      const clipboardData = event.clipboardData;
      if (!clipboardData) {
        return;
      }

      const imageItem = Array.from(clipboardData.items).find(
        (item) => item.kind === "file" && item.type.toLowerCase().startsWith("image/"),
      );
      const imageFile =
        imageItem?.getAsFile() ??
        Array.from(clipboardData.files).find((file) => file.type.toLowerCase().startsWith("image/"));
      if (imageFile) {
        event.preventDefault();
        readImageUpload(imageFile, pasteImageIntoDiagram, () => {});
        return;
      }

      const svgMarkup = ["image/svg+xml", "text/plain", "text/html"]
        .map((type) => extractSvgMarkup(clipboardData.getData(type)))
        .find((value) => value !== undefined);
      if (svgMarkup) {
        event.preventDefault();
        const result = imageUploadFromSvg(svgMarkup);
        if (result.ok) {
          pasteImageIntoDiagram(result.image);
        }
        return;
      }

      const clipboardTypes = Array.from(clipboardData.types);
      const isShapePaste = clipboardTypes.includes(ARCHBOARD_SHAPES_CLIPBOARD_TYPE) || clipboardTypes.length === 0;
      if (isShapePaste && clipboard.current?.nodes.length) {
        event.preventDefault();
        pasteShapes();
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [pasteImageIntoDiagram, pasteShapes]);
  const createShapeFromDrag = useCallback(
    (gesture: DrawingGesture, end: CanvasPoint, screenEnd: CanvasPoint, constrain: boolean) => {
      const zoom = reactFlow.getZoom();
      if (gesture.tool === "pencil" || gesture.tool === "highlighter") {
        const isHighlighter = gesture.tool === "highlighter";
        const settings =
          gesture.pencil ??
          (isHighlighter
            ? { color: "#FFD700", thickness: 18, style: "solid", opacity: 36 }
            : { color: "#176b7d", thickness: 2, style: "solid" });
        const points = gesture.flowPoints ? [...gesture.flowPoints] : [gesture.flowStart];
        const lastPoint = points.at(-1);
        if (!lastPoint || Math.hypot(end.x - lastPoint.x, end.y - lastPoint.y) > 0.01 / zoom) {
          points.push(end);
        }
        const bounds = points.reduce(
          (result, point) => ({
            left: Math.min(result.left, point.x),
            right: Math.max(result.right, point.x),
            top: Math.min(result.top, point.y),
            bottom: Math.max(result.bottom, point.y),
          }),
          { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity },
        );
        // Match the screen-pixel thickness visually at the current zoom level (like tldraw dynamic resize).
        const strokeWidth = Math.max(0.5, settings.thickness / zoom);
        const padding = Math.max(4 / zoom, strokeWidth * 1.5);
        const left = bounds.left - padding;
        const top = bounds.top - padding;
        const width = Math.max(padding * 2, bounds.right - bounds.left + padding * 2);
        const height = Math.max(padding * 2, bounds.bottom - bounds.top + padding * 2);
        const normalizedPoints = points.map((point) => ({
          x: (point.x - left) / width,
          y: (point.y - top) / height,
        }));
        addShape(
          "freehand",
          { x: left, y: top },
          {
            width,
            height,
            select: false,
            freehand: {
              points: normalizedPoints,
              color: settings.color,
              thickness: strokeWidth,
              style: settings.style,
              ...(isHighlighter
                ? { isHighlighter: true, opacity: settings.opacity ?? 36 }
                : settings.opacity !== undefined
                  ? { opacity: settings.opacity }
                  : {}),
            },
          },
        );
        return true;
      }
      if (gesture.tool === "eraser" || gesture.tool === "select" || gesture.tool === "hand") {
        return false;
      }
      if (Math.hypot(screenEnd.x - gesture.screenStart.x, screenEnd.y - gesture.screenStart.y) < 4) {
        return false;
      }
      const start = snapDrawingPoint(gesture.flowStart, snap);
      const finish = snapDrawingPoint(end, snap);
      if (gesture.tool === "arrow" || gesture.tool === "line") {
        const deltaX = finish.x - start.x;
        const deltaY = finish.y - start.y;
        const length = Math.max(16 / zoom, Math.hypot(deltaX, deltaY));
        const rawAngle = Math.atan2(deltaY, deltaX);
        const angle = ((constrain ? Math.round(rawAngle / (Math.PI / 4)) * (Math.PI / 4) : rawAngle) * 180) / Math.PI;
        const width = length;
        const height = 32;
        const center = { x: (start.x + finish.x) / 2, y: (start.y + finish.y) / 2 };
        addShape(
          "line",
          { x: center.x - width / 2, y: center.y - height / 2 },
          {
            width,
            height,
            lineArrow: gesture.tool === "arrow" ? "single" : "none",
            lineAngle: angle,
          },
        );
        return true;
      }
      let width = Math.max(8 / zoom, Math.abs(finish.x - start.x));
      let height = Math.max(8 / zoom, Math.abs(finish.y - start.y));
      const squareBounds = gesture.tool === "diamond" || constrain;
      if (squareBounds) {
        width = Math.max(width, height);
        height = width;
      }
      const position = squareBounds
        ? {
            x: (start.x + finish.x) / 2 - width / 2,
            y: (start.y + finish.y) / 2 - height / 2,
          }
        : { x: Math.min(start.x, finish.x), y: Math.min(start.y, finish.y) };
      addShape(gesture.tool, position, { width, height });
      return true;
    },
    [addShape, reactFlow, snap],
  );
  const onConnect = useCallback(
    (connection: Connection) => {
      snapshot();
      const data: EdgeData = {
        route: "straight",
        arrow: "single",
        stroke: "#27576B",
        width: 1.5,
        dashed: false,
        dash: 6,
        gap: 5,
      };
      setEdges((es) =>
        addEdge(
          {
            ...connection,
            id: `edge-${Date.now()}`,
            type: "smart",
            data,
            markerStart: undefined,
            markerEnd: undefined,
          },
          es,
        ),
      );
    },
    [setEdges, snapshot],
  );
  const onReconnect = useCallback(
    (oldEdge: Edge<EdgeData>, connection: Connection) => {
      snapshot();
      setEdges((items) => reconnectEdge(oldEdge, connection, items, { shouldReplaceId: false }));
    },
    [setEdges, snapshot],
  );
  const updateSelected: NodeUpdate = (patch, clear = []) => {
    if (!selected) {
      return;
    }
    recordShapeStylePreset(selected.data.kind, patch, clear);
    snapshot();
    setNodes((ns) =>
      ns.map((n) => {
        if (n.id !== selected.id) {
          return n;
        }
        const data = { ...n.data, ...patch };
        for (const key of clear) {
          delete data[key];
        }
        return { ...n, data, style: { ...n.style, ...patch.style } };
      }),
    );
    const previousCount = connectionPointCount(selected.data.connectionPoints);
    const nextCount = connectionPointCount(patch.connectionPoints ?? selected.data.connectionPoints);
    if (patch.connectionPoints !== undefined && previousCount !== nextCount) {
      const width = Number(selected.style?.width ?? selected.data.width ?? 170);
      const height = Number(selected.style?.height ?? selected.data.height ?? 76);
      setEdges((items) =>
        remapConnectionHandles(items, selected.id, selected.data.kind, previousCount, nextCount, width, height),
      );
    }
  };
  const updateEdge = (patch: Partial<EdgeData>) => {
    if (!selectedEdge) {
      return;
    }
    snapshot();
    setEdges((es) =>
      es.map((edge) => {
        if (edge.id !== selectedEdge.id) {
          return edge;
        }
        const { markerStart: _markerStart, markerEnd: _markerEnd, ...unmarked } = edge;
        return { ...unmarked, data: { ...required(edge.data, "Missing edge data"), ...patch } };
      }),
    );
  };
  const selectedLayoutNodes = useMemo(() => nodes.filter((node) => node.selected), [nodes]);
  const applyLayoutPositions = (positions: Map<string, { x: number; y: number }>) => {
    if (positions.size < 2) {
      return;
    }
    snapshot();
    setNodes((items) =>
      items.map((node) => {
        const absolute = positions.get(node.id);
        if (!absolute) {
          return node;
        }
        const parent = node.parentId ? items.find((item) => item.id === node.parentId) : undefined;
        const parentPosition = parent ? absolutePosition(parent, items) : undefined;
        return {
          ...node,
          position: parentPosition ? { x: absolute.x - parentPosition.x, y: absolute.y - parentPosition.y } : absolute,
        };
      }),
    );
  };
  const alignSelected = (axis: "left" | "centerX" | "right" | "top" | "centerY" | "bottom") => {
    const items = selectedLayoutNodes;
    if (items.length < 2) {
      return;
    }
    const boxes = items.map((node) => ({
      node,
      position: absolutePosition(node),
      width: Number(node.style?.width ?? node.data.width ?? 170),
      height: Number(node.style?.height ?? node.data.height ?? 76),
    }));
    const left = Math.min(...boxes.map((box) => box.position.x));
    const right = Math.max(...boxes.map((box) => box.position.x + box.width));
    const top = Math.min(...boxes.map((box) => box.position.y));
    const bottom = Math.max(...boxes.map((box) => box.position.y + box.height));
    applyLayoutPositions(
      new Map(
        boxes.map((box) => [
          box.node.id,
          {
            x:
              axis === "left"
                ? left
                : axis === "right"
                  ? right - box.width
                  : axis === "centerX"
                    ? (left + right - box.width) / 2
                    : box.position.x,
            y:
              axis === "top"
                ? top
                : axis === "bottom"
                  ? bottom - box.height
                  : axis === "centerY"
                    ? (top + bottom - box.height) / 2
                    : box.position.y,
          },
        ]),
      ),
    );
  };
  const handleNodeDragStart = (event: MouseEvent | TouchEvent, node: Node<NodeData>) => {
    if (!event.altKey || node.data.kind === "line") {
      return;
    }
    const toDuplicate = nodes.filter((item) => (item.selected || item.id === node.id) && item.data.kind !== "line");
    if (toDuplicate.length === 0) {
      return;
    }
    snapshot();
    draggingSnapshotTaken.current = true;
    const stamp = Date.now();
    const clones: Array<Node<NodeData>> = toDuplicate.map((item, index) => {
      const clone: Node<NodeData> = {
        ...item,
        id: `${item.data.kind}-${stamp}-${index}-${Math.random().toString(36).slice(2, 6)}`,
        selected: false,
        position: { ...item.position },
        data: { ...item.data },
      };
      if (item.style) {
        clone.style = { ...item.style };
      }
      return clone;
    });
    setNodes((current) => [...current, ...clones]);
  };
  const handleNodeDragStop = (_event: MouseEvent | TouchEvent, node: Node<NodeData>) => {
    if (node.data.kind === "container") {
      return;
    }
    const currentParent = node.parentId ? nodes.find((item) => item.id === node.parentId) : undefined;
    const parentPosition = currentParent ? absolutePosition(currentParent) : { x: 0, y: 0 };
    const legacyAbsolute = "positionAbsolute" in node ? node.positionAbsolute : undefined;
    const position =
      isRecord(legacyAbsolute) && typeof legacyAbsolute.x === "number" && typeof legacyAbsolute.y === "number"
        ? { x: legacyAbsolute.x, y: legacyAbsolute.y }
        : { x: node.position.x + parentPosition.x, y: node.position.y + parentPosition.y };
    const width = Number(node.style?.width ?? node.data.width ?? 170);
    const height = Number(node.style?.height ?? node.data.height ?? 76);
    const intersecting = reactFlow
      .getIntersectingNodes(node, true)
      .find((item) => item.data.kind === "container" && item.id !== node.id);
    const frame = intersecting
      ? nodes.find((item) => item.id === intersecting.id)
      : frameAt(position, width, height, node.id);
    if (frame?.id === node.parentId) {
      return;
    }
    const framePosition = frame ? absolutePosition(frame) : undefined;
    setNodes((items) =>
      items.map((item) =>
        item.id === node.id
          ? positionNodeInFrame(
              item,
              framePosition ? { x: position.x - framePosition.x, y: position.y - framePosition.y } : position,
              frame?.id,
            )
          : item,
      ),
    );
  };
  useEffect(() => {
    if (!exportOpen || exportFormat === "json" || !canvas.current) {
      return;
    }
    let active = true;
    setExportPreviewLoading(true);
    setExportPreviewFailed(false);
    const timer = window.setTimeout(() => {
      if (!canvas.current) {
        return;
      }
      const bounds = getExportBounds();
      if (!bounds) {
        if (active) {
          setExportPreviewLoading(false);
          setExportPreviewFailed(true);
        }
        return;
      }
      const margin = clampExportMargin(exportMargin);
      const width = bounds.maxX - bounds.minX + margin * 2;
      const height = bounds.maxY - bounds.minY + margin * 2;
      const previewPixelRatio = 192 / 96;
      const element = canvas.current;
      if (!previewOriginalRef.current) {
        previewOriginalRef.current = {
          width: element.style.width,
          height: element.style.height,
          flex: element.style.flex,
          overflow: element.style.overflow,
          viewport: reactFlow.getViewport(),
        };
      }
      document.documentElement.setAttribute("data-export-rendering", "true");
      element.classList.add("exporting");
      const transparentPreview = exportTransparent && (exportFormat === "png" || exportFormat === "svg");
      if (transparentPreview) {
        element.classList.add("export-transparent");
      }
      element.style.setProperty("width", `${width}px`);
      element.style.setProperty("height", `${height}px`);
      element.style.setProperty("flex", "0 0 auto");
      element.style.setProperty("overflow", "visible");
      void reactFlow.setViewport({ x: margin - bounds.minX, y: margin - bounds.minY, zoom: 1 });
      void waitForCanvasRender()
        .then(() => import("html-to-image"))
        .then(({ toPng }) => {
          const options: NonNullable<Parameters<typeof toPng>[1]> = {
            ...missingExportImageOptions,
            skipFonts: true,
            pixelRatio: previewPixelRatio,
            width,
            height,
            style: { width: `${width}px`, height: `${height}px`, flex: "0 0 auto", overflow: "visible" },
          };
          if (!transparentPreview) {
            options.backgroundColor = canvasBackgroundColor ?? "#f8fafc";
          }
          return toPng(element, options);
        })
        .then((data) => {
          if (active) {
            setExportPreview(data);
          }
        })
        .catch((error: unknown) => {
          logger.warn("Export preview rendering failed:", error);
          if (active) {
            setExportPreview("");
            setExportPreviewFailed(true);
          }
        })
        .finally(() => {
          const original = previewOriginalRef.current;
          if (original) {
            element.classList.remove("exporting", "export-transparent");
            element.style.setProperty("width", original.width);
            element.style.setProperty("height", original.height);
            element.style.setProperty("flex", original.flex);
            element.style.setProperty("overflow", original.overflow);
            void reactFlow.setViewport(original.viewport);
          }
          if (active) {
            setExportPreviewLoading(false);
          }
          document.documentElement.removeAttribute("data-export-rendering");
        });
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [exportOpen, exportTransparent, exportMargin, exportFormat, canvasBackgroundColor, reactFlow, getExportBounds]);
  useEffect(() => {
    if (exportOpen) {
      return;
    }
    const original = previewOriginalRef.current;
    previewOriginalRef.current = null;
    if (original && canvas.current) {
      canvas.current.classList.remove("exporting", "export-transparent");
      canvas.current.style.setProperty("width", original.width);
      canvas.current.style.setProperty("height", original.height);
      canvas.current.style.setProperty("flex", original.flex);
      canvas.current.style.setProperty("overflow", original.overflow);
      void reactFlow.setViewport(original.viewport);
    }
  }, [exportOpen, reactFlow]);
  useEffect(() => {
    if (!exportPreviewOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setExportPreviewOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [exportPreviewOpen]);
  useEffect(() => {
    if (!codeFullscreen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setCodeFullscreen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [codeFullscreen]);
  const exportJson = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify({ nodes: nodes.map(normalizeNodeDimensions), edges }, null, 2)], {
        type: "application/json",
      }),
    );
    a.download = `${project.name.replaceAll(/[\\/:*?"<>|]+/g, "-").trim() || "archboard-diagram"}.json`;
    a.click();
  };
  const exportImage = async (
    format: "png" | "svg" | "jpg" | "json" = exportFormat,
    overrides: {
      transparent?: boolean;
      quality?: number;
      dpi?: number;
      margin?: number;
      download?: boolean;
      width?: number;
      height?: number;
      scale?: number;
      originX?: number;
      originY?: number;
      nodeIds?: ReadonlyArray<string>;
      filename?: string;
      showLoading?: boolean;
    } = {},
  ) => {
    if (format === "json") {
      clearCanvasSelection();
      exportJson();
      setExportOpen(false);
      return null;
    }
    const canvasElement = canvas.current;
    if (!canvasElement || exportBusyRef.current) {
      return null;
    }
    clearCanvasSelection();
    const includedNodeIds = overrides.nodeIds ? new Set(overrides.nodeIds) : undefined;
    const includedEdgeIds = includedNodeIds
      ? new Set(
          edges
            .filter((edge) => includedNodeIds.has(edge.source) && includedNodeIds.has(edge.target))
            .map((edge) => edge.id),
        )
      : undefined;
    const hiddenElements: Array<{ element: HTMLElement; visibility: string }> = [];
    if (includedNodeIds) {
      canvasElement
        .querySelectorAll<HTMLElement>(
          ".react-flow__node[data-id], .react-flow__edge[data-id], .edge-label[data-edge-id], .diagram-reference-layer",
        )
        .forEach((element) => {
          if (element.classList.contains("diagram-reference-layer")) {
            hiddenElements.push({ element, visibility: element.style.visibility });
            element.style.visibility = "hidden";
            return;
          }
          const id = element.matches(".react-flow__node")
            ? element.dataset.id
            : (element.dataset.edgeId ?? element.dataset.id);
          const isIncluded =
            id !== undefined &&
            (element.matches(".react-flow__node") ? includedNodeIds.has(id) : includedEdgeIds?.has(id) === true);
          if (isIncluded) {
            return;
          }
          hiddenElements.push({ element, visibility: element.style.visibility });
          element.style.visibility = "hidden";
        });
    }
    const restoreHiddenElements = () => {
      for (const { element, visibility } of hiddenElements) {
        element.style.visibility = visibility;
      }
    };
    const originalViewport = reactFlow.getViewport();
    const originalWidth = canvasElement.style.width;
    const originalHeight = canvasElement.style.height;
    const originalFlex = canvasElement.style.flex;
    const originalOverflow = canvasElement.style.overflow;
    const bounds = getExportBounds(includedNodeIds);
    if (!bounds) {
      restoreHiddenElements();
      return null;
    }
    exportBusyRef.current = true;
    setExportBusy(true);
    setShowExportLoading(overrides.showLoading ?? true);
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => resolve());
      });
    });
    const explicitViewport =
      overrides.width !== undefined ||
      overrides.height !== undefined ||
      overrides.scale !== undefined ||
      overrides.originX !== undefined ||
      overrides.originY !== undefined;
    const margin = clampExportMargin(overrides.margin ?? exportMargin);
    const minX = bounds.minX;
    const minY = bounds.minY;
    const exportWidth = Math.max(
      1,
      Math.round(explicitViewport ? (overrides.width ?? 1200) : bounds.maxX - bounds.minX + margin * 2),
    );
    const exportHeight = Math.max(
      1,
      Math.round(explicitViewport ? (overrides.height ?? 800) : bounds.maxY - bounds.minY + margin * 2),
    );
    const scale = overrides.scale ?? 1;
    const originX = overrides.originX ?? 0;
    const originY = overrides.originY ?? 0;
    const transparent = overrides.transparent ?? exportTransparent;
    const quality = overrides.quality ?? exportQuality;
    const dpi = overrides.dpi ?? exportDpi;
    const backgroundColor = transparent ? undefined : (canvasBackgroundColor ?? "#f8fafc");
    try {
      document.documentElement.setAttribute("data-export-rendering", "true");
      canvasElement.classList.add("exporting");
      if (transparent) {
        canvasElement.classList.add("export-transparent");
      }
      canvasElement.style.setProperty("width", `${exportWidth}px`);
      canvasElement.style.setProperty("height", `${exportHeight}px`);
      canvasElement.style.setProperty("flex", "0 0 auto");
      canvasElement.style.setProperty("overflow", "visible");
      void reactFlow.setViewport(
        explicitViewport
          ? { x: -originX * scale, y: -originY * scale, zoom: scale }
          : { x: margin - minX, y: margin - minY, zoom: 1 },
      );
      await waitForCanvasRender();
      if (explicitViewport) {
        const renderedViewport = reactFlow.getViewport();
        assistantTransformRef.current = {
          scale: renderedViewport.zoom,
          translateX: renderedViewport.x,
          translateY: renderedViewport.y,
        };
      }
      const exportStyle = {
        width: `${exportWidth}px`,
        height: `${exportHeight}px`,
        flex: "0 0 auto",
        overflow: "visible",
      };
      const background = backgroundColor === undefined ? {} : { backgroundColor };
      const options = {
        ...missingExportImageOptions,
        ...background,
        skipFonts: true,
        quality: quality / 100,
        pixelRatio: explicitViewport ? 1 : dpi / 96,
        width: exportWidth,
        height: exportHeight,
        style: exportStyle,
      };
      const { toPng, toJpeg, toSvg } = await import("html-to-image");
      const data =
        format === "png"
          ? await toPng(canvasElement, options)
          : format === "jpg"
            ? await toJpeg(canvasElement, options)
            : await toSvg(canvasElement, {
                ...missingExportImageOptions,
                ...background,
                skipFonts: true,
                width: exportWidth,
                height: exportHeight,
                style: exportStyle,
              });
      if (overrides.download !== false) {
        const a = document.createElement("a");
        a.href = data;
        a.download = overrides.filename ?? `archboard.${format === "jpg" ? "jpg" : format}`;
        a.click();
        setExportOpen(false);
      }
      return data;
    } finally {
      document.documentElement.removeAttribute("data-export-rendering");
      canvasElement.classList.remove("exporting", "export-transparent");
      canvasElement.style.setProperty("width", originalWidth);
      canvasElement.style.setProperty("height", originalHeight);
      canvasElement.style.setProperty("flex", originalFlex);
      canvasElement.style.setProperty("overflow", originalOverflow);
      void reactFlow.setViewport(originalViewport);
      restoreHiddenElements();
      setExportBusy(false);
      setShowExportLoading(false);
      exportBusyRef.current = false;
    }
  };
  useLatestValue(assistantImageExportRef, (options) =>
    exportImage("png", { ...options, download: false, transparent: false, dpi: 96, showLoading: false }),
  );
  function diagramImage(format: ShareFormat) {
    return Effect.gen(function* () {
      const data = yield* Effect.tryPromise({
        try: () => exportImage(format, { download: false, transparent: true }),
        catch: (cause) =>
          new ProjectRequestError({
            message: cause instanceof Error ? cause.message : "Could not compile the diagram image.",
            cause,
          }),
      }).pipe(Effect.withSpan("diagram.renderImage"));
      if (!data) {
        return yield* new ProjectRequestError({ message: "Could not compile the diagram image." });
      }
      return data;
    });
  }
  const copyPngToClipboard = () => {
    if (copyPngBusy || exportBusyRef.current) {
      return;
    }
    if (!navigator.clipboard || typeof ClipboardItem === "undefined") {
      window.alert("Copying images to the clipboard is not supported in this browser.");
      return;
    }
    setCopyPngBusy(true);
    const copy = Effect.gen(function* () {
      const data = yield* diagramImage("png");
      yield* copyPng(data);
      setCopyPngDone(true);
      window.setTimeout(() => setCopyPngDone(false), 1600);
    }).pipe(Effect.catch((error) => Effect.sync(() => window.alert(error.message))));
    Effect.runFork(copy.pipe(Effect.ensuring(Effect.sync(() => setCopyPngBusy(false)))));
  };
  const updateLiveShare = (enabled: boolean, tools: boolean) => {
    if (isTrial || liveShareBusy || liveShareLoading) {
      return;
    }
    setLiveShareBusy(true);
    setLiveShareError("");
    const update = Effect.gen(function* () {
      const { settings, warning } = yield* confirmLiveShareSettings(getAccessToken, project.id, enabled, tools);
      setLiveShareError(warning);
      setLiveShareEnabled(settings.enabled);
      setLiveShareTools(settings.tools);
      setLiveSharePath(settings.sharePath);
    }).pipe(
      Effect.catch(() =>
        Effect.sync(() => setLiveShareError("Could not verify public access. Showing the last known settings.")),
      ),
    );
    Effect.runFork(update.pipe(Effect.ensuring(Effect.sync(() => setLiveShareBusy(false)))));
  };
  const copyLiveShare = (value: string, kind: "link" | "iframe") => {
    const copy = Effect.gen(function* () {
      yield* copyText(value);
      setLiveShareCopied(kind);
      window.setTimeout(() => setLiveShareCopied(""), 1600);
    });
    Effect.runFork(copy.pipe(Effect.catch((error) => Effect.sync(() => setLiveShareError(error.message)))));
  };
  const saveShare = () => {
    if (isTrial || shareBusy || exportBusyRef.current) {
      return;
    }
    const sourceRevision = diagramRevision();
    setShareBusy(true);
    setShareError("");
    const save = Effect.gen(function* () {
      const data = yield* diagramImage(shareFormat);
      if (diagramRevision(latestDiagram.current.nodes, latestDiagram.current.edges) !== sourceRevision) {
        return yield* new ProjectRequestError({ message: "The diagram changed while compiling. Share it again." });
      }
      const result = yield* saveProjectShare(getAccessToken, {
        projectId: project.id,
        format: shareFormat,
        data,
        revision: sourceRevision,
        sourceUpdatedAt: project.updatedAt,
      });
      setShareRevision(result.share.revision);
      setShareUrl(result.share.url);
    }).pipe(Effect.catch((error) => Effect.sync(() => setShareError(error.message))));
    Effect.runFork(save.pipe(Effect.ensuring(Effect.sync(() => setShareBusy(false)))));
  };
  const stopSharing = () => {
    if (
      isTrial ||
      shareBusy ||
      shareDeleteBusy ||
      !shareUrl ||
      !window.confirm(`Stop sharing the public ${shareFormat.toUpperCase()} image?`)
    ) {
      return;
    }
    setShareDeleteBusy(true);
    setShareError("");
    const remove = Effect.gen(function* () {
      yield* deleteProjectShare(getAccessToken, project.id, shareFormat);
      setShareUrl("");
      setShareRevision("");
    }).pipe(Effect.catch((error) => Effect.sync(() => setShareError(error.message))));
    Effect.runFork(remove.pipe(Effect.ensuring(Effect.sync(() => setShareDeleteBusy(false)))));
  };
  const selectSingleNode = (id: string) => {
    setNodes((items) => withSelection(items, id));
    setEdges((items) => withSelection(items, null));
    setSelectedId(id);
  };
  const changeImage = (id: string) => {
    const imageNode = nodes.find((node) => node.id === id && node.data.kind === "image");
    if (!imageNode) {
      return;
    }
    snapshot();
    setNodes((items) =>
      items.map((item) =>
        item.id === id && item.data.kind === "image" ? { ...item, data: withoutImageContent(item.data) } : item,
      ),
    );
    setSelectedId(id);
    setContextMenu(null);
  };
  const showNodeInCode = (id: string) => {
    setCodeDraftOverride(null);
    setCodeHighlightId(id);
    setLeftTab("code");
    setLeftPanelOpen(true);
    setContextMenu(null);
  };
  const exportSelectedPng = (ids: Array<string>) => {
    const includedNodeIds = collectDescendantNodeIds(nodes, ids);
    const projectFileName = project.name.replaceAll(/[\\/:*?"<>|]+/g, "-").trim() || "archboard";
    void exportImage("png", {
      nodeIds: [...includedNodeIds],
      filename: `${projectFileName}-selection.png`,
    });
    setContextMenu(null);
  };
  const changeLayerOrder = (ids: Array<string>, mode: "front" | "back" | "forward" | "backward") => {
    const selectedIds = new Set(ids);
    if (!selectedIds.size) {
      return;
    }
    snapshot();
    setNodes((items) => {
      const zIndexes = items.map((item) => Number(item.zIndex ?? 0));
      const highest = Math.max(...zIndexes, 0);
      const lowest = Math.min(...zIndexes, 0);
      return items.map((item) => {
        if (!selectedIds.has(item.id)) {
          return item;
        }
        const current = Number(item.zIndex ?? 0);
        const zIndex =
          mode === "front"
            ? highest + 1
            : mode === "back"
              ? lowest - 1
              : mode === "forward"
                ? current + 1
                : current - 1;
        return { ...item, zIndex };
      });
    });
    setContextMenu(null);
  };
  const handleCanvasContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (isDomNode(event.target) && isElement(event.target) && event.target.closest(".shape-context-menu")) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const clickedNodeId =
      isDomNode(event.target) && isElement(event.target)
        ? event.target.closest<HTMLElement>(".react-flow__node[data-id]")?.dataset.id
        : undefined;
    const selectedIds = nodes.filter((item) => item.selected).map((item) => item.id);
    const nodeIds = clickedNodeId && !selectedIds.includes(clickedNodeId) ? [clickedNodeId] : selectedIds;
    const nodeId = clickedNodeId ?? nodeIds[0];
    if (!nodeId) {
      setContextMenu(null);
      return;
    }
    if (clickedNodeId && !selectedIds.includes(clickedNodeId)) {
      selectSingleNode(clickedNodeId);
    }
    setSelectedId(nodeId);
    setContextMenu({ x: event.clientX, y: event.clientY, nodeId, nodeIds });
  };
  const sweepEraserSegment = (gesture: EraserGesture, from: CanvasPoint, to: CanvasPoint) => {
    const zoom = reactFlow.getZoom();
    const margin = 6 / zoom;
    for (const node of nodes) {
      if (gesture.excludedIds.has(node.id) || gesture.erasingIds.has(node.id)) {
        continue;
      }
      if (hitTestNodeSegment(node, nodes, from, to, margin)) {
        gesture.erasingIds.add(node.id);
        setNodeErasingVisual(node.id, true);
      }
    }
  };
  const schedulePencilPreview = () => {
    if (pencilPreviewFrame.current !== null) {
      return;
    }
    pencilPreviewFrame.current = requestAnimationFrame(() => {
      pencilPreviewFrame.current = null;
      drawingPreviewRef.current?.updatePencilPath(drawingGesture.current);
    });
  };
  const scheduleEraserTrail = (gesture: EraserGesture) => {
    if (gesture.frame !== null) {
      return;
    }
    gesture.frame = requestAnimationFrame(() => {
      gesture.frame = null;
      drawingPreviewRef.current?.updateEraserTrail(gesture.trail);
    });
  };
  const onDrawingPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (activeTool === "select" || activeTool === "hand" || event.button !== 0 || !event.isPrimary) {
      return;
    }
    if (!isDomNode(event.target) || !isElement(event.target)) {
      return;
    }
    const target = event.target;
    if (
      !target.closest(".react-flow") ||
      target.closest(
        ".react-flow__controls, .react-flow__minimap, .react-flow__attribution, input, textarea, select, [contenteditable='true']",
      )
    ) {
      return;
    }
    const bounds = event.currentTarget.getBoundingClientRect();
    if (activeTool === "eraser") {
      event.preventDefault();
      event.stopPropagation();
      const startFlow = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: false });
      const startScreen = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
      const excludedIds = new Set<string>();
      for (const node of nodes) {
        if (node.data.kind === "container") {
          const pos = absolutePosition(node);
          const width = Number(node.measured?.width ?? node.width ?? node.style?.width ?? node.data.width ?? 330);
          const height = Number(node.measured?.height ?? node.height ?? node.style?.height ?? node.data.height ?? 220);
          if (pointInBounds(startFlow, { minX: pos.x, minY: pos.y, maxX: pos.x + width, maxY: pos.y + height })) {
            excludedIds.add(node.id);
          }
        }
      }
      const gesture: EraserGesture = {
        pointerId: event.pointerId,
        lastFlowPoint: startFlow,
        trail: [startScreen],
        excludedIds,
        erasingIds: new Set(),
        frame: null,
      };
      eraserGesture.current = gesture;
      sweepEraserSegment(gesture, startFlow, startFlow);
      scheduleEraserTrail(gesture);
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (activeTool === "pencil" || activeTool === "highlighter") {
      const flowPoint = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: false });
      const screenPoint = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
      const isPen = isPenPressure(event.pointerType, event.pressure);
      const pressure = isPen ? event.pressure : undefined;
      const gesture: DrawingGesture = {
        pointerId: event.pointerId,
        tool: activeTool,
        flowStart: flowPoint,
        flowEnd: flowPoint,
        screenStart: screenPoint,
        screenEnd: screenPoint,
        constrain: event.shiftKey,
        isPen,
        flowPoints: [pressure !== undefined ? { ...flowPoint, pressure } : flowPoint],
        screenPoints: [pressure !== undefined ? { ...screenPoint, pressure } : screenPoint],
        pencil: activeTool === "highlighter" ? { ...highlighterSettings } : { ...pencilSettings },
      };
      event.preventDefault();
      event.stopPropagation();
      drawingGesture.current = gesture;
      drawingPreviewRef.current?.updatePencilPath(gesture);
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    const rawFlowPoint = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const flowPoint = snapDrawingPoint(rawFlowPoint, snap);
    const snappedScreenPoint = reactFlow.flowToScreenPosition(flowPoint);
    const screenPoint = { x: snappedScreenPoint.x - bounds.left, y: snappedScreenPoint.y - bounds.top };
    const gesture: DrawingGesture = {
      pointerId: event.pointerId,
      tool: activeTool,
      flowStart: flowPoint,
      flowEnd: flowPoint,
      screenStart: screenPoint,
      screenEnd: screenPoint,
      constrain: event.shiftKey,
    };
    event.preventDefault();
    event.stopPropagation();
    drawingGesture.current = gesture;
    drawingPreviewRef.current?.setPreview(gesture);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onDrawingPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const erasing = eraserGesture.current;
    if (erasing && erasing.pointerId === event.pointerId) {
      event.preventDefault();
      event.stopPropagation();
      const bounds = event.currentTarget.getBoundingClientRect();
      const nativeSamples = "getCoalescedEvents" in event.nativeEvent ? event.nativeEvent.getCoalescedEvents() : [];
      const samples = nativeSamples.length > 0 ? nativeSamples : [event.nativeEvent];
      for (const sample of samples) {
        const flowPoint = reactFlow.screenToFlowPosition(
          { x: sample.clientX, y: sample.clientY },
          { snapToGrid: false },
        );
        const screenPoint = { x: sample.clientX - bounds.left, y: sample.clientY - bounds.top };
        sweepEraserSegment(erasing, erasing.lastFlowPoint, flowPoint);
        erasing.lastFlowPoint = flowPoint;
        erasing.trail.push(screenPoint);
        if (erasing.trail.length > 18) {
          erasing.trail.shift();
        }
      }
      scheduleEraserTrail(erasing);
      return;
    }
    const gesture = drawingGesture.current;
    if (!gesture || gesture.pointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const bounds = event.currentTarget.getBoundingClientRect();
    if (gesture.tool === "pencil" || gesture.tool === "highlighter") {
      const nativeSamples = "getCoalescedEvents" in event.nativeEvent ? event.nativeEvent.getCoalescedEvents() : [];
      const samples = nativeSamples.length > 0 ? nativeSamples : [event.nativeEvent];
      const flowPoints: Array<{ x: number; y: number; pressure?: number }> = gesture.flowPoints ?? [gesture.flowStart];
      const screenPoints: Array<{ x: number; y: number; pressure?: number }> = gesture.screenPoints ?? [
        gesture.screenStart,
      ];
      gesture.flowPoints = flowPoints;
      gesture.screenPoints = screenPoints;
      for (const sample of samples) {
        const flowPoint = reactFlow.screenToFlowPosition(
          { x: sample.clientX, y: sample.clientY },
          { snapToGrid: false },
        );
        const screenPoint = { x: sample.clientX - bounds.left, y: sample.clientY - bounds.top };
        const lastScreen = screenPoints.at(-1);
        if (!lastScreen || Math.hypot(screenPoint.x - lastScreen.x, screenPoint.y - lastScreen.y) >= 1) {
          const pressure = gesture.isPen ? sample.pressure : undefined;
          flowPoints.push(pressure !== undefined ? { ...flowPoint, pressure } : flowPoint);
          screenPoints.push(pressure !== undefined ? { ...screenPoint, pressure } : screenPoint);
        }
        gesture.flowEnd = flowPoint;
        gesture.screenEnd = screenPoint;
        gesture.constrain = sample.shiftKey;
      }
      schedulePencilPreview();
      return;
    }
    const rawFlowPoint = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const flowPoint = snapDrawingPoint(rawFlowPoint, snap);
    const snappedScreenPoint = reactFlow.flowToScreenPosition(flowPoint);
    const screenPoint = { x: snappedScreenPoint.x - bounds.left, y: snappedScreenPoint.y - bounds.top };
    const nextGesture: DrawingGesture = {
      ...gesture,
      flowEnd: flowPoint,
      screenEnd: screenPoint,
      constrain: event.shiftKey,
    };
    drawingGesture.current = nextGesture;
    drawingPreviewRef.current?.setPreview(nextGesture);
  };
  const onDrawingPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const erasing = eraserGesture.current;
    if (erasing && erasing.pointerId === event.pointerId) {
      event.preventDefault();
      event.stopPropagation();
      const endFlow = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: false });
      sweepEraserSegment(erasing, erasing.lastFlowPoint, endFlow);
      const idsToDelete = [...erasing.erasingIds];
      clearEraserVisuals(erasing);
      eraserGesture.current = null;
      if (idsToDelete.length > 0) {
        deleteDiagramObjects(idsToDelete, []);
      }
      suppressPaneClick.current = true;
      window.setTimeout(() => {
        suppressPaneClick.current = false;
      }, 0);
      return;
    }
    const gesture = drawingGesture.current;
    if (!gesture || gesture.pointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const bounds = event.currentTarget.getBoundingClientRect();
    const screenEnd = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    const isPencil = gesture.tool === "pencil" || gesture.tool === "highlighter";
    if (pencilPreviewFrame.current !== null) {
      cancelAnimationFrame(pencilPreviewFrame.current);
      pencilPreviewFrame.current = null;
    }
    const created = createShapeFromDrag(
      gesture,
      reactFlow.screenToFlowPosition(
        { x: event.clientX, y: event.clientY },
        isPencil ? { snapToGrid: false } : undefined,
      ),
      screenEnd,
      event.shiftKey,
    );
    drawingGesture.current = null;
    if (isPencil) {
      drawingPreviewRef.current?.updatePencilPath(null);
    } else {
      drawingPreviewRef.current?.setPreview(null);
    }
    suppressPaneClick.current = true;
    window.setTimeout(() => {
      suppressPaneClick.current = false;
    }, 0);
    if (created && !isPencil) {
      setActiveTool("select");
    }
  };
  const onDrawingPointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    const erasing = eraserGesture.current;
    if (erasing && erasing.pointerId === event.pointerId) {
      event.preventDefault();
      event.stopPropagation();
      clearEraserVisuals(erasing);
      eraserGesture.current = null;
      return;
    }
    if (drawingGesture.current?.pointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (pencilPreviewFrame.current !== null) {
      cancelAnimationFrame(pencilPreviewFrame.current);
      pencilPreviewFrame.current = null;
    }
    drawingGesture.current = null;
    drawingPreviewRef.current?.updatePencilPath(null);
    drawingPreviewRef.current?.setPreview(null);
  };
  const suppressDrawingClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!suppressPaneClick.current || !isDomNode(event.target) || !isElement(event.target)) {
      return;
    }
    if (event.target.closest(".react-flow")) {
      event.preventDefault();
      event.stopPropagation();
      suppressPaneClick.current = false;
    }
  };
  const openExportShare = (tab: "export" | "share" = "export") => {
    clearCanvasSelection();
    setExportPreviewOpen(false);
    setExportPreviewZoom(100);
    setExportPreview("");
    setExportPreviewLoading(true);
    setExportPreviewFailed(false);
    setExportTab(tab);
    setExportOpen(true);
  };
  return (
    <main className="app-shell flex [height:100dvh] [min-height:0] flex-col overflow-hidden [background:var(--color-ui-slate-10)] dark:bg-(--surface-page) dark:text-(--text-primary) dark:[&_.canvas-grid-toggle[aria-pressed='false']]:border-(--border-subtle) dark:[&_.canvas-grid-toggle[aria-pressed='false']]:bg-(--surface-control) dark:[&_.canvas-grid-toggle[aria-pressed='false']]:text-(--text-secondary) dark:[&_.panel-reopen]:border-(--border-subtle) dark:[&_.panel-reopen]:bg-(--surface-panel) dark:[&_.panel-reopen]:text-(--text-primary) dark:[&_.presentation-button]:border-ui-teal-740 dark:[&_.presentation-button]:bg-ui-teal-960 dark:[&_.presentation-button]:text-ui-teal-510 dark:[&_.presentation-button:hover]:border-ui-teal-680 dark:[&_.presentation-button:hover]:bg-ui-teal-910 dark:[&_.presentation-button:hover]:text-(--text-primary) dark:[&_.quick-png-button]:border-ui-teal-740 dark:[&_.quick-png-button]:bg-ui-teal-960 dark:[&_.quick-png-button]:text-ui-teal-510 dark:[&_.quick-png-button:hover]:border-ui-teal-680 dark:[&_.quick-png-button:hover]:bg-ui-teal-910 dark:[&_.quick-png-button:hover]:text-(--text-primary) dark:[&_:is(_.document-title,_.document-name,_.panel-heading,_.panel-note,_.section-label,_.field>span,_.helper,_.inspector-tabs_button,_.panel-tabs_button,_.panel-mode-tabs_button,_.toolbar-group_button_)]:text-(--text-secondary)">
      <div className="workspace relative flex [min-height:0] flex-1">
        <div className="absolute top-3 left-3 z-[50] flex items-center gap-2.5 max-[700px]:right-3 max-[700px]:left-3">
          <WorkspaceMenu
            projectName={nameDraft}
            syncStatus={syncStatus}
            localDatabase={isDev}
            isTrial={isTrial}
            rename={{
              editing: editingName,
              value: nameDraft,
              maxLength: MAX_PROJECT_NAME_LENGTH,
              inputRef: documentTitleInputRef,
              onChange: setNameDraft,
              start: () => setEditingName(true),
              save: saveProjectName,
              cancel: () => {
                setNameDraft(project.name);
                setEditingName(false);
              },
            }}
            canvas={{
              gridStyle: canvasGridStyle,
              onGridStyleChange: (style) => {
                setCanvasGridStyle(style);
                writeCanvasGridStylePreference(style);
              },
              backgroundColor: canvasBackgroundColor ?? (renderedTheme === "dark" ? "#171d20" : "#f7fafb"),
              onBackgroundColorChange: (color) => {
                setCanvasBackgroundColor(color);
                writeCanvasBackgroundColorPreference(color);
              },
              keepShapeProperties,
              onKeepShapePropertiesChange: (enabled) => {
                setKeepShapeProperties(enabled);
                writeKeepShapePropertiesPreference(enabled);
              },
            }}
            actions={{
              home: { run: () => navigate("/") },
              assistant: { run: openAssistantPopup },
              signIn: { run: onSignIn },
              downloadSkill: { run: () => navigate("/skill") },
              importDiagram: { run: openImportDialog },
              copyImage: { run: () => void copyPngToClipboard() },
              presentation: {
                run: () => window.open(`/present/${project.id}`, "_blank", "noopener,noreferrer"),
              },
              quickPng: { run: () => void exportImage("png", { dpi: 300, transparent: true }) },
              exportShare: { run: () => openExportShare() },
              share: { run: () => openExportShare("share") },
            }}
            copyImageState={{ busy: copyPngBusy, copied: copyPngDone }}
            exportBusy={exportBusy}
          />
          {collaborationEnabled && <CollaboratorAvatars peers={collabPeers} status={collabStatus} />}
        </div>
        <div
          className={`pointer-events-none absolute top-0 bottom-0 left-0 z-[28] [margin-block:auto] h-[min(700px,_calc(100dvh_-_160px))] [--left-panel-motion-duration:260ms] [--left-panel-motion-easing:cubic-bezier(0.22,_1,_0.36,_1)] [transition:width_var(--left-panel-motion-duration)_var(--left-panel-motion-easing)] motion-reduce:[transition-delay:0ms] motion-reduce:[transition-duration:0.01ms] max-[700px]:top-14 max-[700px]:bottom-2 max-[700px]:m-0 max-[700px]:h-auto max-[700px]:w-[min(320px,_calc(100vw_-_40px))]! max-[700px]:[&:has(.left-panel:not(.is-collapsed))]:z-[54] left-panel-dock${leftPanelOpen ? " is-open" : ""}`}
          style={{ width: leftPanelOpen ? leftWidth : 36 }}
        >
          <aside
            id="layers-code-panel"
            className={`[pointer-events:auto] [visibility:visible] absolute top-0 bottom-0 left-0 box-border flex min-w-0 [transform:translateX(0)] flex-col overflow-visible rounded-[0_var(--ui-radius)_var(--ui-radius)_0] bg-(--surface-panel) p-[14px_12px_15px] text-(--text-primary) [opacity:1] shadow-[0_12px_32px_rgb(24_47_54_/_16%)] [border:1px_solid_var(--border-subtle)] [transition:transform_var(--left-panel-motion-duration)_var(--left-panel-motion-easing),_opacity_180ms_ease,_visibility_0s] motion-reduce:[transition-delay:0ms] motion-reduce:[transition-duration:0.01ms] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) dark:shadow-[0_12px_32px_rgb(0_0_0_/_32%)] dark:[&_h2]:text-(--text-primary) [&.is-collapsed]:pointer-events-none [&.is-collapsed]:[visibility:hidden] [&.is-collapsed]:[transform:translateX(-100%)] [&.is-collapsed]:[opacity:0] [&.is-collapsed]:[transition:transform_var(--left-panel-motion-duration)_var(--left-panel-motion-easing),_opacity_180ms_ease,_visibility_0s_linear_var(--left-panel-motion-duration)] max-[700px]:[.left-panel-dock_&]:w-[min(320px,_calc(100vw_-_40px))]! max-[700px]:[.left-panel-dock_&]:max-w-[calc(100vw_-_40px)] max-[700px]:[.left-panel-dock_&]:pl-11 left-panel${leftPanelOpen ? "" : " is-collapsed"}`}
            aria-hidden={!leftPanelOpen}
            inert={!leftPanelOpen}
            style={{ width: leftWidth, flexBasis: leftWidth }}
          >
            <div className="relative z-[40] mb-4 flex items-center gap-ui-7">
              <div className="flex min-w-0 [flex:1_1_auto] items-center gap-3.5 [border-bottom:1px_solid_var(--border-subtle)]">
                <button
                  type="button"
                  className={`[.app-shell_&]:relative [.app-shell_&]:inline-flex [.app-shell_&]:min-h-8.5 [.app-shell_&]:min-w-0 [.app-shell_&]:items-center [.app-shell_&]:justify-center [.app-shell_&]:gap-1 [.app-shell_&]:rounded-[0]! [.app-shell_&]:bg-transparent [.app-shell_&]:p-[0_2px] [.app-shell_&]:text-ui-11 [.app-shell_&]:font-semibold [.app-shell_&]:whitespace-nowrap [.app-shell_&]:text-(--text-secondary) [.app-shell_&]:[border-bottom:2px_solid_transparent] [.app-shell_&]:[border:0] dark:[.app-shell_&]:[border-color:transparent] dark:[.app-shell_&]:bg-transparent dark:[.app-shell_&]:text-(--text-secondary) [.app-shell_&.active]:[border-bottom-color:var(--color-ui-teal-840)] [.app-shell_&.active]:bg-transparent [.app-shell_&.active]:font-bold [.app-shell_&.active]:text-ui-teal-880 dark:[.app-shell_&.active]:[border-bottom-color:var(--color-ui-teal-650)] dark:[.app-shell_&.active]:bg-transparent dark:[.app-shell_&.active]:text-ui-teal-410 dark:[.app-shell_&:not(.active):not(:disabled):hover]:[border-bottom-color:transparent] dark:[.app-shell_&:not(.active):not(:disabled):hover]:bg-transparent dark:[.app-shell_&:not(.active):not(:disabled):hover]:text-ui-teal-410 [.app-shell_&:not(:disabled):hover]:[border-bottom-color:transparent] [.app-shell_&:not(:disabled):hover]:bg-transparent [.app-shell_&:not(:disabled):hover]:text-ui-teal-880 workspace-panel-tab${leftTab === "layers" ? " active" : ""}`}
                  onClick={() => setLeftTab("layers")}
                >
                  Layers
                </button>
                <button
                  type="button"
                  className={`[.app-shell_&]:relative [.app-shell_&]:inline-flex [.app-shell_&]:min-h-8.5 [.app-shell_&]:min-w-0 [.app-shell_&]:items-center [.app-shell_&]:justify-center [.app-shell_&]:gap-1 [.app-shell_&]:rounded-[0]! [.app-shell_&]:bg-transparent [.app-shell_&]:p-[0_2px] [.app-shell_&]:text-ui-11 [.app-shell_&]:font-semibold [.app-shell_&]:whitespace-nowrap [.app-shell_&]:text-(--text-secondary) [.app-shell_&]:[border-bottom:2px_solid_transparent] [.app-shell_&]:[border:0] dark:[.app-shell_&]:[border-color:transparent] dark:[.app-shell_&]:bg-transparent dark:[.app-shell_&]:text-(--text-secondary) [.app-shell_&.active]:[border-bottom-color:var(--color-ui-teal-840)] [.app-shell_&.active]:bg-transparent [.app-shell_&.active]:font-bold [.app-shell_&.active]:text-ui-teal-880 dark:[.app-shell_&.active]:[border-bottom-color:var(--color-ui-teal-650)] dark:[.app-shell_&.active]:bg-transparent dark:[.app-shell_&.active]:text-ui-teal-410 dark:[.app-shell_&:not(.active):not(:disabled):hover]:[border-bottom-color:transparent] dark:[.app-shell_&:not(.active):not(:disabled):hover]:bg-transparent dark:[.app-shell_&:not(.active):not(:disabled):hover]:text-ui-teal-410 [.app-shell_&:not(:disabled):hover]:[border-bottom-color:transparent] [.app-shell_&:not(:disabled):hover]:bg-transparent [.app-shell_&:not(:disabled):hover]:text-ui-teal-880 workspace-panel-tab${leftTab === "code" ? " active" : ""}`}
                  onClick={() => setLeftTab("code")}
                >
                  <FileJson size={13} /> Code
                </button>
              </div>
            </div>
            {leftTab === "layers" && sharedImageStale && (
              <div
                className="mt-4 grid gap-ui-7 [border-radius:var(--ui-radius)] [padding:10px_11px] text-ui-10 [line-height:1.45] text-ui-amber-100 [background:var(--color-ui-amber-30)] [border:1px_solid_var(--color-ui-amber-40)] [&_button]:[justify-self:start] [&_span]:text-ui-amber-80 [&_strong]:text-ui-10"
                role="status"
              >
                <strong>Shared image is stale.</strong>
                <span>Your public image no longer matches this canvas.</span>
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => {
                    setExportOpen(true);
                    setExportTab("link");
                  }}
                >
                  Share updated image
                </Button>
              </div>
            )}
            {leftTab === "code" && (
              <div className="flex [height:auto] [min-height:0] flex-1 flex-col gap-2.5 dark:[&_h2]:text-(--text-primary)">
                <div className="code-panel-head flex flex-wrap items-end gap-2 [&_strong]:mt-1 [&_strong]:block [&_strong]:overflow-hidden [&_strong]:text-ui-14 [&_strong]:text-ellipsis [&_strong]:whitespace-nowrap [&_strong]:text-[#244754] dark:[&_strong]:text-(--text-primary) [&>div:first-child]:min-w-0 [&>div:first-child]:[flex:1_1_100%]">
                  <div>
                    <Eyebrow>Current file</Eyebrow>
                    <strong>{codeFormat === "mermaid" ? "Mermaid Markdown" : "Diagram JSON"}</strong>
                  </div>
                  <CodeFormatTabs
                    label="Code format"
                    format={codeFormat}
                    onChange={(format) => {
                      cancelPendingCodeApply();
                      setCodeFormat(format);
                      setCodeDraftOverride(null);
                      setCodeCopied(false);
                    }}
                  />
                  <div className="grid w-full flex-[1_1_100%] grid-cols-2 items-center gap-1.5 [.code-fullscreen-head_&]:flex [.code-fullscreen-head_&]:flex-wrap">
                    <Button
                      type="button"
                      variant="quiet"
                      size="compact"
                      onClick={refreshCodeSource}
                      title={`Refresh ${codeFormat === "mermaid" ? "Mermaid" : "JSON"}`}
                    >
                      <RefreshCw size={13} /> Refresh
                    </Button>
                    <Button
                      type="button"
                      variant="quiet"
                      size="compact"
                      onClick={() => void copyCodeSource()}
                      title="Copy current code"
                    >
                      <Copy size={13} /> {codeCopied ? "Copied" : "Copy"}
                    </Button>
                    {codeFormat === "mermaid" && (
                      <Button
                        type="button"
                        variant="quiet"
                        size="compact"
                        onClick={downloadMermaidMarkdown}
                        title="Download Markdown"
                      >
                        <Download size={13} /> .md
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="quiet"
                      size="compact"
                      onClick={() => setCodeFullscreen(true)}
                      title="Open code in full screen"
                    >
                      <Maximize2 size={14} /> <span>Full screen</span>
                    </Button>
                  </div>
                </div>
                {!codeFullscreen && (
                  <CodeEditor
                    className="[min-height:0] w-full flex-1"
                    value={codeFormat === "mermaid" ? mermaidDiagram(nodes, edges) : codeDraft}
                    readOnly={codeFormat === "mermaid"}
                    language={codeFormat === "mermaid" ? "none" : "json"}
                    ariaLabel={codeFormat === "mermaid" ? "Mermaid source" : "Diagram JSON"}
                    onReady={(editor) => {
                      codeEditorRef.current = editor;
                    }}
                    onChange={(value) => {
                      if (codeFormat === "json") {
                        updateCodeDraft(value);
                      }
                    }}
                  />
                )}
                {codeError && <EditorError>{codeError}</EditorError>}
              </div>
            )}
            {leftPanelOpen && leftTab === "layers" && (
              <div className="[pointer-events:auto] [position:static] z-[auto] mt-0 min-h-0 w-full flex-1 dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary)">
                <Layers
                  nodes={nodes}
                  edges={edges}
                  selectedIds={selectedLayerIds}
                  select={selectLayer}
                  moveToFrame={moveNodeToFrame}
                />
              </div>
            )}
            <div className="hidden">
              <div className="hidden">
                <Hand size={14} /> Space + drag to pan
              </div>
              <div className="hidden">
                <MousePointer2 size={14} /> Shift + click to multi-select
              </div>
            </div>
            <div
              className="panel-resizer absolute [top:0] [bottom:0] [z-index:30] [width:6px] [cursor:col-resize] [touch-action:none] hover:[opacity:0.45] hover:[background:var(--color-ui-teal-600)] [.app-shell_&:active]:bg-transparent [.app-shell_&:active]:[opacity:1] [.app-shell_&:hover]:bg-transparent [.app-shell_&:hover]:[opacity:1] [.panel-resizer&]:right-[-3px]"
              onPointerDown={(event) => startPanelResize("left", event)}
            />
          </aside>
          <button
            type="button"
            className={`motion-reduce:[transition-delay:0ms] motion-reduce:[transition-duration:0.01ms] [.app-shell_&]:[pointer-events:auto] [.app-shell_&]:absolute [.app-shell_&]:top-[50%] [.app-shell_&]:z-[2] [.app-shell_&]:grid [.app-shell_&]:h-14 [.app-shell_&]:min-h-14 [.app-shell_&]:w-7.5 [.app-shell_&]:min-w-7.5 [.app-shell_&]:[transform:translateY(-50%)] [.app-shell_&]:place-items-center [.app-shell_&]:rounded-[0] [.app-shell_&]:bg-transparent [.app-shell_&]:p-0 [.app-shell_&]:text-ui-teal-840 [.app-shell_&]:[box-shadow:none] [.app-shell_&]:[border:0] [.app-shell_&]:[transition:left_var(--left-panel-motion-duration)_var(--left-panel-motion-easing),_width_var(--left-panel-motion-duration)_var(--left-panel-motion-easing),_color_140ms_ease,_background-color_140ms_ease,_border-color_140ms_ease] max-[700px]:[.app-shell_&]:absolute max-[700px]:[.app-shell_&]:top-[50%] max-[700px]:[.app-shell_&]:left-0! max-[700px]:[.app-shell_&]:z-[55] max-[700px]:[.app-shell_&]:h-16 max-[700px]:[.app-shell_&]:min-h-16 max-[700px]:[.app-shell_&]:w-8.5 max-[700px]:[.app-shell_&]:min-w-8.5 max-[700px]:[.app-shell_&]:[transform:translateY(-50%)] max-[700px]:[.app-shell_&]:rounded-[0] max-[700px]:[.app-shell_&]:bg-transparent max-[700px]:[.app-shell_&]:text-ui-teal-840 max-[700px]:[.app-shell_&]:[box-shadow:none] max-[700px]:[.app-shell_&]:[border:0] [.app-shell_&.is-open]:h-14 [.app-shell_&.is-open]:min-h-14 [.app-shell_&.is-open]:w-7.5 [.app-shell_&.is-open]:min-w-7.5 [.app-shell_&.is-open]:[transform:translateY(-50%)] [.app-shell_&.is-open]:rounded-[0] [.app-shell_&.is-open]:bg-transparent [.app-shell_&.is-open]:text-ui-teal-840 [.app-shell_&.is-open]:[box-shadow:none] [.app-shell_&.is-open]:[border:0] max-[700px]:[.app-shell_&.is-open]:left-0! max-[700px]:[.app-shell_&.is-open]:h-16 max-[700px]:[.app-shell_&.is-open]:min-h-16 max-[700px]:[.app-shell_&.is-open]:w-8.5 max-[700px]:[.app-shell_&.is-open]:min-w-8.5 max-[700px]:[.app-shell_&.is-open]:[transform:translateY(-50%)] max-[700px]:[.app-shell_&.is-open]:rounded-[0] max-[700px]:[.app-shell_&.is-open]:bg-transparent max-[700px]:[.app-shell_&.is-open]:[box-shadow:none] max-[700px]:[.app-shell_&.is-open]:[border:0] [.app-shell_&:focus-visible]:[outline:2px_solid_var(--border-subtle)] [.app-shell_&:focus-visible]:[outline-offset:1px] dark:[.app-shell_.left-panel-dock_&]:[border-color:transparent] dark:[.app-shell_.left-panel-dock_&]:bg-transparent dark:[.app-shell_.left-panel-dock_&]:text-ui-teal-510 dark:[.app-shell_.left-panel-dock_&]:[box-shadow:none] [.app-shell_.left-panel-dock_&:not(:disabled):hover]:[border-color:transparent] [.app-shell_.left-panel-dock_&:not(:disabled):hover]:bg-transparent [.app-shell_.left-panel-dock_&:not(:disabled):hover]:text-ui-teal-840 [.app-shell_.left-panel-dock_&:not(:disabled):hover]:[box-shadow:none] dark:[.app-shell_.left-panel-dock_&:not(:disabled):hover]:[border-color:transparent] dark:[.app-shell_.left-panel-dock_&:not(:disabled):hover]:bg-transparent dark:[.app-shell_.left-panel-dock_&:not(:disabled):hover]:text-ui-teal-510 dark:[.app-shell_.left-panel-dock_&:not(:disabled):hover]:[box-shadow:none] left-panel-side-toggle${leftPanelOpen ? " is-open" : ""}`}
            style={{ left: leftPanelOpen ? leftWidth - 1 : 0 }}
            title={leftPanelOpen ? "Hide Layers and Code" : "Show Layers and Code"}
            aria-label={leftPanelOpen ? "Hide Layers and Code" : "Show Layers and Code"}
            aria-expanded={leftPanelOpen}
            aria-controls="layers-code-panel"
            onClick={() => setLeftPanelOpen((open) => !open)}
          >
            <svg
              className="pointer-events-none absolute top-0 left-0 z-0 h-14 w-7.5 overflow-visible [opacity:1] [transition:opacity_140ms_ease] motion-reduce:[transition-delay:0ms] motion-reduce:[transition-duration:0.01ms] max-[700px]:block max-[700px]:h-16 max-[700px]:w-8.5"
              viewBox="0 0 30 56"
              preserveAspectRatio="none"
              aria-hidden="true"
              focusable="false"
            >
              <path
                className="[fill:var(--surface-panel)]"
                d="M0 0 C0 1.1 0.9 2 2 2 H17 C24.2 2 30 7.8 30 15 V41 C30 48.2 24.2 54 17 54 H2 C0.9 54 0 54.9 0 56 Z"
              />
              <path
                className="[fill:none] [stroke:var(--border-subtle)] [stroke-width:1px]"
                d="M0 0 C0 1.1 0.9 2 2 2 H17 C24.2 2 30 7.8 30 15 V41 C30 48.2 24.2 54 17 54 H2 C0.9 54 0 54.9 0 56"
              />
            </svg>
            <span className="relative z-[1] grid place-items-center">
              <span className="max-[700px]:grid">
                {leftPanelOpen ? <ChevronLeft size={17} /> : <ChevronRight size={17} />}
              </span>
            </span>
          </button>
        </div>
        <section className="relative flex [min-width:0] flex-1 flex-col [background:var(--color-ui-blue-20)] dark:bg-(--surface-page) dark:text-(--text-primary)">
          {activeTool === "select" && !assistantShapePicking && <InvertedCanvasCursor />}
          <div
            className={String.raw`canvas-stage relative flex-1 dark:bg-ui-slate-310 [&_.react-flow\_\_node:has(.diagram-node.line.is-selected)]:bg-transparent [&_.react-flow\_\_node:has(.diagram-node.line.is-selected)]:shadow-none [&_.react-flow\_\_node:has(.diagram-node.line.is-selected)]:[outline:none] [&_.react-flow\_\_node:has(.diagram-node.line.is-selected)]:[background:transparent] [&_.react-flow\_\_node:has(.diagram-node.line.is-selected)]:[border:0] ${singleLineSelection ? String.raw`hide-line-selection [&_.react-flow\_\_nodesselection-rect]:hidden` : ""} [&.assistant-shape-picking_.react-flow\_\_node]:cursor-crosshair! [&.assistant-shape-picking_.react-flow\_\_pane]:cursor-crosshair! [&.export-transparent]:[background-color:transparent]! dark:[&.exporting]:bg-[#f8fafc] [&.exporting_.panel-reopen]:hidden [&.exporting_.react-flow]:h-full [&.exporting_.react-flow]:w-full [&.exporting_.react-flow\_\_node_.react-flow\_\_handle]:opacity-0 [&.tool-draw_.react-flow\_\_pane]:cursor-crosshair [&.tool-eraser_.react-flow\_\_pane]:[cursor:url('/cursors/eraser.svg')_3_21,_crosshair]! [&.tool-hand_.react-flow\_\_pane]:cursor-grab [&.tool-hand_.react-flow\_\_pane:active]:cursor-grabbing [&.tool-pencil_.react-flow\_\_pane]:[cursor:url('/cursors/pencil.svg')_3_21,_crosshair]! [&:not(.tool-draw):not(.tool-hand):not(.assistant-shape-picking)_.react-flow\_\_node]:cursor-default! [&:not(.tool-draw):not(.tool-hand):not(.assistant-shape-picking)_.react-flow\_\_pane]:cursor-default! [@media(hover:hover)_and_(pointer:fine)]:supports-[mix-blend-mode:difference]:[.inverted-canvas-cursor-ready_&:not(.tool-draw):not(.tool-hand):not(.assistant-shape-picking)_.react-flow\_\_node]:cursor-none! [@media(hover:hover)_and_(pointer:fine)]:supports-[mix-blend-mode:difference]:[.inverted-canvas-cursor-ready_&:not(.tool-draw):not(.tool-hand):not(.assistant-shape-picking)_.react-flow\_\_pane]:cursor-none! [min-height:0]${activeTool === "hand" ? " tool-hand" : activeTool === "select" ? "" : " tool-draw"}${activeTool === "pencil" ? " tool-pencil" : activeTool === "eraser" ? " tool-eraser" : ""}${assistantShapePicking ? " assistant-shape-picking" : ""}`}
            style={canvasBackgroundColor ? { backgroundColor: canvasBackgroundColor } : undefined}
            ref={canvas}
            onPointerDownCapture={onDrawingPointerDown}
            onPointerMoveCapture={(event) => {
              if (!isTrial) {
                broadcastCursor(reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY }));
              }
              onDrawingPointerMove(event);
            }}
            onPointerUpCapture={onDrawingPointerUp}
            onPointerCancelCapture={onDrawingPointerCancel}
            onClickCapture={suppressDrawingClick}
            onContextMenuCapture={handleCanvasContextMenu}
          >
            <CanvasToolbar
              activeTool={activeTool}
              onSelectTool={(tool) => {
                setActiveTool(tool);
                if (tool !== "select") {
                  setAssistantShapePicking(false);
                }
              }}
            />
            <div
              className="absolute bottom-4 left-4 z-[12] flex items-center gap-3 text-[#29434c] max-[700px]:hidden [.canvas-stage.exporting_&]:hidden"
              role="toolbar"
              aria-label="Canvas navigation"
            >
              <div className="flex h-12 items-center overflow-hidden rounded-(--ui-radius) shadow-[0_8px_24px_rgba(37,_73,_82,_0.14)] [background:rgba(255,_255,_255,_0.96)] [border:1px_solid_var(--color-ui-teal-350)]">
                <span
                  className="min-w-18 p-[0_12px] text-center text-ui-15 text-ui-slate-280"
                  aria-label={`Zoom ${Math.round(viewport.zoom * 100)} percent`}
                >
                  {Math.round(viewport.zoom * 100)}%
                </span>
                <button
                  type="button"
                  className={`inline-flex h-12 w-12 items-center justify-center text-inherit hover:bg-ui-teal-140 hover:text-ui-teal-870 [&.active]:bg-ui-teal-140 [&.active]:text-ui-teal-870 [.canvas-history-buttons_.canvas-navigation-button_+_&]:text-ui-slate-180 canvas-navigation-button${miniMapOpen ? " active" : ""}`}
                  aria-label={miniMapOpen ? "Hide canvas preview" : "Show canvas preview"}
                  aria-pressed={miniMapOpen}
                  title={miniMapOpen ? "Hide canvas preview" : "Show canvas preview"}
                  onClick={() => setMiniMapOpen((open) => !open)}
                >
                  <MapIcon size={19} strokeWidth={1.8} />
                </button>
              </div>
              <div className="canvas-history-buttons flex h-12 items-center overflow-hidden rounded-(--ui-radius) shadow-[0_8px_24px_rgba(37,_73,_82,_0.14)] [background:rgba(255,_255,_255,_0.96)] [border:1px_solid_var(--color-ui-teal-350)]">
                <button
                  type="button"
                  className="canvas-navigation-button inline-flex h-12 w-12 items-center justify-center text-inherit hover:bg-ui-teal-140 hover:text-ui-teal-870 [&.active]:bg-ui-teal-140 [&.active]:text-ui-teal-870 [.canvas-history-buttons_.canvas-navigation-button_+_&]:text-ui-slate-180"
                  aria-label="Undo"
                  title="Undo"
                  onClick={undoDiagram}
                >
                  <Undo2 size={19} strokeWidth={1.8} />
                </button>
                <button
                  type="button"
                  className="canvas-navigation-button inline-flex h-12 w-12 items-center justify-center text-inherit hover:bg-ui-teal-140 hover:text-ui-teal-870 [&.active]:bg-ui-teal-140 [&.active]:text-ui-teal-870 [.canvas-history-buttons_.canvas-navigation-button_+_&]:text-ui-slate-180"
                  aria-label="Redo"
                  title="Redo"
                  onClick={redoDiagram}
                >
                  <Redo2 size={19} strokeWidth={1.8} />
                </button>
              </div>
            </div>
            {miniMapOpen && (
              <div
                className="absolute bottom-19 left-4 z-[11] box-border grid h-47.5 w-70 place-items-center overflow-hidden rounded-(--ui-radius) bg-white p-2 shadow-[0_10px_32px_rgba(31,_57,_65,_0.18)] max-[700px]:hidden"
                aria-label="Canvas preview"
              >
                <MiniMap
                  className="[&_.react-flow\_\_minimap-mask]:pointer-events-auto [&_.react-flow\_\_minimap-mask]:cursor-grab [&.react-flow\_\_minimap]:relative! [&.react-flow\_\_minimap]:inset-auto! [&.react-flow\_\_minimap]:m-auto [&.react-flow\_\_minimap]:block [&.react-flow\_\_minimap]:h-full! [&.react-flow\_\_minimap]:max-h-full [&.react-flow\_\_minimap]:w-full! [&.react-flow\_\_minimap]:max-w-full [&.react-flow\_\_minimap]:self-center [&.react-flow\_\_minimap]:justify-self-center [&.react-flow\_\_minimap]:rounded-lg [&.react-flow\_\_minimap]:border-0 [&.react-flow\_\_minimap]:shadow-none"
                  pannable
                  zoomable
                  offsetScale={0}
                  nodeStrokeWidth={1.5}
                  nodeColor={(node) => (node.type === "image" ? "#b8d9e1" : "#8bb7c3")}
                  nodeStrokeColor="#527b89"
                  maskColor="transparent"
                  bgColor="#f7fafb"
                  ariaLabel="Diagram overview"
                />
              </div>
            )}
            <DrawingPreviewOverlay overlayRef={drawingPreviewRef} />
            {selectedLayoutNodes.length >= 2 && (
              <div
                className="selection-toolbar absolute [top:72px] [left:50%] [z-index:20] flex [transform:translateX(-50%)] items-center gap-1 rounded-(--ui-radius) [padding:6px_8px] whitespace-nowrap text-(--text-primary) shadow-[0_8px_26px_rgb(30_57_64_/_12%),_0_1px_3px_rgb(30_57_64_/_6%)] select-none [background:rgb(255_255_255_/_96%)] [border:1px_solid_var(--color-ui-teal-310)] dark:border-(--border-subtle) dark:text-(--text-primary) dark:shadow-[0_9px_28px_rgb(0_0_0_/_32%)] dark:[background:rgb(31_42_46_/_96%)] dark:[.app-shell_&]:border-(--border-subtle) dark:[.app-shell_&]:text-(--text-primary) dark:[.app-shell_&]:shadow-[0_9px_28px_rgb(0_0_0_/_32%)] dark:[.app-shell_&]:[background:rgb(31_42_46_/_96%)] [.canvas-stage.exporting_&]:hidden"
                role="toolbar"
                aria-label="Align selected shapes"
              >
                <span className="p-[0_5px_0_2px] text-[#698087] [font:var(--text-ui-10)_'Google_Sans',_monospace]">
                  {selectedLayoutNodes.length} selected
                </span>
                <Button
                  variant="quiet"
                  iconOnly
                  size="compact"
                  type="button"
                  onClick={() => alignSelected("left")}
                  title="Align left"
                >
                  <AlignLeft size={14} />
                </Button>
                <Button
                  variant="quiet"
                  iconOnly
                  size="compact"
                  type="button"
                  onClick={() => alignSelected("centerX")}
                  title="Horizontal centers"
                >
                  <AlignCenter size={14} />
                </Button>
                <Button
                  variant="quiet"
                  iconOnly
                  size="compact"
                  type="button"
                  onClick={() => alignSelected("right")}
                  title="Align right"
                >
                  <AlignRight size={14} />
                </Button>
                <span className="[margin:0_3px] [height:18px] [width:1px] [background:#dbe7e9]" />
                <Button
                  variant="quiet"
                  iconOnly
                  size="compact"
                  type="button"
                  onClick={() => alignSelected("top")}
                  title="Align top"
                >
                  <AlignVerticalJustifyStart size={14} />
                </Button>
                <Button
                  variant="quiet"
                  iconOnly
                  size="compact"
                  type="button"
                  onClick={() => alignSelected("centerY")}
                  title="Vertical centers"
                >
                  <AlignVerticalJustifyCenter size={14} />
                </Button>
                <Button
                  variant="quiet"
                  iconOnly
                  size="compact"
                  type="button"
                  onClick={() => alignSelected("bottom")}
                  title="Align bottom"
                >
                  <AlignVerticalJustifyEnd size={14} />
                </Button>
              </div>
            )}
            <ReactFlow
              className={flowClassName}
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onlyRenderVisibleElements={false}
              onNodesChange={(changes) => {
                const isDragging = changes.some((c) => c.type === "position" && c.dragging === true);
                if (isDragging) {
                  if (!draggingSnapshotTaken.current) {
                    draggingSnapshotTaken.current = true;
                    snapshot();
                  }
                  const positionUpdates = changes
                    .filter(
                      (c): c is typeof c & { type: "position"; position: { x: number; y: number } } =>
                        c.type === "position" && Boolean(c.position),
                    )
                    .map((c) => ({ id: c.id, position: { x: c.position.x, y: c.position.y } }));
                  if (positionUpdates.length > 0) {
                    broadcastPositions(positionUpdates);
                  }
                } else if (changes.some((c) => c.type === "position" && c.dragging === false)) {
                  draggingSnapshotTaken.current = false;
                }
                onNodesChange(changes);
              }}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onReconnect={onReconnect}
              edgesReconnectable
              reconnectRadius={24}
              nodesConnectable={activeTool === "select"}
              nodesDraggable={activeTool === "select"}
              elementsSelectable={activeTool === "select"}
              onNodeDragStart={handleNodeDragStart}
              onNodeDragStop={handleNodeDragStop}
              onNodeDoubleClick={(_, node) => {
                if (!assistantShapePicking) {
                  setEditingNodeId(node.id);
                }
              }}
              onNodeClick={(event, n) => {
                if (assistantShapePicking) {
                  const name = n.data.label.trim() || n.data.kind;
                  if (assistantMentionRef.current) {
                    assistantMentionRef.current(name);
                  } else {
                    const current = assistantDraftRef.current;
                    const separator = current && !/\s$/u.test(current) ? " " : "";
                    assistantDraftRef.current = `${current}${separator}#${name} `;
                  }
                  setAssistantShapeMentions((mentions) =>
                    mentions.some((mention) => mention.id === n.id)
                      ? mentions
                      : [...mentions, { id: n.id, name, kind: n.data.kind }],
                  );
                  setAssistantShapePicking(false);
                  setEditingNodeId(null);
                  setContextMenu(null);
                  event.preventDefault();
                  return;
                }
                setEditingNodeId(null);
                setContextMenu(null);
                if (event.ctrlKey || event.metaKey) {
                  setEdges((items) => items.map((item) => ({ ...item, selected: false })));
                  if (n.selected) {
                    if (selectedId === n.id) {
                      const fallback = nodes.find((item) => item.id !== n.id && item.selected);
                      setSelectedId(fallback?.id ?? "");
                    }
                  } else {
                    setSelectedId(n.id);
                  }
                  return;
                }
                setSelectedId(n.id);
                setNodes((items) => withSelection(items, n.id));
                setEdges((items) => withSelection(items, null));
              }}
              onEdgeClick={(_, e) => {
                if (assistantShapePicking) {
                  return;
                }
                setEditingNodeId(null);
                setSelectedId(e.id);
                setEdges((items) => withSelection(items, e.id));
                setNodes((items) => withSelection(items, null));
              }}
              onSelectionChange={({ nodes: selectedNodes }) => {
                if (!isTrial) {
                  broadcastSelection(selectedNodes.map((node) => node.id));
                }
                const selectedNodeIds = new Set(selectedNodes.map((node) => node.id));
                setEdges((items) => {
                  const next = items.map((edge) => ({
                    ...edge,
                    selected: selectedNodeIds.has(edge.source) && selectedNodeIds.has(edge.target),
                  }));
                  return next.every((edge, index) => edge.selected === items[index]?.selected) ? items : next;
                });
              }}
              onSelectionStart={(event) => {
                selectionStart.current = { x: event.clientX, y: event.clientY };
              }}
              onSelectionEnd={(event) => {
                const start = selectionStart.current;
                selectionStart.current = null;
                if (!start || !canvas.current || !("clientX" in event)) {
                  return;
                }
                if (!("clientY" in event) || typeof event.clientX !== "number" || typeof event.clientY !== "number") {
                  return;
                }
                const end = event;
                const selection = {
                  left: Math.min(start.x, end.clientX),
                  right: Math.max(start.x, end.clientX),
                  top: Math.min(start.y, end.clientY),
                  bottom: Math.max(start.y, end.clientY),
                };
                if (selection.right - selection.left < 4 || selection.bottom - selection.top < 4) {
                  return;
                }
                const intersects = (rect: DOMRect) =>
                  rect.right >= selection.left &&
                  rect.left <= selection.right &&
                  rect.bottom >= selection.top &&
                  rect.top <= selection.bottom;
                const selectedEdgeIds = new Set(
                  edges
                    .filter((edge) => {
                      const element = [
                        ...required(canvas.current, "Canvas is not mounted").querySelectorAll<SVGGElement>(
                          ".react-flow__edge",
                        ),
                      ].find((candidate) => candidate.getAttribute("data-id") === edge.id);
                      return element ? intersects(element.getBoundingClientRect()) : false;
                    })
                    .map((edge) => edge.id),
                );
                if (selectedEdgeIds.size) {
                  setEdges((items) => items.map((edge) => ({ ...edge, selected: selectedEdgeIds.has(edge.id) })));
                  setSelectedId(selectedEdgeIds.values().next().value ?? "");
                }
              }}
              onPaneClick={() => {
                if (suppressPaneClick.current || activeTool !== "select" || assistantShapePicking) {
                  suppressPaneClick.current = false;
                  return;
                }
                setSelectedId("");
                setContextMenu(null);
                setNodes((items) => items.map((item) => ({ ...item, selected: false })));
                setEdges((items) => items.map((item) => ({ ...item, selected: false })));
              }}
              panOnDrag={activeTool === "hand" ? true : hasCoarsePointer ? false : [1]}
              panActivationKeyCode="Space"
              zoomOnScroll={false}
              minZoom={0.2}
              maxZoom={5}
              selectionOnDrag={activeTool === "select"}
              selectionMode={SelectionMode.Partial}
              multiSelectionKeyCode={["Control", "Meta"]}
              snapToGrid={snap}
              snapGrid={[16, 16]}
              fitView
              defaultEdgeOptions={{ type: "smart" }}
            >
              {canvasGridStyle === "dots" && (
                <Background
                  className="[.canvas-stage.exporting_&]:hidden"
                  variant={BackgroundVariant.Dots}
                  gap={20}
                  size={2}
                  color="#b8cbd0"
                />
              )}
              {canvasGridStyle === "squares" && (
                <Background
                  className="[.canvas-stage.exporting_&]:hidden"
                  variant={BackgroundVariant.Lines}
                  gap={20}
                  color="#b8cbd0"
                />
              )}
              <ReferenceImageLayer
                reference={referenceImage}
                visible={referenceVisible}
                onDimensions={(width, height) => {
                  if (referenceImage && (referenceImage.width !== width || referenceImage.height !== height)) {
                    setReferenceImage({ ...referenceImage, width, height });
                  }
                }}
              />
            </ReactFlow>
            {collaborationEnabled && <RemoteCursors peers={collabPeers} />}
            {assistant.chatBusy && (
              <AssistantWorkingOverlay targetNodeIds={assistantWorkingNodeIds} workingLabel={assistant.workingLabel} />
            )}
            {contextMenu && (
              <div
                className="shape-context-menu fixed [z-index:100] grid [min-width:190px] [border-radius:var(--ui-radius)] [padding:5px] [box-shadow:0_10px_28px_rgb(37_73_82_/_18%)] [background:#fff] [border:1px_solid_var(--color-ui-teal-350)] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) [&_button]:w-full [.canvas-stage.exporting_&]:hidden"
                style={{ left: contextMenu.x, top: contextMenu.y }}
              >
                <Button variant="menu" size="compact" type="button" onClick={() => showNodeInCode(contextMenu.nodeId)}>
                  <FileJson size={14} /> Show in Code Pane
                </Button>
                {nodes.some((node) => node.id === contextMenu.nodeId && node.data.kind === "image") && (
                  <Button variant="menu" size="compact" type="button" onClick={() => changeImage(contextMenu.nodeId)}>
                    <ImagePlus size={14} /> Change Image
                  </Button>
                )}
                {contextMenu.nodeIds.length === 1 && (
                  <Button
                    variant="menu"
                    size="compact"
                    type="button"
                    onClick={() => {
                      selectSingleNode(contextMenu.nodeId);
                      setContextMenu(null);
                    }}
                  >
                    <PanelRight size={14} /> Edit Properties
                  </Button>
                )}
                <Button
                  variant="menu"
                  size="compact"
                  type="button"
                  onClick={() => changeLayerOrder(contextMenu.nodeIds, "front")}
                >
                  <ChevronUp size={14} /> Bring to Front
                </Button>
                <Button
                  variant="menu"
                  size="compact"
                  type="button"
                  onClick={() => changeLayerOrder(contextMenu.nodeIds, "back")}
                >
                  <ChevronDown size={14} /> Bring to Back
                </Button>
                <Button
                  variant="menu"
                  size="compact"
                  type="button"
                  onClick={() => changeLayerOrder(contextMenu.nodeIds, "forward")}
                >
                  <ChevronUp size={14} /> Move Front
                </Button>
                <Button
                  variant="menu"
                  size="compact"
                  type="button"
                  onClick={() => changeLayerOrder(contextMenu.nodeIds, "backward")}
                >
                  <ChevronDown size={14} /> Move Back
                </Button>
                <Button
                  variant="menu"
                  size="compact"
                  type="button"
                  onClick={() => exportSelectedPng(contextMenu.nodeIds)}
                >
                  <Download size={14} /> Export Shape(s) PNG
                </Button>
              </div>
            )}
          </div>
        </section>
        {inspectorPopupVisible && (
          <aside
            className="absolute top-0 right-3 bottom-0 z-[28] [margin-block:auto] box-border flex h-[min(700px,_calc(100dvh_-_160px))] max-w-[min(420px,_calc(100vw_-_24px))] min-w-0 [animation:inspector-popup-enter_180ms_cubic-bezier(0.22,_1,_0.36,_1)_both] flex-col overflow-hidden rounded-(--ui-radius) bg-(--surface-panel) text-(--text-primary) shadow-[0_12px_32px_rgb(24_47_54_/_16%)] [border:1px_solid_var(--border-subtle)] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) dark:[&_h2]:text-(--text-primary) [&>*]:min-w-0"
            style={{ width: rightWidth }}
          >
            <div className="flex [min-height:0] flex-1 flex-col [padding:18px_17px_15px] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary)">
              <div className="panel-heading flex items-start justify-between dark:text-(--text-primary)">
                <div>
                  <Eyebrow>Selection</Eyebrow>
                  <Heading>
                    {showPencilOptions
                      ? activeFreehandMode === "highlighter"
                        ? "Highlighter"
                        : "Pencil"
                      : selectedEdge
                        ? "Connector"
                        : selected
                          ? `${selected.data.kind.charAt(0).toUpperCase()}${selected.data.kind.slice(1)}`
                          : "Properties"}
                  </Heading>
                </div>
              </div>
              {showPencilOptions ? (
                <div
                  className="inspector-tabs mt-[23px] mb-4 flex gap-ui-15"
                  role="tablist"
                  aria-label={activeFreehandMode === "highlighter" ? "Highlighter inspector" : "Pencil inspector"}
                >
                  <InspectorTabButton active onClick={() => undefined}>
                    Appearance
                  </InspectorTabButton>
                </div>
              ) : (
                !labelShapeConfigurationOpen && (
                  <div className="inspector-tabs mt-[23px] mb-4 flex gap-ui-15" role="tablist" aria-label="Inspector">
                    {availableTabs.map((t) => (
                      <InspectorTabButton active={activeTab === t} key={t} onClick={() => setTab(t)}>
                        {selected?.data.kind === "line" && t === "connector" ? "Text" : t}
                      </InspectorTabButton>
                    ))}
                  </div>
                )
              )}
              <div
                className="inspector-scroll [min-height:0] flex-1 [scrollbar-width:none] [overflow-x:hidden] [overflow-y:auto] pb-2.5 dark:bg-(--surface-panel) dark:text-(--text-primary) [&_*]:[scrollbar-width:none] [&_*::-webkit-scrollbar]:hidden [&_*::-webkit-scrollbar]:h-0 [&_*::-webkit-scrollbar]:w-0 [&::-webkit-scrollbar]:hidden [&::-webkit-scrollbar]:h-0 [&::-webkit-scrollbar]:w-0"
                ref={inspectorScrollRef}
                onScroll={(event) => saveInspectorScroll(activeTab, event.currentTarget.scrollTop)}
              >
                {showPencilOptions && (
                  <PencilOptionsPanel
                    mode={activeFreehandMode}
                    pencilSettings={selectedPencilSettings}
                    onPencilSettingsChange={(settings) => {
                      if (activeFreehandMode === "highlighter") {
                        setHighlighterSettings(settings);
                      } else {
                        setPencilSettings(settings);
                      }
                      if (selected?.data.kind === "freehand") {
                        const patch: Partial<NodeData> = {
                          border: settings.color,
                          borderWidth: settings.thickness / (viewport.zoom || 1),
                          freehandStyle: settings.style,
                        };
                        if (settings.opacity !== undefined) {
                          patch.borderOpacity = settings.opacity;
                        }
                        updateSelected(patch);
                      }
                    }}
                  />
                )}
                {selected && !selectedEdge && activeTab === "text" && (
                  <TextPanel data={selected.data} update={updateSelected} />
                )}
                {!showPencilOptions && selected && !selectedEdge && activeTab === "appearance" && (
                  <AppearancePanel
                    data={selected.data}
                    update={updateSelected}
                    arrange={arrangeSelectedFrame}
                    onPencilColorChange={(color) => setPencilSettings((prev) => ({ ...prev, color }))}
                  />
                )}
                {selected && !selectedEdge && activeTab === "themes" && (
                  <ThemePanel
                    apply={(t) =>
                      updateSelected({
                        fill: t.fill,
                        border: t.border,
                        textColor: t.text,
                      })
                    }
                    sloppiness={selected.data.sloppiness ?? 0}
                    onSloppinessChange={(sloppiness) => updateSelected({ sloppiness })}
                  />
                )}
                {selected?.data.kind === "line" && !selectedEdge && activeTab === "connector" && (
                  <ConnectorPanel
                    key={selectedId}
                    data={lineConnectorData(selected.data)}
                    update={(patch) => updateSelected(lineNodePatch(patch))}
                    includeLabelColors={false}
                    includeAppearance={false}
                    includeRouting={false}
                    onConfigurationOpenChange={setLabelShapeConfigurationOpen}
                  />
                )}
                {selectedEdge && activeTab === "connector" && (
                  <ConnectorPanel
                    key={selectedId}
                    data={required(selectedEdge.data, "Missing edge data")}
                    update={updateEdge}
                    onConfigurationOpenChange={setLabelShapeConfigurationOpen}
                  />
                )}
              </div>
              {(selected || selectedEdge) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="regular"
                  onClick={() => {
                    snapshot();
                    setNodes((ns) => ns.filter((n) => n.id !== selectedId));
                    setEdges((es) =>
                      es.filter((e) => e.id !== selectedId && e.source !== selectedId && e.target !== selectedId),
                    );
                    setSelectedId("");
                  }}
                >
                  <Trash2 size={14} /> Delete selected
                </Button>
              )}
            </div>
            <div
              className="panel-resizer absolute [top:0] [bottom:0] [z-index:30] [width:6px] [cursor:col-resize] [touch-action:none] hover:[opacity:0.45] hover:[background:var(--color-ui-teal-600)] [.app-shell_&:active]:bg-transparent [.app-shell_&:active]:[opacity:1] [.app-shell_&:hover]:bg-transparent [.app-shell_&:hover]:[opacity:1] [.panel-resizer&]:left-[-3px]"
              onPointerDown={(event) => startPanelResize("right", event)}
            />
          </aside>
        )}
        <div
          className="absolute top-3.5 right-3 z-[44] flex items-center gap-ui-7 max-[700px]:hidden"
          role="group"
          aria-label="Canvas actions"
        >
          <Button
            iconOnly
            type="button"
            variant="tinted"
            size="medium"
            title={copyPngBusy ? "Copying image…" : "Copy image"}
            aria-label="Copy image"
            aria-busy={copyPngBusy}
            disabled={copyPngBusy || exportBusy}
            onClick={() => void copyPngToClipboard()}
          >
            <Copy size={16} />
          </Button>
          <Button
            iconOnly
            type="button"
            variant="tinted"
            size="medium"
            title="Present"
            aria-label="Present diagram"
            onClick={() => window.open(`/present/${project.id}`, "_blank", "noopener,noreferrer")}
          >
            <PresentationIcon size={16} />
          </Button>
          <Button
            iconOnly
            type="button"
            variant="tinted"
            size="medium"
            title="Export"
            aria-label="Export diagram"
            disabled={exportBusy}
            onClick={() => openExportShare("export")}
          >
            <Download size={16} />
          </Button>
          <Button
            iconOnly
            type="button"
            variant="tinted"
            size="medium"
            title="Share"
            aria-label="Share diagram"
            disabled={exportBusy}
            onClick={() => openExportShare("share")}
          >
            <Share2 size={16} />
          </Button>
          {isTrial && (
            <Button type="button" variant="primary" size="medium" onClick={onSignIn}>
              <LogIn size={15} aria-hidden="true" /> Sign in
            </Button>
          )}
        </div>
      </div>
      {assistantPopupOpen && (
        <aside
          ref={assistantPopupControls.popupRef}
          className={`fixed right-[auto] bottom-[auto] z-[54] flex h-[min(580px,_calc(100dvh_-_104px))] max-h-[calc(100dvh_-_24px)] min-h-0 w-[min(360px,_calc(100vw_-_24px))] max-w-[min(720px,_calc(100vw_-_24px))] [animation:inspector-popup-enter_180ms_cubic-bezier(0.22,_1,_0.36,_1)_both] flex-col overflow-hidden rounded-(--ui-radius) bg-(--surface-panel) text-(--text-primary) shadow-[0_16px_44px_rgb(24_47_54_/_22%)] [border:1px_solid_var(--border-subtle)] assistant-popup${assistantPopupControls.isMinimized ? " min-h-0! rounded-(--ui-radius)" : ""}`}
          id="assistant-popup"
          aria-label="Diagram assistant"
          style={assistantPopupControls.style}
          onPointerMove={assistantPopupControls.onPointerMove}
          onPointerUp={assistantPopupControls.onPointerEnd}
          onPointerCancel={assistantPopupControls.onPointerEnd}
        >
          {assistantPopupControls.isMinimized ? (
            <div
              className="flex min-h-full [flex:1_1_auto] cursor-grab touch-none items-center justify-between gap-2.5 p-[6px_7px_6px_12px] select-none [border-bottom:0] active:cursor-grabbing"
              onPointerDown={assistantPopupControls.onDragStart}
            >
              <div className="flex items-center gap-2 text-ui-13 text-(--text-primary) [&>.noun-project-ai-icon]:text-(--button-hover-color) [&>svg]:text-(--button-hover-color) [.assistant-popup-minimized_&]:gap-ui-7 [.assistant-popup-minimized_&]:text-ui-12">
                <NounProjectAiIcon size={18} />
                <strong>Assistant</strong>
              </div>
              <div className="flex [flex:0_0_auto] items-center gap-0.5">
                <Button
                  type="button"
                  variant="quiet"
                  title="Restore Assistant"
                  aria-label="Restore Assistant"
                  onClick={() => {
                    setAssistantInitialInput(assistantDraftRef.current);
                    assistantPopupControls.restore();
                  }}
                >
                  <Maximize2 size={16} />
                </Button>
                <Button
                  type="button"
                  variant="quiet"
                  title="Close Assistant"
                  aria-label="Close Assistant"
                  onClick={closeAssistantPopup}
                >
                  <X size={16} />
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div
                className="flex min-h-12 [flex:0_0_auto] cursor-grab touch-none items-center justify-between gap-2.5 p-[8px_12px_8px_15px] select-none [border-bottom:1px_solid_var(--border-subtle)] active:cursor-grabbing"
                onPointerDown={assistantPopupControls.onDragStart}
              >
                <div className="flex items-center gap-2 text-ui-13 text-(--text-primary) [&>.noun-project-ai-icon]:text-(--button-hover-color) [&>svg]:text-(--button-hover-color) [.assistant-popup-minimized_&]:gap-ui-7 [.assistant-popup-minimized_&]:text-ui-12">
                  <NounProjectAiIcon size={18} />
                  <strong>Assistant</strong>
                </div>
                <div className="flex [flex:0_0_auto] items-center gap-1">
                  <Button
                    type="button"
                    variant="quiet"
                    title="Minimize Assistant"
                    aria-label="Minimize Assistant"
                    onClick={assistantPopupControls.minimize}
                  >
                    <Minimize2 size={16} />
                  </Button>
                  <Button
                    type="button"
                    variant="quiet"
                    title="Assistant settings"
                    aria-label="Open assistant settings in your profile"
                    onClick={() => navigate("/profile#assistant-settings")}
                  >
                    <Settings2 size={16} />
                  </Button>
                  <Button
                    type="button"
                    variant="quiet"
                    title="Close Assistant"
                    aria-label="Close Assistant"
                    onClick={closeAssistantPopup}
                  >
                    <X size={16} />
                  </Button>
                </div>
              </div>
              <section
                className="dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) [.assistant-popup_&]:flex [.assistant-popup_&]:min-h-0 [.assistant-popup_&]:[flex:1_1_auto] [.assistant-popup_&]:flex-col [.assistant-popup_&]:overflow-hidden [.assistant-popup_&]:bg-(--surface-panel)"
                aria-label="Diagram assistant"
              >
                <Suspense fallback={null}>
                  <AssistantPanel
                    skillName={assistant.activeSkill.name}
                    skillId={assistant.activeSkill.id}
                    skillChoices={[
                      ...SKILL_DOWNLOADS.map((skill) => ({
                        id: `system:${skill.version}`,
                        name:
                          skill.section === "specialized"
                            ? "Use case diagrams (Specialized)"
                            : `Diagram generation (${skill.status})`,
                        source: "system" as const,
                        href: skill.href,
                        section: skill.section,
                      })),
                      ...readLocalSkills().map((skill) => ({
                        id: `mine:${skill.id}:${skill.version}`,
                        name: `${skill.name} · ${skill.version}`,
                        source: "mine" as const,
                        content: skill.content,
                      })),
                    ]}
                    onSelectSkill={assistant.chooseSkill}
                    modelId={assistant.chatModel}
                    modelChoices={assistant.modelChoices}
                    onSelectModel={(modelId) => {
                      void assistant.chooseAssistantModel(modelId);
                    }}
                    messages={assistant.chatMessages}
                    busy={assistant.chatBusy}
                    initialInput={assistantInitialInput}
                    attachments={assistant.chatAttachments}
                    shapeMentions={assistantShapeMentions}
                    shapeOptions={assistantShapeOptions}
                    shapePicking={assistantShapePicking}
                    error={assistant.chatError}
                    onInputChange={handleAssistantInputChange}
                    appendMentionRef={assistantMentionRef}
                    onAttachmentsChange={assistant.setChatAttachments}
                    onToggleShapePicking={() => {
                      setActiveTool("select");
                      setAssistantShapePicking((picking) => !picking);
                    }}
                    onSelectShapeMention={(shape) => {
                      setAssistantShapeMentions((mentions) =>
                        mentions.some((mention) => mention.id === shape.id) ? mentions : [...mentions, shape],
                      );
                    }}
                    onSend={(text, attachments) => {
                      assistantDraftRef.current = "";
                      setAssistantWorkingNodeIds(assistantShapeMentions.map((mention) => mention.id));
                      setAssistantShapeMentions([]);
                      void assistant.sendChatMessage(text, attachments);
                    }}
                    onStop={() =>
                      assistant.stopAssistantRequest("Stopped. Your prompt remains in the durable conversation.")
                    }
                  />
                </Suspense>
                {ASSISTANT_OPERATIONS_ENABLED && (
                  <p className="dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-secondary) [.assistant-popup_&]:m-0 [.assistant-popup_&]:[flex:0_0_auto] [.assistant-popup_&]:bg-(--surface-panel) [.assistant-popup_&]:p-[0_28px_9px_12px] [.assistant-popup_&]:text-center [.assistant-popup_&]:text-ui-9 [.assistant-popup_&]:leading-[1.35] [.assistant-popup_&]:text-(--text-secondary)">
                    Enter to send · Shift+Enter for a new line · Images up to 8 MB, text files up to 1 MB
                  </p>
                )}
              </section>
              <button
                type="button"
                className="absolute right-[5px] bottom-[5px] z-[2] grid h-4.5 min-h-4.5 w-4.5 min-w-4.5 cursor-nwse-resize touch-none place-items-center bg-transparent p-0 text-(--text-secondary) [border:0] [&:hover>span]:[opacity:1] [&>span]:block [&>span]:h-2 [&>span]:w-2 [&>span]:[opacity:0.65] [&>span]:[border-bottom:2px_solid_currentColor] [&>span]:[border-right:2px_solid_currentColor]"
                title="Resize Assistant. Use arrow keys to adjust."
                aria-label="Resize Assistant"
                aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
                onPointerDown={assistantPopupControls.onResizeStart}
                onKeyDown={assistantPopupControls.onResizeKeyDown}
              >
                <span aria-hidden="true" />
              </button>
            </>
          )}
        </aside>
      )}
      <div className="fixed right-4.5 bottom-4.5 z-[55] max-[700px]:hidden">
        <Button
          iconOnly
          type="button"
          variant="raised"
          size="large"
          title={`${assistantPopupOpen ? "Close" : "Open"} Assistant · Icon by Bakunetsu Kaito, The Noun Project`}
          aria-label={assistantPopupOpen ? "Close Assistant" : "Open Assistant"}
          aria-expanded={assistantPopupOpen}
          aria-controls="assistant-popup"
          onClick={() => {
            if (assistantPopupOpen) {
              setAssistantPopupOpen(false);
              setAssistantShapePicking(false);
              return;
            }
            openAssistantPopup();
          }}
        >
          <NounProjectAiIcon size={21} />
        </Button>
      </div>
      {exportOpen && (
        <>
          <div className="fixed [inset:0] [z-index:100] grid [place-items:center] [background:rgba(20,_48,_57,_0.28)]">
            <section
              className="export-dialog [max-height:calc(100vh_-_28px)] [width:min(420px,_calc(100vw_-_28px))] [overflow-y:auto] [border-radius:var(--ui-radius)] p-5 [box-shadow:0_18px_50px_rgba(19,_57,_67,_0.2)] [background:#fff] [border:1px_solid_var(--color-ui-teal-450)] max-[520px]:p-4 dark:border-(--border-subtle)! dark:bg-(--surface-panel)! dark:text-(--text-primary) dark:shadow-[0_18px_50px_rgb(0_0_0_/_38%)] dark:[&_:is(.field>span,_.export-margin,_.export-tabs_button:not(.active))]:text-(--text-secondary)"
              role="dialog"
              aria-modal="true"
              aria-labelledby="export-title"
            >
              <div className="flex items-start justify-between pb-4 [border-bottom:1px_solid_var(--color-ui-slate-40)] dark:border-(--border-subtle)! [&_h2]:m-0 dark:[&_h2]:text-(--text-primary)">
                <div>
                  <Eyebrow>Canvas export</Eyebrow>
                  <Heading id="export-title">Export &amp; Share</Heading>
                </div>
                <Button type="button" variant="quiet" onClick={() => setExportOpen(false)}>
                  <X size={17} />
                </Button>
              </div>
              <div
                className="export-tabs flex gap-4.5 border-b border-(--border-subtle) [&_button]:rounded-none [&_button]:border-b-2 [&_button]:border-transparent [&_button]:px-0.5 [&_button]:pt-ui-11 [&_button]:pb-ui-9 [&_button]:text-ui-12 [&_button]:font-semibold [&_button]:text-(--text-secondary) [&_button.active]:border-ui-teal-760 [&_button.active]:text-ui-teal-880 dark:[&_button.active]:border-[#55afbd] dark:[&_button.active]:text-ui-teal-510 [&_button:hover]:border-ui-teal-520"
                role="tablist"
              >
                <button
                  type="button"
                  className={exportTab === "export" ? "active" : ""}
                  onClick={() => setExportTab("export")}
                >
                  Export
                </button>
                <button
                  type="button"
                  className={exportTab === "link" ? "active" : ""}
                  onClick={() => setExportTab("link")}
                >
                  Link
                </button>
                <button
                  type="button"
                  className={exportTab === "share" ? "active" : ""}
                  onClick={() => setExportTab("share")}
                >
                  Share
                </button>
              </div>
              {exportTab === "export" ? (
                <>
                  {exportFormat !== "json" && (
                    <div className="m-[14px_0_4px]">
                      <div className="relative grid [height:150px] [place-items:center] overflow-hidden [background:var(--color-ui-teal-60)] [border:1px_solid_var(--color-ui-teal-370)] [&_img]:h-full [&_img]:w-full [&_img]:[object-fit:contain]">
                        {exportPreviewLoading || (!exportPreview && !exportPreviewFailed) ? (
                          <div
                            className="flex items-center gap-2 text-ui-10 [letter-spacing:0.02em] text-ui-slate-160"
                            role="status"
                            aria-live="polite"
                          >
                            <span
                              className="h-4 w-4 [flex:0_0_auto] [animation:export-spin_0.75s_linear_infinite] rounded-full [border-width:2px] [border-top-color:var(--color-ui-teal-840)] [border:3px_solid_var(--color-ui-teal-380)]"
                              aria-hidden="true"
                            />
                            <span>Rendering preview…</span>
                          </div>
                        ) : exportPreviewFailed ? (
                          <div className="flex items-center gap-2 text-ui-10 [letter-spacing:0.02em] [color:#9a641f]">
                            Preview unavailable
                          </div>
                        ) : (
                          <>
                            <img src={exportPreview} alt="Diagram export preview" />
                            <button
                              className="absolute right-[7px] bottom-[7px] z-[2] inline-flex min-h-7.5 items-center gap-ui-5 rounded-(--ui-radius) bg-white p-[5px_8px] text-ui-10 font-bold text-ui-teal-880 shadow-[0_2px_7px_rgb(24_58_67_/_12%)] [border:1px_solid_#c8dbde] dark:[.export-dialog_&]:border-(--border-subtle)! dark:[.export-dialog_&]:text-(--text-primary)! dark:[.export-dialog_&]:[background:rgb(32_40_44_/_94%)]! dark:[.export-dialog_&:hover]:bg-(--surface-hover)! dark:[.export-dialog_&:hover]:text-ui-teal-510!"
                              type="button"
                              title="View the full export image"
                              aria-label="Open full preview"
                              aria-haspopup="dialog"
                              onClick={() => {
                                setExportPreviewZoom(100);
                                setExportPreviewOpen(true);
                              }}
                            >
                              <Maximize2 size={13} aria-hidden="true" /> Full preview
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                  <div className="grid gap-ui-15 [padding:18px_0_10px]">
                    <Field label="Format">
                      <Select
                        value={exportFormat}
                        onChange={(e) =>
                          setExportFormat(
                            Schema.decodeUnknownSync(Schema.Literals(["png", "svg", "jpg", "json"]))(e.target.value),
                          )
                        }
                      >
                        <option value="json">JSON</option>
                        <option value="png">PNG</option>
                        <option value="svg">SVG</option>
                        <option value="jpg">JPG</option>
                      </Select>
                    </Field>
                    {(exportFormat === "png" || exportFormat === "jpg") && (
                      <Field label="DPI">
                        <Select value={exportDpi} onChange={(e) => setExportDpi(+e.target.value)}>
                          <option value="96">96 DPI</option>
                          <option value="144">144 DPI</option>
                          <option value="192">192 DPI</option>
                          <option value="300">300 DPI</option>
                        </Select>
                      </Field>
                    )}
                    {exportFormat === "jpg" && (
                      <Field label="Quality">
                        <Slider
                          min="40"
                          max="100"
                          value={exportQuality}
                          onChange={(e) => setExportQuality(+e.target.value)}
                        />
                        <b>{exportQuality}%</b>
                      </Field>
                    )}
                    {exportFormat !== "json" && (
                      <div className="flex flex-wrap items-center justify-between gap-2.5">
                        {exportFormat !== "jpg" && (
                          <label className="flex items-center gap-2 text-ui-11 text-ui-slate-240 [&_input]:[accent-color:#00546d] dark:[.export-dialog_&]:text-(--text-secondary)">
                            <Checkbox checked={exportTransparent} onChange={setExportTransparent} /> Transparent
                            background
                          </label>
                        )}
                        <label
                          className="export-margin inline-flex items-center gap-ui-5 text-ui-11 text-(--text-secondary)"
                          title="Space around the diagram in the exported image"
                        >
                          <span>Margin</span>
                          <div className="w-[58px]">
                            <Text
                              variant="compact"
                              type="number"
                              min={0}
                              max={400}
                              step={4}
                              value={exportMargin}
                              aria-label="Export margin in pixels"
                              onChange={(e) => setExportMargin(clampExportMargin(Number(e.target.value)))}
                            />
                          </div>
                          <span>px</span>
                        </label>
                      </div>
                    )}
                  </div>
                  <div className="flex justify-end gap-2 [padding-top:15px] [border-top:1px_solid_var(--color-ui-slate-40)] dark:border-(--border-subtle)!">
                    <Button variant="secondary" type="button" onClick={() => setExportOpen(false)}>
                      Cancel
                    </Button>
                    <Button type="button" variant="primary" disabled={exportBusy} onClick={() => void exportImage()}>
                      <Download size={15} /> Download {exportFormat.toUpperCase()}
                    </Button>
                  </div>
                </>
              ) : exportTab === "link" ? (
                isTrial ? (
                  <TrialFeaturePrompt feature="Link sharing" onSignIn={onSignIn} />
                ) : (
                  <div className="share-panel pt-4.5">
                    <Field label="Image format">
                      <Select
                        value={shareFormat}
                        disabled={shareLoading || Boolean(shareUrl) || shareBusy || shareDeleteBusy}
                        title={shareUrl ? "Delete the current public URL before changing format" : undefined}
                        onChange={(event) => {
                          setShareFormat(Schema.decodeUnknownSync(shareFormatSchema)(event.target.value));
                          setShareUrl("");
                          setShareError("");
                        }}
                      >
                        <option value="png">PNG</option>
                        <option value="svg">SVG</option>
                      </Select>
                    </Field>
                    <EditorHint>Create a public, read-only image URL for this project.</EditorHint>
                    {sharedImageStale && (
                      <div
                        className="[margin:14px_0_0] mt-4 grid gap-ui-7 [border-radius:var(--ui-radius)] [padding:10px_11px] text-ui-10 [line-height:1.45] text-ui-amber-100 [background:var(--color-ui-amber-30)] [border:1px_solid_var(--color-ui-amber-40)] [&_button]:[justify-self:start] [&_span]:text-ui-amber-80 [&_strong]:text-ui-10"
                        role="status"
                      >
                        <strong>Shared image is stale.</strong>
                        <span>Your public image no longer matches this canvas.</span>
                        <Button
                          variant="secondary"
                          type="button"
                          disabled={shareBusy || shareDeleteBusy || exportBusy}
                          onClick={() => void saveShare()}
                        >
                          {shareBusy ? "Sharing…" : "Update public URL"}
                        </Button>
                      </div>
                    )}
                    {shareUrl && (
                      <div className="[margin:14px_0] grid gap-2.5 [padding:11px] [background:var(--color-ui-teal-100)] [border:1px_solid_var(--color-ui-teal-370)] [&_code]:leading-[1.5] [&_code]:[overflow-wrap:anywhere] [&_code]:text-ui-teal-900 [&_code]:[font:var(--text-ui-11)_'Google_Sans',_monospace]">
                        <code>
                          {window.location.origin}
                          {shareUrl}
                        </code>
                        <div className="flex flex-wrap gap-ui-7 max-[520px]:grid max-[520px]:[grid-template-columns:1fr] max-[520px]:[&_button]:w-full">
                          <Button
                            variant="secondary"
                            type="button"
                            onClick={() => void navigator.clipboard?.writeText(`${window.location.origin}${shareUrl}`)}
                          >
                            <Copy size={14} /> Copy public URL
                          </Button>
                          <Button
                            type="button"
                            variant="destructive"
                            disabled={shareBusy || shareDeleteBusy}
                            onClick={() => void stopSharing()}
                          >
                            {shareDeleteBusy ? "Stopping…" : "Delete public URL"}
                          </Button>
                        </div>
                      </div>
                    )}
                    {shareError && <EditorError>{shareError}</EditorError>}
                    <div className="flex justify-end gap-2 [padding-top:15px] [border-top:1px_solid_var(--color-ui-slate-40)] dark:border-(--border-subtle)!">
                      <Button variant="secondary" type="button" onClick={() => setExportOpen(false)}>
                        Cancel
                      </Button>
                      {shareLoading ? (
                        <span
                          className="ml-auto [align-self:center] text-ui-teal-830 [font:var(--text-ui-10)_'Google_Sans',_monospace]"
                          role="status"
                        >
                          Checking public URL…
                        </span>
                      ) : shareUrl ? (
                        sharedImageStale ? (
                          <Button
                            type="button"
                            variant="primary"
                            disabled={shareBusy || shareDeleteBusy || exportBusy}
                            onClick={() => void saveShare()}
                          >
                            {shareBusy ? "Sharing…" : "Update public URL"}
                          </Button>
                        ) : (
                          <span
                            className="ml-auto [align-self:center] text-ui-teal-830 [font:var(--text-ui-10)_'Google_Sans',_monospace]"
                            role="status"
                          >
                            Public URL active
                          </span>
                        )
                      ) : (
                        <Button
                          type="button"
                          variant="primary"
                          disabled={shareBusy || shareDeleteBusy || exportBusy}
                          onClick={() => void saveShare()}
                        >
                          {shareBusy ? "Sharing…" : "Create public URL"}
                        </Button>
                      )}
                    </div>
                  </div>
                )
              ) : isTrial ? (
                <TrialFeaturePrompt feature="Share" onSignIn={onSignIn} />
              ) : (
                <div className="live-share-panel pt-4.5">
                  {isDev ? (
                    <LocalTunnelSharePanel
                      projectId={project.id}
                      enabled={localTunnelEnabled}
                      onEnabledChange={setLocalTunnelEnabled}
                      peers={collabPeers}
                      status={collabStatus}
                    />
                  ) : (
                    <CollaboratorsSharePanel projectId={project.id} getAccessToken={getAccessToken} />
                  )}
                  <h3 className="mb-2 text-ui-11 font-bold text-(--text-primary)">Public sharing settings</h3>
                  <EditorHint>
                    Embed this diagram in presentation mode anywhere with an iframe. The link always shows the latest
                    saved version and needs no account.
                  </EditorHint>
                  <SharingToggle
                    label="Public sharing"
                    description="Anyone with the link can open this diagram."
                    checked={liveShareEnabled}
                    busy={liveShareBusy}
                    disabled={liveShareLoading || liveShareBusy}
                    onToggle={() => void updateLiveShare(!liveShareEnabled, liveShareTools)}
                  />
                  <SharingToggle
                    label="Presentation tools"
                    description="Show the toolbar, laser pointer, and annotation tools."
                    checked={liveShareTools}
                    busy={liveShareBusy}
                    disabled={liveShareLoading || liveShareBusy}
                    onToggle={() => void updateLiveShare(liveShareEnabled, !liveShareTools)}
                  />
                  {liveShareError && <EditorError>{liveShareError}</EditorError>}
                  {liveShareEnabled && liveShareUrl ? (
                    <>
                      <div className="mt-3.5 grid gap-ui-9 [border-radius:var(--ui-radius)] [padding:11px] [background:var(--color-ui-teal-100)] [border:1px_solid_var(--color-ui-teal-370)] [&_code]:block [&_code]:max-h-18 [&_code]:overflow-auto [&_code]:[overflow-wrap:anywhere] [&_code]:text-ui-teal-900 [&_code]:[font:var(--text-ui-10)_/_1.5_'Google_Sans',_monospace]">
                        <span className="text-ui-9 font-bold [letter-spacing:0.08em] text-ui-slate-160 uppercase">
                          Public link
                        </span>
                        <code>{liveShareUrl}</code>
                        <div className="flex flex-wrap gap-ui-7">
                          <Button
                            variant="secondary"
                            type="button"
                            onClick={() => void copyLiveShare(liveShareUrl, "link")}
                          >
                            <Copy size={13} /> {liveShareCopied === "link" ? "Copied" : "Copy link"}
                          </Button>
                          <Button
                            variant="secondary"
                            type="button"
                            onClick={() => window.open(liveShareUrl, "_blank", "noopener,noreferrer")}
                          >
                            <PresentationIcon size={13} /> Open preview
                          </Button>
                        </div>
                      </div>
                      <div className="mt-3 [border-radius:var(--ui-radius)] [background:var(--color-ui-teal-100)] [border:1px_solid_var(--color-ui-teal-370)] [&_code]:block [&_code]:[overflow-wrap:anywhere] [&_code]:whitespace-pre-wrap [&_code]:text-ui-teal-900 [&_code]:[font:var(--text-ui-10)_/_1.55_'Google_Sans',_monospace] [&_pre]:m-0 [&_pre]:max-h-33 [&_pre]:overflow-auto [&_pre]:p-2.5">
                        <div className="flex items-center justify-between gap-2 [padding:7px_10px] text-ui-9 font-bold [letter-spacing:0.08em] text-ui-blue-90 uppercase [border-bottom:1px_solid_#dde8ea]">
                          <span>Iframe embed</span>
                          <Button
                            variant="secondary"
                            type="button"
                            onClick={() => void copyLiveShare(liveShareIframe, "iframe")}
                          >
                            <Copy size={12} /> {liveShareCopied === "iframe" ? "Copied" : "Copy code"}
                          </Button>
                        </div>
                        <pre>
                          <code>{liveShareIframe}</code>
                        </pre>
                      </div>
                      <EditorHint>
                        Paste the snippet into any page.{" "}
                        {liveShareTools ? "Presentation tools are on." : "Presentation tools are hidden."}
                      </EditorHint>
                    </>
                  ) : (
                    <div className="mt-3.5 flex items-center gap-ui-9 [border-radius:var(--ui-radius)] p-3.5 text-ui-10 [line-height:1.45] text-ui-slate-160 [background:var(--color-ui-blue-30)] [border:1px_dashed_#cfdee0] [&_svg]:[flex:0_0_auto] [&_svg]:text-[#8fb2b8]">
                      <Link2 size={16} />
                      <span>
                        {liveShareLoading
                          ? "Loading sharing settings…"
                          : "Turn on public sharing to generate a presentation link and iframe embed."}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-end gap-2 [padding-top:15px] [border-top:1px_solid_var(--color-ui-slate-40)] dark:border-(--border-subtle)!">
                    <Button variant="secondary" type="button" onClick={() => setExportOpen(false)}>
                      Close
                    </Button>
                  </div>
                </div>
              )}
            </section>
          </div>
          {exportPreviewOpen && exportPreview && (
            <div className="fixed [inset:0] [z-index:240] grid [place-items:center] p-6 [background:rgb(15_38_46_/_58%)] max-[520px]:p-2.5">
              <section
                className="flex [height:min(840px,_calc(100vh_-_48px))] [width:min(1120px,_100%)] flex-col overflow-hidden rounded-(--ui-radius) [box-shadow:0_26px_80px_rgb(12_40_48_/_32%)] [background:#fff] [border:1px_solid_var(--color-ui-teal-450)] max-[520px]:[height:calc(100vh_-_20px)] dark:border-(--border-subtle)! dark:bg-(--surface-panel)! dark:text-(--text-primary) dark:shadow-[0_18px_50px_rgb(0_0_0_/_38%)]"
                role="dialog"
                aria-modal="true"
                aria-labelledby="export-preview-title"
              >
                <header className="flex flex-wrap items-center justify-between gap-2.5 [padding:12px_14px] [border-bottom:1px_solid_var(--color-ui-slate-40)] dark:border-(--border-subtle)! [&_h3]:m-[2px_0_0] [&_h3]:text-ui-16 [&_h3]:text-[#143c49]">
                  <div>
                    <Eyebrow>Full preview</Eyebrow>
                    <h3 id="export-preview-title">Export image</h3>
                  </div>
                  <div
                    className="inline-flex items-center gap-ui-5 [&_span]:min-w-12 [&_span]:text-center [&_span]:text-ui-slate-220 [&_span]:[font:var(--text-ui-11)_'Google_Sans',_monospace]"
                    role="toolbar"
                    aria-label="Preview zoom"
                  >
                    <Button
                      variant="quiet"
                      iconOnly
                      size="compact"
                      type="button"
                      onClick={() => setExportPreviewZoom((value) => Math.max(25, value - 25))}
                      title="Zoom out"
                      aria-label="Zoom out"
                    >
                      <Minus size={14} />
                    </Button>
                    <span>{exportPreviewZoom}%</span>
                    <Button
                      variant="quiet"
                      iconOnly
                      size="compact"
                      type="button"
                      onClick={() => setExportPreviewZoom((value) => Math.min(400, value + 25))}
                      title="Zoom in"
                      aria-label="Zoom in"
                    >
                      <Plus size={14} />
                    </Button>
                    <Button
                      variant="secondary"
                      type="button"
                      onClick={() => setExportPreviewZoom(100)}
                      title="Fit to width"
                    >
                      Fit
                    </Button>
                    <Button
                      variant="quiet"
                      type="button"
                      onClick={() => setExportPreviewOpen(false)}
                      title="Close preview"
                      aria-label="Close preview"
                    >
                      <X size={16} />
                    </Button>
                  </div>
                  <p className="m-0 [flex:0_0_100%] rounded-(--ui-radius) bg-(--surface-hover) p-[8px_10px] text-ui-11 leading-[1.45] text-(--text-secondary) [border:1px_solid_var(--control-border)]">
                    This low-quality preview loads faster; downloaded exports use your selected resolution.
                  </p>
                </header>
                <div className="[min-height:0] flex-1 overflow-auto bg-ui-teal-60 [background-image:linear-gradient(45deg,_#e7eef0_25%,_transparent_25%),_linear-gradient(-45deg,_#e7eef0_25%,_transparent_25%),_linear-gradient(45deg,_transparent_75%,_#e7eef0_75%),_linear-gradient(-45deg,_transparent_75%,_#e7eef0_75%)] [background-size:18px_18px] [background-position:0_0,_0_9px,_9px_-9px,_-9px_0] p-4.5 max-[520px]:p-3 [&_img]:m-[0_auto] [&_img]:block [&_img]:h-auto [&_img]:max-w-[none] [&_img]:shadow-[0_4px_18px_rgb(23_60_70_/_10%)]">
                  <img
                    src={exportPreview}
                    alt="Full diagram export preview"
                    style={{ width: `${exportPreviewZoom}%` }}
                  />
                </div>
              </section>
            </div>
          )}
        </>
      )}
      {importOpen && (
        <div className="fixed [inset:0] [z-index:220] grid [place-items:center] p-6 [background:rgb(18_39_46_/_42%)]">
          <section
            className="import-dialog flex [height:min(720px,_calc(100vh_-_48px))] [width:min(820px,_100%)] flex-col p-5.5 [box-shadow:0_22px_70px_rgb(19_57_67_/_25%)] [background:#fff] [border:1px_solid_var(--color-ui-teal-450)]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-title"
          >
            <div className="flex items-start justify-between pb-3.5 [border-bottom:1px_solid_var(--color-ui-slate-40)] [&_h2]:m-[4px_0_0] [&_h2]:text-ui-21 [&_h2]:tracking-[-0.5px] [&_h2]:text-(--text-primary)">
              <div>
                <Eyebrow>Diagram source</Eyebrow>
                <Heading id="import-title">Import JSON</Heading>
              </div>
              <Button type="button" variant="quiet" onClick={() => setImportOpen(false)}>
                <X size={17} />
              </Button>
            </div>
            <EditorHint>
              Paste an Archboard diagram object or choose a `.json` file. It must contain `nodes` and `edges` arrays.
            </EditorHint>
            <label
              className={`mb-2.5 grid [justify-items:center] gap-ui-5 [border-radius:var(--ui-radius)] p-4.5 text-center [color:#6c858b] [background:var(--color-ui-teal-30)] [border:1px_dashed_#a9cbd0] [transition:border-color_0.15s,_background_0.15s,_color_0.15s] [&_span]:[font:var(--text-ui-10)_'Google_Sans',_monospace] [&_strong]:text-ui-12 [&_strong]:text-ui-teal-850 [&_svg]:text-ui-teal-730 [&.is-dragging]:border-ui-teal-730 [&.is-dragging]:bg-[#e8f5f7] [&.is-dragging]:text-[#075d73] cursor-pointer${importDragActive ? " is-dragging" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                setImportDragActive(true);
              }}
              onDragLeave={() => setImportDragActive(false)}
              onDrop={(event) => {
                event.preventDefault();
                setImportDragActive(false);
                const file = event.dataTransfer.files[0];
                if (file) {
                  readImportFile(file);
                }
              }}
            >
              <Upload size={22} />
              <strong>{importFileName || "Drop a JSON file here"}</strong>
              <span>{importFileName ? "File loaded into the code preview" : "or click to browse for a JSON file"}</span>
              <input
                className="hidden"
                type="file"
                accept=".json,application/json"
                onChange={(event) => event.target.files?.[0] && readImportFile(event.target.files[0])}
              />
            </label>
            <textarea
              className="min-h-0 w-full flex-1 resize-none rounded-(--ui-radius) bg-ui-teal-30 p-3 [tab-size:2] text-[#294957] outline-none [border:1px_solid_#c6dadd] [font:var(--text-ui-11)_/_1.55_'Google_Sans',_monospace] focus:[border-color:#6aaab4] focus:[box-shadow:0_0_0_2px_rgb(74_151_165_/_12%)]"
              value={importDraft}
              onChange={(event) => setImportDraft(event.target.value)}
              spellCheck={false}
              aria-label="Import diagram JSON"
            />
            {importError && <EditorError>{importError}</EditorError>}
            <div className="flex items-center justify-end gap-2 pt-3.5">
              <Button variant="secondary" type="button" onClick={() => setImportOpen(false)}>
                Cancel
              </Button>
              <Button type="button" variant="primary" onClick={() => applyDiagramJson(importDraft, true)}>
                <Upload size={15} /> Upload JSON
              </Button>
            </div>
          </section>
        </div>
      )}
      {codeFullscreen && (
        <div className="fixed [inset:0] [z-index:300] grid [place-items:center] p-6 [background:rgb(18_39_46_/_48%)]">
          <section
            className="flex [height:min(860px,_94vh)] [min-height:0] [width:min(1180px,_100%)] flex-col overflow-hidden [border-radius:var(--ui-radius)] [box-shadow:0_24px_80px_rgb(15_48_58_/_28%)] [background:#fff] [border:1px_solid_var(--color-ui-teal-360)] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary)"
            role="dialog"
            aria-modal="true"
            aria-labelledby="fullscreen-code-title"
          >
            <header className="code-fullscreen-head grid [grid-template-columns:minmax(150px,_1fr)_minmax(260px,_420px)_auto] items-center gap-4 [padding:18px_22px_14px] [border-bottom:1px_solid_var(--color-ui-teal-320)] max-[760px]:flex max-[760px]:flex-wrap max-[760px]:items-start max-[760px]:gap-3 max-[760px]:p-3.5 [&_h2]:m-[4px_0_0] [&_h2]:text-ui-20 max-[760px]:[&>div:first-child]:[flex:1_1_100%]">
              <div>
                <Eyebrow>Editable source</Eyebrow>
                <Heading id="fullscreen-code-title">
                  {codeFormat === "mermaid" ? "Mermaid Markdown" : "Diagram JSON"}
                </Heading>
              </div>
              <CodeFormatTabs
                label="Full screen code format"
                format={codeFormat}
                onChange={(format) => {
                  cancelPendingCodeApply();
                  setCodeFormat(format);
                  setCodeDraftOverride(null);
                }}
              />
              <div className="grid w-full flex-[1_1_100%] grid-cols-2 items-center gap-1.5 [.code-fullscreen-head_&]:flex [.code-fullscreen-head_&]:flex-wrap">
                <Button
                  type="button"
                  variant="quiet"
                  size="compact"
                  onClick={refreshCodeSource}
                  title={`Refresh ${codeFormat === "mermaid" ? "Mermaid" : "JSON"}`}
                >
                  <RefreshCw size={13} /> Refresh
                </Button>
                <Button
                  type="button"
                  variant="quiet"
                  size="compact"
                  onClick={() => void copyCodeSource()}
                  title="Copy current code"
                >
                  <Copy size={13} /> {codeCopied ? "Copied" : "Copy"}
                </Button>
                {codeFormat === "mermaid" && (
                  <Button
                    type="button"
                    variant="quiet"
                    size="compact"
                    onClick={downloadMermaidMarkdown}
                    title="Download Markdown"
                  >
                    <Download size={13} /> .md
                  </Button>
                )}
                <Button
                  type="button"
                  variant="quiet"
                  size="compact"
                  onClick={() => setCodeFullscreen(false)}
                  title="Close full screen"
                >
                  <X size={16} /> Close
                </Button>
              </div>
            </header>
            <div className="[min-height:0] flex-1 overflow-hidden">
              <CodeEditor
                className="size-full"
                value={codeFormat === "mermaid" ? mermaidDiagram(nodes, edges) : codeDraft}
                readOnly={codeFormat === "mermaid"}
                language={codeFormat === "mermaid" ? "none" : "json"}
                ariaLabel={codeFormat === "mermaid" ? "Mermaid source" : "Diagram JSON"}
                onReady={(editor) => {
                  codeEditorRef.current = editor;
                }}
                onChange={(value) => {
                  if (codeFormat === "json") {
                    updateCodeDraft(value);
                  }
                }}
              />
            </div>
            {codeError && <EditorError>{codeError}</EditorError>}
          </section>
        </div>
      )}
      {exportBusy && showExportLoading && (
        <div
          className="fixed [inset:0] [z-index:1000] grid [cursor:progress] [place-items:center] [backdrop-filter:blur(2px)] [background:rgb(18_39_46_/_48%)]"
          role="status"
          aria-live="polite"
        >
          <div className="grid [min-width:230px] [justify-items:center] gap-ui-9 [border-radius:var(--ui-radius)] [padding:26px_32px] text-center text-ui-blue-190 [box-shadow:0_24px_70px_rgb(15_48_58_/_28%)] [background:#fff] [border:1px_solid_var(--color-ui-teal-360)] [&_span:last-child]:text-ui-11 [&_span:last-child]:text-ui-slate-160 [&_strong]:text-ui-14">
            <span className="mb-0.5 h-8.5 w-8.5 [flex:0_0_auto] [animation:export-spin_0.75s_linear_infinite] rounded-full [border-top-color:var(--color-ui-teal-840)] [border:3px_solid_var(--color-ui-teal-380)]" />
            <strong>Exporting image</strong>
            <span>Rendering your diagram...</span>
          </div>
        </div>
      )}
    </main>
  );
}

function SharingToggle({
  label,
  description,
  checked,
  busy,
  disabled,
  onToggle,
}: {
  label: string;
  description: string;
  checked: boolean;
  busy: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-busy={busy}
      disabled={disabled}
      className="group mb-2 flex [width:100%] cursor-pointer items-start gap-ui-11 [border-radius:var(--ui-radius)] [padding:10px_11px] text-left text-ui-teal-850 [background:var(--color-ui-teal-20)] [border:1px_solid_var(--color-ui-teal-340)] hover:border-ui-teal-520 hover:[background:var(--color-ui-teal-50)] disabled:[cursor:progress] disabled:[opacity:0.65] [&:disabled:hover]:border-ui-teal-340 [&:disabled:hover]:bg-ui-teal-20"
      onClick={onToggle}
    >
      <span
        className="relative [margin-top:1px] [height:19px] [width:34px] [flex:0_0_auto] [border-radius:999px] [background:#cbdadd] [transition:background_0.15s] group-aria-checked:bg-ui-teal-840"
        aria-hidden="true"
      >
        <span className="absolute [top:2px] [left:2px] [height:15px] [width:15px] [border-radius:50%] [box-shadow:0_1px_3px_rgb(24_58_67_/_25%)] [background:#fff] [transition:transform_0.15s] group-aria-checked:[transform:translateX(15px)]" />
      </span>
      <span className="grid [min-width:0] gap-0.5 [&_small]:text-ui-10 [&_small]:leading-[1.4] [&_small]:text-ui-slate-160 [&_strong]:text-ui-11 [&_strong]:font-bold">
        <strong>{label}</strong>
        <small>{description}</small>
      </span>
    </button>
  );
}

type CodeFormat = "json" | "mermaid";
function CodeFormatTabs({
  label,
  format,
  onChange,
}: {
  label: string;
  format: CodeFormat;
  onChange: (format: CodeFormat) => void;
}) {
  return (
    <div
      className="inline-flex [width:100%] [flex:1_1_100%] gap-4 [border-radius:0] [padding:0] [background:transparent] [border:0] [&_button]:relative [&_button]:inline-flex [&_button]:min-h-8 [&_button]:min-w-0 [&_button]:[flex:0_0_auto] [&_button]:cursor-pointer [&_button]:items-center [&_button]:justify-center [&_button]:gap-1.5 [&_button]:rounded-[0]! [&_button]:bg-transparent [&_button]:p-[0_2px_7px] [&_button]:text-[11.5px] [&_button]:font-semibold [&_button]:whitespace-nowrap [&_button]:text-[#5c7c85] [&_button]:[border-bottom:2px_solid_transparent] [&_button]:[border:0] [&_button]:[transition:color_0.15s_ease,_border-color_0.15s_ease] dark:[&_button]:text-(--text-secondary) [&_button_svg]:h-[13px] [&_button_svg]:w-[13px] [&_button_svg]:[flex-shrink:0] [&_button.active]:[border-bottom-color:var(--color-ui-teal-760)] [&_button.active]:bg-transparent [&_button.active]:font-bold [&_button.active]:text-ui-teal-840 [&_button.active]:[box-shadow:none] dark:[&_button.active]:text-[#a8dce3] [&_button.active:not(:disabled):hover]:[border-bottom-color:var(--color-ui-teal-760)] [&_button:focus-visible]:shadow-[0_0_0_2px_rgb(74_157_179_/_30%)] [&_button:focus-visible]:outline-none [&_button:hover]:bg-[#e7f2f4] [&_button:hover]:text-ui-teal-840 [&_button:not(:disabled):hover]:[border-color:transparent] [&_button:not(:disabled):hover]:[border-bottom-color:var(--color-ui-teal-520)] [&_button:not(:disabled):hover]:bg-transparent [.code-fullscreen-head_&]:w-full max-[760px]:[.code-fullscreen-head_&]:w-auto max-[760px]:[.code-fullscreen-head_&]:[flex:1_1_auto] max-[480px]:[.code-fullscreen-head_&]:w-full"
      role="tablist"
      aria-label={label}
    >
      {(["json", "mermaid"] as const).map((value) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={value === format}
          className={value === format ? "active" : ""}
          onClick={() => onChange(value)}
        >
          {value === "json" ? (
            <>
              <FileJson size={13} /> JSON
            </>
          ) : (
            <>
              <Code2 size={13} /> Mermaid
            </>
          )}
        </button>
      ))}
    </div>
  );
}
