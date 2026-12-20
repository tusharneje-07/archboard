import type { OnMount } from "@monaco-editor/react";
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
import { z } from "zod";

import { NounProjectAiIcon } from "@/components/ui/NounProjectAiIcon";

import { logger } from "../../../scripts/logger.mjs";
import { Button } from "../../components/ui/Button";
import { Checkbox } from "../../components/ui/Checkbox";
import { Select } from "../../components/ui/Select";
import { Slider } from "../../components/ui/Slider";
import { Text } from "../../components/ui/Text";
import { Textarea } from "../../components/ui/Textarea";
import { useLatestValue } from "../../components/useLatestValue";
import { isDomNode, isElement } from "../../lib/dom";
import type { Metadata } from "../../lib/validation";
import { isError, isRecord } from "../../lib/validation";
import { ASSISTANT_OPERATIONS_ENABLED } from "../assistant/assistant.constants";
import type { AssistantShapeMention } from "../assistant/AssistantChat";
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
  connectionPointCount,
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
  imageUploadFromFile,
  imageUploadFromSvg,
  withUploadedImage,
  withoutImageContent,
} from "../diagram/imageUpload";
import type { UploadedImage } from "../diagram/imageUpload";
import { lineConnectorData, lineNodePatch } from "../diagram/lineData";
import type { EdgeData, NodeData, Project, ShapeKind } from "../diagram/types";
import type { ShareFormat } from "../projects/project-api";
import {
  deleteProjectShare,
  getLiveShareSettings,
  getProjectShares,
  publishProjectShare,
  setLiveShareSettings,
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
  readActiveProject,
  readExportSettings,
  readInspectorScrollPositions,
  readInspectorTab,
  renameProjectRecord,
  saveActiveDiagram,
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
import { CanvasToolbar, canvasToolShortcuts } from "./CanvasToolbar";
import type { CanvasTool, PencilSettings } from "./CanvasToolbar";
import type { NodeUpdate } from "./InspectorPanels";
import { AppearancePanel, ConnectorPanel, Field, Layers, TextPanel, ThemePanel } from "./InspectorPanels";
import { InvertedCanvasCursor } from "./InvertedCanvasCursor";
import { TrialFeaturePrompt } from "./TrialFeaturePrompt";
import { WorkspaceMenu } from "./WorkspaceMenu";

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

const MonacoEditor = lazy(() => import("@monaco-editor/react"));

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
        className="diagram-reference-layer [pointer-events:none] block [max-height:none] [max-width:none] select-none [border:0]"
        src={reference.src}
        alt=""
        draggable={false}
        style={{
          position: "absolute",
          left: reference.position.x,
          top: reference.position.y,
          width: reference.width && reference.height ? reference.width : undefined,
          height: reference.width && reference.height ? reference.height : undefined,
          opacity: reference.opacity,
          objectFit: "fill",
          pointerEvents: "none",
          userSelect: "none",
          zIndex: -1,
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
  flowPoints?: Array<CanvasPoint>;
  screenPoints?: Array<CanvasPoint>;
  pencil?: PencilSettings;
};
type ShapePlacement = {
  width?: number;
  height?: number;
  lineArrow?: "none" | "single";
  lineAngle?: number;
  freehand?: {
    points: Array<CanvasPoint>;
    color: string;
    thickness: number;
    style: PencilSettings["style"];
  };
};

function snapDrawingPoint(point: CanvasPoint, shouldSnap: boolean): CanvasPoint {
  return shouldSnap ? { x: Math.round(point.x / 16) * 16, y: Math.round(point.y / 16) * 16 } : point;
}

function drawingPreviewStyle(gesture: DrawingGesture): CSSProperties {
  if (gesture.tool === "pencil") {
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

function drawingPreviewPoints(gesture: DrawingGesture): Array<CanvasPoint> {
  const points = [...(gesture.screenPoints ?? [gesture.screenStart])];
  const lastPoint = points.at(-1);
  if (!lastPoint || Math.hypot(gesture.screenEnd.x - lastPoint.x, gesture.screenEnd.y - lastPoint.y) > 0.01) {
    points.push(gesture.screenEnd);
  }
  return points;
}

function pencilStrokeDash(style: PencilSettings["style"], thickness: number): string | undefined {
  if (style === "dotted") {
    return `${Math.max(1, thickness)} ${Math.max(2, thickness * 2.2)}`;
  }
  if (style === "dashed") {
    return `${Math.max(5, thickness * 4)} ${Math.max(4, thickness * 3)}`;
  }
  return undefined;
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
};

function DrawingPreviewOverlay({ overlayRef }: { overlayRef: RefObject<DrawingPreviewHandle | null> }) {
  const [drawingPreview, setDrawingPreview] = useState<DrawingGesture | null>(null);
  useImperativeHandle(overlayRef, () => ({ setPreview: setDrawingPreview }), []);

  if (!drawingPreview) {
    return null;
  }
  if (drawingPreview.tool === "pencil") {
    return (
      <svg className="canvas-pencil-preview" aria-hidden="true">
        <polyline
          points={drawingPreviewPoints(drawingPreview)
            .map((point) => `${point.x},${point.y}`)
            .join(" ")}
          fill="none"
          stroke={drawingPreview.pencil?.color ?? "#176b7d"}
          strokeWidth={drawingPreview.pencil?.thickness ?? 2}
          strokeDasharray={pencilStrokeDash(
            drawingPreview.pencil?.style ?? "solid",
            drawingPreview.pencil?.thickness ?? 2,
          )}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <div
      className={`canvas-drawing-preview drawing-${drawingPreview.tool}`}
      style={drawingPreviewStyle(drawingPreview)}
      aria-hidden="true"
    />
  );
}

type EditorProps = {
  project: Project;
  getAccessToken: () => Promise<string | null>;
  syncProjectToRemote: (project: Project) => Promise<void>;
  isTrial: boolean;
  onSignIn: () => void;
};

export function Editor({ project, getAccessToken, syncProjectToRemote, isTrial, onSignIn }: EditorProps) {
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
  const assistantDiagramRef = useRef({ nodes, edges, referenceImage, projectName: project.name });
  useLatestValue(assistantDiagramRef, { nodes, edges, referenceImage, projectName: project.name });
  const dispatchAssistantTool = async (name: string, args: Metadata): Promise<Metadata> => {
    const current = assistantDiagramRef.current;
    const diagram = diagramSchema.parse({ nodes: current.nodes, edges: current.edges });
    if (current.referenceImage) {
      diagram.referenceImage = current.referenceImage;
    }
    if (name === "read_diagram") {
      return { ok: true, ...readDiagram(diagram) };
    }
    if (name === "edit_diagram") {
      const result = applyDiagramPatch(diagram, args.patch);
      if (!result.ok) {
        return result;
      }
      const normalizedNodes = normalizeDiagramNodes(result.diagram.nodes);
      snapshot();
      setNodes(normalizedNodes);
      setEdges(normalizeDiagramEdges(result.diagram.edges));
      setReferenceImage(result.diagram.referenceImage ?? null);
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
  const [snap] = useState(true);
  const [leftTab, setLeftTab] = useState<"layers" | "code">("layers");
  const [leftPanelOpen, setLeftPanelOpen] = useState(false);
  const [miniMapOpen, setMiniMapOpen] = useState(false);
  const [activeTool, setActiveTool] = useState<CanvasTool>("select");
  const [pencilSettings, setPencilSettings] = useState<PencilSettings>({
    color: "#176b7d",
    thickness: 2,
    style: "solid",
  });
  const drawingPreviewRef = useRef<DrawingPreviewHandle | null>(null);
  const draggingSnapshotTaken = useRef(false);
  const latestPersistenceRef = useRef({ projectId: project.id, nodes, edges });
  useLatestValue(latestPersistenceRef, { projectId: project.id, nodes, edges });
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
  const [sharePublishedRevision, setSharePublishedRevision] = useState("");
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
  const [_codeEditorReady, setCodeEditorReady] = useState(0);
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
      Boolean(sharePublishedRevision) &&
      ((leftPanelOpen && leftTab === "layers") || exportOpen) &&
      sharePublishedRevision !== diagramRevision(),
    [sharePublishedRevision, leftPanelOpen, leftTab, exportOpen, diagramRevision],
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
    void getProjectShares(getAccessToken, project.id)
      .then((result) => {
        if (active) {
          const current = result.shares.find((share) => share.format === shareFormat);
          setSharePublishedRevision(current?.revision ?? "");
          setShareUrl(current?.url ?? "");
        }
      })
      .catch(() => {
        /* Sharing is optional until the first publish. */
      })
      .finally(() => {
        if (active) {
          setShareLoadedKey(shareKey);
        }
      });
    return () => {
      active = false;
    };
  }, [getAccessToken, isTrial, project.id, shareFormat, shareKey]);
  useCanvasWheelNavigation(reactFlow, canvas, 0.2, 5);
  const codeEditorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const codeDecorationRef = useRef<Array<string>>([]);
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
    void getLiveShareSettings(getAccessToken, project.id)
      .then((settings) => {
        if (!active) {
          return;
        }
        setLiveShareEnabled(settings.enabled);
        setLiveShareTools(settings.tools);
        setLiveSharePath(settings.sharePath);
      })
      .catch(() => {
        if (active) {
          setLiveShareError("Could not load sharing settings.");
        }
      })
      .finally(() => {
        if (active) {
          setLiveLoadedKey(liveKey);
        }
      });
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
  const copyCodeSource = async () => {
    const source = codeFormat === "mermaid" ? mermaidDiagram(nodes, edges) : codeDraft;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(source);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = source;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.append(textarea);
        textarea.select();
        let copied = false;
        try {
          copied = document.execCommand("copy");
        } finally {
          textarea.remove();
        }
        if (!copied) {
          throw new Error("Clipboard access is unavailable.");
        }
      }
      setCodeDraftOverride((current) => (current?.base === synchronizedCode ? { ...current, error: "" } : current));
      setCodeCopied(true);
      window.setTimeout(() => setCodeCopied(false), 1400);
    } catch {
      setCodeCopied(false);
      setCodeDraftOverride({
        base: synchronizedCode,
        value: codeDraft,
        error: "Could not copy the code. Select it and copy it manually.",
      });
    }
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
    const marker = `"id": "${codeHighlightId}"`;
    const model = codeEditorRef.current.getModel();
    if (!model) {
      return;
    }
    const start = model.getValue().indexOf(marker);
    if (start < 0) {
      return;
    }
    const editor = codeEditorRef.current;
    const objectStartIndex = model.getValue().lastIndexOf("{", start - 1);
    if (objectStartIndex < 0) {
      return;
    }
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let index = objectStartIndex; index < model.getValue().length; index++) {
      const character = model.getValue()[index];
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
    const objectStart = model.getPositionAt(objectStartIndex);
    const objectEnd = model.getPositionAt(end);
    const range = {
      startLineNumber: objectStart.lineNumber,
      startColumn: objectStart.column,
      endLineNumber: objectEnd.lineNumber,
      endColumn: objectEnd.column,
    };
    requestAnimationFrame(() => {
      editor.focus();
      editor.revealRangeInCenter(range);
      editor.setSelection(range);
      codeDecorationRef.current = editor.deltaDecorations(codeDecorationRef.current, [
        {
          range,
          options: {
            className: "code-node-highlight",
            isWholeLine: false,
            overviewRuler: { color: "#1c8da5", position: 4 },
          },
        },
      ]);
    });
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
  useEffect(() => {
    setDiagram(nodes, edges);
    const timer = window.setTimeout(() => {
      saveActiveDiagram(project.id, nodes, edges);
      const active = readActiveProject();
      if (!active) {
        return;
      }
      void syncProjectToRemote(active.project).catch((error: unknown) => {
        logger.warn("Project sync failed:", error);
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [nodes, edges, project.id, setDiagram, syncProjectToRemote]);
  useEffect(() => {
    const flushDiagram = () => {
      const latest = latestPersistenceRef.current;
      saveActiveDiagram(latest.projectId, latest.nodes, latest.edges);
    };
    window.addEventListener("pagehide", flushDiagram);
    return () => {
      window.removeEventListener("pagehide", flushDiagram);
      flushDiagram();
    };
  }, []);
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
  }, [redoDiagram, undoDiagram, copySelectedShapes, deleteSelected, deleteShapes]);
  const selected = nodes.find((n) => n.id === selectedId);
  const selectedEdge = edges.find((e) => e.id === selectedId);
  const inspectorPopupVisible = Boolean(selected || selectedEdge);
  const setLabelShapeConfigurationOpen = useCallback(
    (isOpen: boolean) => setLabelShapeConfigurationTarget(isOpen ? selectedId : ""),
    [selectedId],
  );
  const availableTabs: [InspectorTab, ...Array<InspectorTab>] = selectedEdge
    ? ["connector"]
    : selected?.data.kind === "line"
      ? ["connector", "appearance"]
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
      const data: NodeData = { ...baseData(kind), width, height };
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
      }
      const node: Node<NodeData> = {
        id,
        type: "shape",
        position: framePosition ? { x: pos.x - framePosition.x, y: pos.y - framePosition.y } : pos,
        zIndex: kind === "container" ? 0 : 2,
        style: { width, height },
        data,
      };
      if (frame) {
        node.parentId = frame.id;
        node.extent = "parent";
      }
      setNodes((ns) => {
        const next = [...ns.map((item) => ({ ...item, selected: false })), { ...node, selected: true }];
        return frame ? arrangeFrame(frame.id, next) : next;
      });
      setSelectedId(id);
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
        void imageUploadFromFile(imageFile).then((result) => {
          if (result.ok) {
            pasteImageIntoDiagram(result.image);
          }
        });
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
      if (Math.hypot(screenEnd.x - gesture.screenStart.x, screenEnd.y - gesture.screenStart.y) < 4) {
        return false;
      }
      const zoom = reactFlow.getZoom();
      if (gesture.tool === "pencil") {
        const settings = gesture.pencil ?? { color: "#176b7d", thickness: 2, style: "solid" };
        const points = [...(gesture.flowPoints ?? [gesture.flowStart])];
        const lastPoint = points.at(-1);
        if (!lastPoint || Math.hypot(end.x - lastPoint.x, end.y - lastPoint.y) > 0.01) {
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
        const padding = Math.max(5, settings.thickness / 2 + 2) / zoom;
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
            freehand: {
              points: normalizedPoints,
              color: settings.color,
              thickness: settings.thickness,
              style: settings.style,
            },
          },
        );
        return true;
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
      if (gesture.tool === "select" || gesture.tool === "hand") {
        return false;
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
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          void import("html-to-image")
            .then(({ toPng }) => {
              const options: NonNullable<Parameters<typeof toPng>[1]> = {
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
            .catch(() => {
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
        }),
      );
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
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve());
        });
      });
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
      exportBusyRef.current = false;
    }
  };
  useLatestValue(assistantImageExportRef, (options) =>
    exportImage("png", { ...options, download: false, transparent: false, dpi: 96 }),
  );
  const copyPngToClipboard = async () => {
    if (copyPngBusy || exportBusyRef.current) {
      return;
    }
    if (!navigator.clipboard || typeof ClipboardItem === "undefined") {
      window.alert("Copying images to the clipboard is not supported in this browser.");
      return;
    }
    setCopyPngBusy(true);
    try {
      const data = await exportImage("png", { download: false, transparent: true });
      if (!data) {
        throw new Error("Could not compile the diagram image.");
      }
      const blob = await (await fetch(data)).blob();
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setCopyPngDone(true);
      window.setTimeout(() => setCopyPngDone(false), 1600);
    } catch (error) {
      window.alert(isError(error) ? error.message : "Could not copy the image to the clipboard.");
    } finally {
      setCopyPngBusy(false);
    }
  };
  const updateLiveShare = async (enabled: boolean, tools: boolean) => {
    if (isTrial || liveShareBusy || liveShareLoading) {
      return;
    }
    setLiveShareEnabled(enabled);
    setLiveShareTools(tools);
    setLiveShareBusy(true);
    setLiveShareError("");
    try {
      const settings = await setLiveShareSettings(getAccessToken, project.id, enabled, tools);
      setLiveSharePath(settings.sharePath);
    } catch (error) {
      setLiveShareError(isError(error) ? error.message : "Could not update sharing settings.");
      void getLiveShareSettings(getAccessToken, project.id)
        .then((settings) => {
          setLiveShareEnabled(settings.enabled);
          setLiveShareTools(settings.tools);
          setLiveSharePath(settings.sharePath);
        })
        .catch(() => undefined);
    } finally {
      setLiveShareBusy(false);
    }
  };
  const copyLiveShare = async (value: string, kind: "link" | "iframe") => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const area = document.createElement("textarea");
      area.value = value;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.append(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setLiveShareCopied(kind);
    window.setTimeout(() => setLiveShareCopied(""), 1600);
  };

  const publishShare = async () => {
    if (isTrial || shareBusy || exportBusyRef.current) {
      return;
    }
    const sourceRevision = diagramRevision();
    setShareBusy(true);
    setShareError("");
    try {
      const data = await exportImage(shareFormat, { download: false, transparent: true });
      if (!data) {
        throw new Error("Could not compile the diagram image.");
      }
      if (diagramRevision(latestDiagram.current.nodes, latestDiagram.current.edges) !== sourceRevision) {
        throw new Error("The diagram changed while compiling. Publish again.");
      }
      const result = await publishProjectShare(getAccessToken, {
        projectId: project.id,
        format: shareFormat,
        data,
        revision: sourceRevision,
        sourceUpdatedAt: project.updatedAt,
      });
      setSharePublishedRevision(result.share.revision);
      setShareUrl(result.share.url);
    } catch (error) {
      setShareError(isError(error) ? error.message : "Could not publish the shared image.");
    } finally {
      setShareBusy(false);
    }
  };
  const stopSharing = async () => {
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
    try {
      await deleteProjectShare(getAccessToken, project.id, shareFormat);
      setShareUrl("");
      setSharePublishedRevision("");
    } catch (error) {
      setShareError(isError(error) ? error.message : "Could not delete the public image URL.");
    } finally {
      setShareDeleteBusy(false);
    }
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
    const rawFlowPoint = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const flowPoint = activeTool === "pencil" ? rawFlowPoint : snapDrawingPoint(rawFlowPoint, snap);
    const snappedScreenPoint = reactFlow.flowToScreenPosition(flowPoint);
    const screenPoint =
      activeTool === "pencil"
        ? { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
        : { x: snappedScreenPoint.x - bounds.left, y: snappedScreenPoint.y - bounds.top };
    const gesture: DrawingGesture = {
      pointerId: event.pointerId,
      tool: activeTool,
      flowStart: flowPoint,
      flowEnd: flowPoint,
      screenStart: screenPoint,
      screenEnd: screenPoint,
      constrain: event.shiftKey,
    };
    if (activeTool === "pencil") {
      gesture.flowPoints = [flowPoint];
      gesture.screenPoints = [screenPoint];
      gesture.pencil = { ...pencilSettings };
    }
    event.preventDefault();
    event.stopPropagation();
    drawingGesture.current = gesture;
    drawingPreviewRef.current?.setPreview(gesture);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onDrawingPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = drawingGesture.current;
    if (!gesture || gesture.pointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const bounds = event.currentTarget.getBoundingClientRect();
    const rawFlowPoint = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const flowPoint = gesture.tool === "pencil" ? rawFlowPoint : snapDrawingPoint(rawFlowPoint, snap);
    const snappedScreenPoint = reactFlow.flowToScreenPosition(flowPoint);
    const screenPoint =
      gesture.tool === "pencil"
        ? { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
        : { x: snappedScreenPoint.x - bounds.left, y: snappedScreenPoint.y - bounds.top };
    const nextGesture: DrawingGesture = {
      ...gesture,
      flowEnd: flowPoint,
      screenEnd: screenPoint,
      constrain: event.shiftKey,
    };
    if (gesture.tool === "pencil") {
      const lastScreenPoint = gesture.screenPoints?.at(-1);
      if (!lastScreenPoint || Math.hypot(screenPoint.x - lastScreenPoint.x, screenPoint.y - lastScreenPoint.y) >= 1.5) {
        nextGesture.flowPoints = [...(gesture.flowPoints ?? [gesture.flowStart]), flowPoint];
        nextGesture.screenPoints = [...(gesture.screenPoints ?? [gesture.screenStart]), screenPoint];
      }
    }
    drawingGesture.current = nextGesture;
    drawingPreviewRef.current?.setPreview(nextGesture);
  };
  const onDrawingPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = drawingGesture.current;
    if (!gesture || gesture.pointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const bounds = event.currentTarget.getBoundingClientRect();
    const screenEnd = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    const created = createShapeFromDrag(
      gesture,
      reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY }),
      screenEnd,
      event.shiftKey,
    );
    drawingGesture.current = null;
    drawingPreviewRef.current?.setPreview(null);
    suppressPaneClick.current = true;
    window.setTimeout(() => {
      suppressPaneClick.current = false;
    }, 0);
    if (created) {
      setActiveTool("select");
    }
  };
  const onDrawingPointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drawingGesture.current?.pointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    drawingGesture.current = null;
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
    <main className="app-shell flex [height:100dvh] [min-height:0] flex-col overflow-hidden [background:#f5f7f7]">
      <div className="workspace relative flex [min-height:0] flex-1">
        <div className="workspace-menu-dock">
          <WorkspaceMenu
            projectName={nameDraft}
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
        </div>
        <div
          className={`left-panel-dock${leftPanelOpen ? " is-open" : ""}`}
          style={{ width: leftPanelOpen ? leftWidth : 36 }}
        >
          <aside
            id="layers-code-panel"
            className={`left-panel${leftPanelOpen ? "" : " is-collapsed"}`}
            aria-hidden={!leftPanelOpen}
            inert={!leftPanelOpen}
            style={{ width: leftWidth, flexBasis: leftWidth }}
          >
            <div className="workspace-control-row">
              <div className="workspace-panel-tabs">
                <Button
                  variant="bare"
                  type="button"
                  className={`workspace-panel-tab${leftTab === "layers" ? " active" : ""}`}
                  onClick={() => setLeftTab("layers")}
                >
                  Layers
                </Button>
                <Button
                  variant="bare"
                  type="button"
                  className={`workspace-panel-tab${leftTab === "code" ? " active" : ""}`}
                  onClick={() => setLeftTab("code")}
                >
                  <FileJson size={13} /> Code
                </Button>
              </div>
            </div>
            {leftTab === "layers" && sharedImageStale && (
              <div
                className="share-stale-banner mt-4 grid [gap:7px] [border-radius:var(--ui-radius)] [padding:10px_11px] [font-size:10px] [line-height:1.45] [color:#714b22] [background:#fff8e9] [border:1px_solid_#ecd39e]"
                role="status"
              >
                <strong>Shared image is stale.</strong>
                <span>Your public image no longer matches this canvas.</span>
                <Button
                  variant="bare"
                  type="button"
                  onClick={() => {
                    setExportOpen(true);
                    setExportTab("link");
                  }}
                >
                  Publish updated image
                </Button>
              </div>
            )}
            {leftTab === "code" && (
              <div className="code-panel flex [height:auto] [min-height:0] flex-1 flex-col gap-2.5">
                <div className="code-panel-head flex flex-wrap items-end gap-2">
                  <div>
                    <span className="eyebrow">Current file</span>
                    <strong>{codeFormat === "mermaid" ? "Mermaid Markdown" : "Diagram JSON"}</strong>
                  </div>
                  <div
                    className="code-format-tabs inline-flex [width:100%] [flex:1_1_100%] gap-4 [border-radius:0] [padding:0] [background:transparent] [border:0]"
                    role="tablist"
                    aria-label="Code format"
                  >
                    <Button
                      variant="bare"
                      type="button"
                      className={codeFormat === "json" ? "active" : ""}
                      onClick={() => {
                        cancelPendingCodeApply();
                        setCodeFormat("json");
                        setCodeDraftOverride(null);
                        setCodeCopied(false);
                      }}
                      role="tab"
                      aria-selected={codeFormat === "json"}
                    >
                      <FileJson size={13} /> JSON
                    </Button>
                    <Button
                      variant="bare"
                      type="button"
                      className={codeFormat === "mermaid" ? "active" : ""}
                      onClick={() => {
                        cancelPendingCodeApply();
                        setCodeFormat("mermaid");
                        setCodeDraftOverride(null);
                        setCodeCopied(false);
                      }}
                      role="tab"
                      aria-selected={codeFormat === "mermaid"}
                    >
                      <Code2 size={13} /> Mermaid
                    </Button>
                  </div>
                  <div className="code-panel-actions flex [width:100%] [flex:1_1_100%] flex-wrap items-center gap-1.5">
                    <Button
                      variant="bare"
                      type="button"
                      className="quiet code-action-button p-0.5 [color:#9aa8ac]"
                      onClick={refreshCodeSource}
                      title={`Refresh ${codeFormat === "mermaid" ? "Mermaid" : "JSON"}`}
                    >
                      <RefreshCw size={13} /> Refresh
                    </Button>
                    <Button
                      variant="bare"
                      type="button"
                      className="quiet code-action-button p-0.5 [color:#9aa8ac]"
                      onClick={() => void copyCodeSource()}
                      title="Copy current code"
                    >
                      <Copy size={13} /> {codeCopied ? "Copied" : "Copy"}
                    </Button>
                    {codeFormat === "mermaid" && (
                      <Button
                        variant="bare"
                        type="button"
                        className="quiet code-action-button p-0.5 [color:#9aa8ac]"
                        onClick={downloadMermaidMarkdown}
                        title="Download Markdown"
                      >
                        <Download size={13} /> .md
                      </Button>
                    )}
                    <Button
                      variant="bare"
                      type="button"
                      className="quiet code-action-button p-0.5 [color:#9aa8ac]"
                      onClick={() => setCodeFullscreen(true)}
                      title="Open code in full screen"
                    >
                      <Maximize2 size={14} /> <span>Full screen</span>
                    </Button>
                  </div>
                </div>
                {!codeFullscreen && (
                  <Suspense
                    fallback={
                      <div className="diagram-monaco-editor [min-height:0] [width:100%] flex-1 overflow-hidden" />
                    }
                  >
                    <MonacoEditor
                      className="diagram-monaco-editor [min-height:0] [width:100%] flex-1 overflow-hidden"
                      height="100%"
                      language={codeFormat === "mermaid" ? "markdown" : "json"}
                      theme={renderedTheme === "dark" ? "vs-dark" : "light"}
                      value={codeFormat === "mermaid" ? mermaidDiagram(nodes, edges) : codeDraft}
                      onMount={(editor) => {
                        codeEditorRef.current = editor;
                        setCodeEditorReady((value) => value + 1);
                      }}
                      onChange={(value) => {
                        if (codeFormat === "json") {
                          updateCodeDraft(value ?? "");
                        }
                      }}
                      options={{
                        automaticLayout: true,
                        readOnly: codeFormat === "mermaid",
                        minimap: { enabled: false },
                        fontSize: 13,
                        lineNumbers: "on",
                        glyphMargin: false,
                        folding: true,
                        wordWrap: "off",
                        scrollBeyondLastLine: false,
                        padding: { top: 10, bottom: 10 },
                      }}
                    />
                  </Suspense>
                )}
                {codeError && <p className="code-error">{codeError}</p>}
              </div>
            )}
            {leftPanelOpen && leftTab === "layers" && (
              <div className="layers-float-host">
                <Layers
                  nodes={nodes}
                  edges={edges}
                  selectedIds={selectedLayerIds}
                  select={selectLayer}
                  moveToFrame={moveNodeToFrame}
                />
              </div>
            )}
            <div className="left-footer hidden">
              <div className="hint hidden">
                <Hand size={14} /> Space + drag to pan
              </div>
              <div className="hint hidden">
                <MousePointer2 size={14} /> Shift + click to multi-select
              </div>
            </div>
            <div
              className="panel-resizer right-edge absolute [top:0] [bottom:0] [z-index:30] [width:6px] [cursor:col-resize] [touch-action:none] hover:[opacity:0.45] hover:[background:#7ab5c0]"
              onPointerDown={(event) => startPanelResize("left", event)}
            />
          </aside>
          <Button
            variant="bare"
            type="button"
            className={`left-panel-side-toggle${leftPanelOpen ? " is-open" : ""}`}
            style={{ left: leftPanelOpen ? leftWidth - 1 : 0 }}
            title={leftPanelOpen ? "Hide Layers and Code" : "Show Layers and Code"}
            aria-label={leftPanelOpen ? "Hide Layers and Code" : "Show Layers and Code"}
            aria-expanded={leftPanelOpen}
            aria-controls="layers-code-panel"
            onClick={() => setLeftPanelOpen((open) => !open)}
          >
            <svg
              className="left-panel-toggle-silhouette"
              viewBox="0 0 30 56"
              preserveAspectRatio="none"
              aria-hidden="true"
              focusable="false"
            >
              <path
                className="left-panel-toggle-fill"
                d="M0 0 C0 1.1 0.9 2 2 2 H17 C24.2 2 30 7.8 30 15 V41 C30 48.2 24.2 54 17 54 H2 C0.9 54 0 54.9 0 56 Z"
              />
              <path
                className="left-panel-toggle-outline"
                d="M0 0 C0 1.1 0.9 2 2 2 H17 C24.2 2 30 7.8 30 15 V41 C30 48.2 24.2 54 17 54 H2 C0.9 54 0 54.9 0 56"
              />
            </svg>
            <span className="left-panel-side-toggle-icon">
              <span className="desktop-panel-toggle-icon">
                {leftPanelOpen ? <ChevronLeft size={17} /> : <ChevronRight size={17} />}
              </span>
            </span>
          </Button>
        </div>
        <section className="canvas-shell relative flex [min-width:0] flex-1 flex-col [background:#f7fafb]">
          {activeTool === "select" && !assistantShapePicking && <InvertedCanvasCursor />}
          <div
            className={`canvas-stage relative flex-1 [min-height:0]${activeTool === "hand" ? " tool-hand" : activeTool === "select" ? "" : " tool-draw"}${assistantShapePicking ? " assistant-shape-picking" : ""}`}
            style={canvasBackgroundColor ? { backgroundColor: canvasBackgroundColor } : undefined}
            ref={canvas}
            onPointerDownCapture={onDrawingPointerDown}
            onPointerMoveCapture={onDrawingPointerMove}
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
              pencilSettings={pencilSettings}
              onPencilSettingsChange={setPencilSettings}
            />
            <div className="canvas-navigation-controls" role="toolbar" aria-label="Canvas navigation">
              <div className="canvas-navigation-group">
                <span className="canvas-zoom-value" aria-label={`Zoom ${Math.round(viewport.zoom * 100)} percent`}>
                  {Math.round(viewport.zoom * 100)}%
                </span>
                <Button
                  variant="bare"
                  type="button"
                  className={`canvas-navigation-button${miniMapOpen ? " active" : ""}`}
                  aria-label={miniMapOpen ? "Hide canvas preview" : "Show canvas preview"}
                  aria-pressed={miniMapOpen}
                  title={miniMapOpen ? "Hide canvas preview" : "Show canvas preview"}
                  onClick={() => setMiniMapOpen((open) => !open)}
                >
                  <MapIcon size={19} strokeWidth={1.8} />
                </Button>
              </div>
              <div className="canvas-navigation-group canvas-history-buttons">
                <Button
                  variant="bare"
                  type="button"
                  className="canvas-navigation-button"
                  aria-label="Undo"
                  title="Undo"
                  onClick={undoDiagram}
                >
                  <Undo2 size={19} strokeWidth={1.8} />
                </Button>
                <Button
                  variant="bare"
                  type="button"
                  className="canvas-navigation-button"
                  aria-label="Redo"
                  title="Redo"
                  onClick={redoDiagram}
                >
                  <Redo2 size={19} strokeWidth={1.8} />
                </Button>
              </div>
            </div>
            {miniMapOpen && (
              <div className="canvas-mini-map" aria-label="Canvas preview">
                <MiniMap
                  className="canvas-mini-map-content"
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
                className="selection-toolbar absolute [top:72px] [left:50%] [z-index:20] flex [transform:translateX(-50%)] items-center gap-1 [border-radius:var(--ui-radius)] [padding:6px_8px] whitespace-nowrap [color:#36545d] [box-shadow:0_8px_24px_rgb(37_73_82_/_14%)] select-none [-webkit-user-select:none] [background:rgb(255_255_255_/_96%)] [border:1px_solid_#d7e4e6]"
                role="toolbar"
                aria-label="Align selected shapes"
              >
                <span className="selection-count">{selectedLayoutNodes.length} selected</span>
                <Button variant="bare" type="button" onClick={() => alignSelected("left")} title="Align left">
                  <AlignLeft size={14} />
                </Button>
                <Button
                  variant="bare"
                  type="button"
                  onClick={() => alignSelected("centerX")}
                  title="Horizontal centers"
                >
                  <AlignCenter size={14} />
                </Button>
                <Button variant="bare" type="button" onClick={() => alignSelected("right")} title="Align right">
                  <AlignRight size={14} />
                </Button>
                <span className="selection-divider [margin:0_3px] [height:18px] [width:1px] [background:#dbe7e9]" />
                <Button variant="bare" type="button" onClick={() => alignSelected("top")} title="Align top">
                  <AlignVerticalJustifyStart size={14} />
                </Button>
                <Button variant="bare" type="button" onClick={() => alignSelected("centerY")} title="Vertical centers">
                  <AlignVerticalJustifyCenter size={14} />
                </Button>
                <Button variant="bare" type="button" onClick={() => alignSelected("bottom")} title="Align bottom">
                  <AlignVerticalJustifyEnd size={14} />
                </Button>
              </div>
            )}
            <ReactFlow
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
                <Background variant={BackgroundVariant.Dots} gap={20} size={2} color="#b8cbd0" />
              )}
              {canvasGridStyle === "squares" && (
                <Background variant={BackgroundVariant.Lines} gap={20} color="#b8cbd0" />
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
            {contextMenu && (
              <div
                className="shape-context-menu fixed [z-index:100] grid [min-width:190px] [border-radius:var(--ui-radius)] [padding:5px] [box-shadow:0_10px_28px_rgb(37_73_82_/_18%)] [background:#fff] [border:1px_solid_#d7e4e6]"
                style={{ left: contextMenu.x, top: contextMenu.y }}
              >
                <Button variant="bare" type="button" onClick={() => showNodeInCode(contextMenu.nodeId)}>
                  <FileJson size={14} /> Show in Code Pane
                </Button>
                {nodes.some((node) => node.id === contextMenu.nodeId && node.data.kind === "image") && (
                  <Button variant="bare" type="button" onClick={() => changeImage(contextMenu.nodeId)}>
                    <ImagePlus size={14} /> Change Image
                  </Button>
                )}
                {contextMenu.nodeIds.length === 1 && (
                  <Button
                    variant="bare"
                    type="button"
                    onClick={() => {
                      selectSingleNode(contextMenu.nodeId);
                      setContextMenu(null);
                    }}
                  >
                    <PanelRight size={14} /> Edit Properties
                  </Button>
                )}
                <Button variant="bare" type="button" onClick={() => changeLayerOrder(contextMenu.nodeIds, "front")}>
                  <ChevronUp size={14} /> Bring to Front
                </Button>
                <Button variant="bare" type="button" onClick={() => changeLayerOrder(contextMenu.nodeIds, "back")}>
                  <ChevronDown size={14} /> Bring to Back
                </Button>
                <Button variant="bare" type="button" onClick={() => changeLayerOrder(contextMenu.nodeIds, "forward")}>
                  <ChevronUp size={14} /> Move Front
                </Button>
                <Button variant="bare" type="button" onClick={() => changeLayerOrder(contextMenu.nodeIds, "backward")}>
                  <ChevronDown size={14} /> Move Back
                </Button>
                <Button variant="bare" type="button" onClick={() => exportSelectedPng(contextMenu.nodeIds)}>
                  <Download size={14} /> Export Shape(s) PNG
                </Button>
              </div>
            )}
          </div>
        </section>
        {inspectorPopupVisible && (
          <aside className="right-panel inspector-popup" style={{ width: rightWidth }}>
            <div className="inspector-pane flex [min-height:0] flex-1 flex-col [padding:18px_17px_15px]">
              <div className="panel-heading flex items-start justify-between">
                <div>
                  <span className="eyebrow">Selection</span>
                  <h2>
                    {selectedEdge
                      ? "Connector"
                      : selected
                        ? `${selected.data.kind.charAt(0).toUpperCase()}${selected.data.kind.slice(1)}`
                        : "Properties"}
                  </h2>
                </div>
              </div>
              {!labelShapeConfigurationOpen && (
                <div className="inspector-tabs [margin:23px_0_16px] flex [gap:15px]">
                  {availableTabs.map((t) => (
                    <Button
                      variant="bare"
                      type="button"
                      className={activeTab === t ? "active" : ""}
                      key={t}
                      onClick={() => setTab(t)}
                    >
                      {selected?.data.kind === "line" && t === "connector" ? "Text" : t}
                    </Button>
                  ))}
                </div>
              )}
              <div
                className="inspector-scroll [min-height:0] flex-1 [scrollbar-width:none] [overflow-x:hidden] [overflow-y:auto] pb-2.5"
                ref={inspectorScrollRef}
                onScroll={(event) => saveInspectorScroll(activeTab, event.currentTarget.scrollTop)}
              >
                {selected && !selectedEdge && activeTab === "text" && (
                  <TextPanel data={selected.data} update={updateSelected} />
                )}
                {selected && !selectedEdge && activeTab === "appearance" && (
                  <AppearancePanel data={selected.data} update={updateSelected} arrange={arrangeSelectedFrame} />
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
              <Button
                variant="bare"
                type="button"
                className="delete-object [margin-top:auto] flex items-center justify-center [gap:7px] [padding:9px] [font-size:11px] [color:#b05f5f] [border-top:1px_solid_#e9eeee] hover:[background:#fff4f4]"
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
            </div>
            <div
              className="panel-resizer left-edge absolute [top:0] [bottom:0] [z-index:30] [width:6px] [cursor:col-resize] [touch-action:none] hover:[opacity:0.45] hover:[background:#7ab5c0]"
              onPointerDown={(event) => startPanelResize("right", event)}
            />
          </aside>
        )}
        <div className="editor-quick-actions" role="group" aria-label="Canvas actions">
          <Button
            variant="secondary"
            iconOnly
            type="button"
            className="editor-quick-action"
            title={copyPngBusy ? "Copying image…" : "Copy image"}
            aria-label="Copy image"
            aria-busy={copyPngBusy}
            disabled={copyPngBusy || exportBusy}
            onClick={() => void copyPngToClipboard()}
          >
            <Copy size={16} />
          </Button>
          <Button
            variant="secondary"
            iconOnly
            type="button"
            className="editor-quick-action"
            title="Present"
            aria-label="Present diagram"
            onClick={() => window.open(`/present/${project.id}`, "_blank", "noopener,noreferrer")}
          >
            <PresentationIcon size={16} />
          </Button>
          <Button
            variant="secondary"
            iconOnly
            type="button"
            className="editor-quick-action"
            title="Export"
            aria-label="Export diagram"
            disabled={exportBusy}
            onClick={() => openExportShare("export")}
          >
            <Download size={16} />
          </Button>
          <Button
            variant="secondary"
            iconOnly
            type="button"
            className="editor-quick-action"
            title="Share"
            aria-label="Share diagram"
            disabled={exportBusy}
            onClick={() => openExportShare("share")}
          >
            <Share2 size={16} />
          </Button>
          {isTrial && (
            <Button variant="secondary" type="button" className="editor-sign-in-action" onClick={onSignIn}>
              <LogIn size={15} aria-hidden="true" /> Sign in
            </Button>
          )}
        </div>
      </div>
      {assistantPopupOpen && (
        <aside
          ref={assistantPopupControls.popupRef}
          className={`assistant-popup${assistantPopupControls.isMinimized ? " assistant-popup-minimized" : ""}`}
          id="assistant-popup"
          aria-label="Diagram assistant"
          style={assistantPopupControls.style}
          onPointerMove={assistantPopupControls.onPointerMove}
          onPointerUp={assistantPopupControls.onPointerEnd}
          onPointerCancel={assistantPopupControls.onPointerEnd}
        >
          {assistantPopupControls.isMinimized ? (
            <div
              className="assistant-popup-head assistant-popup-minimized-head"
              onPointerDown={assistantPopupControls.onDragStart}
            >
              <div className="assistant-popup-title">
                <NounProjectAiIcon size={18} />
                <strong>Assistant</strong>
              </div>
              <div className="assistant-popup-actions">
                <Button
                  variant="bare"
                  type="button"
                  className="assistant-gear"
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
                  variant="bare"
                  type="button"
                  className="assistant-gear"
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
              <div className="assistant-popup-head" onPointerDown={assistantPopupControls.onDragStart}>
                <div className="assistant-popup-title">
                  <NounProjectAiIcon size={18} />
                  <strong>Assistant</strong>
                </div>
                <div className="assistant-popup-actions">
                  <Button
                    variant="bare"
                    type="button"
                    className="assistant-gear"
                    title="Minimize Assistant"
                    aria-label="Minimize Assistant"
                    onClick={assistantPopupControls.minimize}
                  >
                    <Minimize2 size={16} />
                  </Button>
                  <Button
                    variant="bare"
                    type="button"
                    className="assistant-gear"
                    title="Assistant settings"
                    aria-label="Open assistant settings in your profile"
                    onClick={() => navigate("/profile#assistant-settings")}
                  >
                    <Settings2 size={16} />
                  </Button>
                  <Button
                    variant="bare"
                    type="button"
                    className="assistant-gear"
                    title="Close Assistant"
                    aria-label="Close Assistant"
                    onClick={closeAssistantPopup}
                  >
                    <X size={16} />
                  </Button>
                </div>
              </div>
              <section className="assistant-panel" aria-label="Diagram assistant">
                <Suspense fallback={null}>
                  <AssistantPanel
                    skillName={assistant.activeSkill.name}
                    skillId={assistant.activeSkill.id}
                    skillChoices={[
                      ...SKILL_DOWNLOADS.map((skill) => ({
                        id: `system:${skill.version}`,
                        name:
                          skill.version === "0.0.2v" ? "Diagram generation (Latest)" : "Diagram generation (Stable)",
                        source: "system" as const,
                        href: skill.href,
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
                      setAssistantShapeMentions([]);
                      void assistant.sendChatMessage(text, attachments);
                    }}
                    onStop={() =>
                      assistant.stopAssistantRequest("Stopped. Your prompt remains in the durable conversation.")
                    }
                  />
                </Suspense>
                {ASSISTANT_OPERATIONS_ENABLED && (
                  <p className="assistant-footer-note">
                    Enter to send · Shift+Enter for a new line · Images up to 8 MB, text files up to 1 MB
                  </p>
                )}
              </section>
              <Button
                variant="bare"
                type="button"
                className="assistant-popup-resize"
                title="Resize Assistant. Use arrow keys to adjust."
                aria-label="Resize Assistant"
                aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
                onPointerDown={assistantPopupControls.onResizeStart}
                onKeyDown={assistantPopupControls.onResizeKeyDown}
              >
                <span aria-hidden="true" />
              </Button>
            </>
          )}
        </aside>
      )}
      <Button
        variant="secondary"
        iconOnly
        type="button"
        className="assistant-launch-button"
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
      {exportOpen && (
        <>
          <div className="export-backdrop fixed [inset:0] [z-index:100] grid [place-items:center] [background:rgba(20,_48,_57,_0.28)]">
            <section
              className="export-dialog [max-height:calc(100vh_-_28px)] [width:min(420px,_calc(100vw_-_28px))] [overflow-y:auto] [border-radius:var(--ui-radius)] p-5 [box-shadow:0_18px_50px_rgba(19,_57,_67,_0.2)] [background:#fff] [border:1px_solid_#cbdcde] max-[520px]:p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="export-title"
            >
              <div className="export-dialog-head flex items-start justify-between pb-4 [border-bottom:1px_solid_#e5ecec]">
                <div>
                  <span className="eyebrow">Canvas export</span>
                  <h2 id="export-title">Export &amp; Share</h2>
                </div>
                <Button
                  variant="bare"
                  type="button"
                  className="quiet p-0.5 [color:#9aa8ac]"
                  onClick={() => setExportOpen(false)}
                >
                  <X size={17} />
                </Button>
              </div>
              <div className="export-tabs flex gap-4.5 [border-bottom:1px_solid_#e5ecec]" role="tablist">
                <Button
                  variant="bare"
                  type="button"
                  className={exportTab === "export" ? "active" : ""}
                  onClick={() => setExportTab("export")}
                >
                  Export
                </Button>
                <Button
                  variant="bare"
                  type="button"
                  className={exportTab === "link" ? "active" : ""}
                  onClick={() => setExportTab("link")}
                >
                  Link
                </Button>
                <Button
                  variant="bare"
                  type="button"
                  className={exportTab === "share" ? "active" : ""}
                  onClick={() => setExportTab("share")}
                >
                  Share
                </Button>
              </div>
              {exportTab === "export" ? (
                <>
                  {exportFormat !== "json" && (
                    <div className="export-preview-section">
                      <div className="export-preview relative grid [height:150px] [place-items:center] overflow-hidden [background:#f4f8f9] [border:1px_solid_#d5e2e4]">
                        {exportPreviewLoading || (!exportPreview && !exportPreviewFailed) ? (
                          <div
                            className="export-preview-loading flex items-center gap-2 [font-size:10px] [letter-spacing:0.02em] [color:#71878e]"
                            role="status"
                            aria-live="polite"
                          >
                            <span className="export-preview-spinner" aria-hidden="true" />
                            <span>Rendering preview…</span>
                          </div>
                        ) : exportPreviewFailed ? (
                          <div className="export-preview-loading export-preview-failed flex items-center gap-2 [font-size:10px] [letter-spacing:0.02em] [color:#9a641f] [color:#71878e]">
                            Preview unavailable
                          </div>
                        ) : (
                          <>
                            <img src={exportPreview} alt="Diagram export preview" />
                            <Button
                              variant="bare"
                              className="export-preview-expand"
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
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                  <div className="export-options grid [gap:15px] [padding:18px_0_10px]">
                    <Field label="Format">
                      <Select
                        value={exportFormat}
                        onChange={(e) => setExportFormat(z.enum(["png", "svg", "jpg", "json"]).parse(e.target.value))}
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
                      <div className="export-check-row flex flex-wrap items-center justify-between gap-2.5">
                        {exportFormat !== "jpg" && (
                          <label className="export-check flex items-center gap-2 [font-size:11px] [color:#5f747b]">
                            <Checkbox checked={exportTransparent} onChange={setExportTransparent} /> Transparent
                            background
                          </label>
                        )}
                        <label
                          className="export-margin inline-flex items-center [gap:5px] [font-size:11px] [color:#5f747b]"
                          title="Space around the diagram in the exported image"
                        >
                          <span>Margin</span>
                          <Text
                            type="number"
                            min={0}
                            max={400}
                            step={4}
                            value={exportMargin}
                            aria-label="Export margin in pixels"
                            onChange={(e) => setExportMargin(clampExportMargin(Number(e.target.value)))}
                          />
                          <span>px</span>
                        </label>
                      </div>
                    )}
                  </div>
                  <div className="export-actions flex justify-end gap-2 [padding-top:15px] [border-top:1px_solid_#e5ecec]">
                    <Button variant="bare" type="button" onClick={() => setExportOpen(false)}>
                      Cancel
                    </Button>
                    <Button
                      variant="bare"
                      type="button"
                      className="primary"
                      disabled={exportBusy}
                      onClick={() => void exportImage()}
                    >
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
                          setShareFormat(z.enum(["png", "svg"]).parse(event.target.value));
                          setShareUrl("");
                          setShareError("");
                        }}
                      >
                        <option value="png">PNG</option>
                        <option value="svg">SVG</option>
                      </Select>
                    </Field>
                    <p className="helper [margin:-5px_0_0] [font-size:10px] [line-height:1.55] [color:#91a0a4]">
                      Create a public, read-only image URL for this project.
                    </p>
                    {sharedImageStale && (
                      <div
                        className="share-stale-banner share-dialog-stale [margin:14px_0_0] mt-4 grid [gap:7px] [border-radius:var(--ui-radius)] [padding:10px_11px] [font-size:10px] [line-height:1.45] [color:#714b22] [background:#fff8e9] [border:1px_solid_#ecd39e]"
                        role="status"
                      >
                        <strong>Shared image is stale.</strong>
                        <span>Your public image no longer matches this canvas.</span>
                        <Button
                          variant="bare"
                          type="button"
                          disabled={shareBusy || shareDeleteBusy || exportBusy}
                          onClick={() => void publishShare()}
                        >
                          {shareBusy ? "Publishing…" : "Update public URL"}
                        </Button>
                      </div>
                    )}
                    {shareUrl && (
                      <div className="share-url [margin:14px_0] grid gap-2.5 [padding:11px] [background:#f3f8f8] [border:1px_solid_#d5e2e4]">
                        <code>
                          {window.location.origin}
                          {shareUrl}
                        </code>
                        <div className="share-url-actions flex flex-wrap [gap:7px] max-[520px]:grid max-[520px]:[grid-template-columns:1fr]">
                          <Button
                            variant="bare"
                            type="button"
                            onClick={() => void navigator.clipboard?.writeText(`${window.location.origin}${shareUrl}`)}
                          >
                            <Copy size={14} /> Copy public URL
                          </Button>
                          <Button
                            variant="bare"
                            type="button"
                            className="share-delete-button"
                            disabled={shareBusy || shareDeleteBusy}
                            onClick={() => void stopSharing()}
                          >
                            {shareDeleteBusy ? "Stopping…" : "Delete public URL"}
                          </Button>
                        </div>
                      </div>
                    )}
                    {shareError && <p className="code-error">{shareError}</p>}
                    <div className="export-actions flex justify-end gap-2 [padding-top:15px] [border-top:1px_solid_#e5ecec]">
                      <Button variant="bare" type="button" onClick={() => setExportOpen(false)}>
                        Cancel
                      </Button>
                      {shareLoading ? (
                        <span className="share-active-status" role="status">
                          Checking public URL…
                        </span>
                      ) : shareUrl ? (
                        sharedImageStale ? (
                          <Button
                            variant="bare"
                            type="button"
                            className="primary"
                            disabled={shareBusy || shareDeleteBusy || exportBusy}
                            onClick={() => void publishShare()}
                          >
                            {shareBusy ? "Publishing…" : "Update public URL"}
                          </Button>
                        ) : (
                          <span className="share-active-status" role="status">
                            Public URL active
                          </span>
                        )
                      ) : (
                        <Button
                          variant="bare"
                          type="button"
                          className="primary"
                          disabled={shareBusy || shareDeleteBusy || exportBusy}
                          onClick={() => void publishShare()}
                        >
                          {shareBusy ? "Publishing…" : "Create public URL"}
                        </Button>
                      )}
                    </div>
                  </div>
                )
              ) : isTrial ? (
                <TrialFeaturePrompt feature="Share" onSignIn={onSignIn} />
              ) : (
                <div className="live-share-panel pt-4.5">
                  <p className="helper [margin:-5px_0_0] [font-size:10px] [line-height:1.55] [color:#91a0a4]">
                    Embed this diagram in presentation mode anywhere with an iframe. The link always shows the latest
                    saved version and needs no account.
                  </p>
                  <Button
                    variant="bare"
                    type="button"
                    role="switch"
                    aria-checked={liveShareEnabled}
                    aria-busy={liveShareBusy}
                    disabled={liveShareLoading || liveShareBusy}
                    className={`live-toggle mb-2 flex [width:100%] cursor-pointer items-start [gap:11px] [border-radius:var(--ui-radius)] [padding:10px_11px] text-left [color:#36545d] [background:#f8fbfb] [border:1px_solid_#d9e5e7] hover:[border-color:#b9dce1] hover:[background:#f3fafb] disabled:[cursor:progress] disabled:[opacity:0.65]${liveShareEnabled ? " is-on" : ""}`}
                    onClick={() => void updateLiveShare(!liveShareEnabled, liveShareTools)}
                  >
                    <span
                      className="live-toggle-track relative [margin-top:1px] [height:19px] [width:34px] [flex:0_0_auto] [border-radius:999px] [background:#cbdadd] [transition:background_0.15s]"
                      aria-hidden="true"
                    >
                      <span className="live-toggle-thumb absolute [top:2px] [left:2px] [height:15px] [width:15px] [border-radius:50%] [box-shadow:0_1px_3px_rgb(24_58_67_/_25%)] [background:#fff] [transition:transform_0.15s]" />
                    </span>
                    <span className="live-toggle-copy grid [min-width:0] gap-0.5">
                      <strong>Public sharing</strong>
                      <small>Anyone with the link can open this diagram.</small>
                    </span>
                  </Button>
                  <Button
                    variant="bare"
                    type="button"
                    role="switch"
                    aria-checked={liveShareTools}
                    aria-busy={liveShareBusy}
                    disabled={liveShareLoading || liveShareBusy}
                    className={`live-toggle mb-2 flex [width:100%] cursor-pointer items-start [gap:11px] [border-radius:var(--ui-radius)] [padding:10px_11px] text-left [color:#36545d] [background:#f8fbfb] [border:1px_solid_#d9e5e7] hover:[border-color:#b9dce1] hover:[background:#f3fafb] disabled:[cursor:progress] disabled:[opacity:0.65]${liveShareTools ? " is-on" : ""}`}
                    onClick={() => void updateLiveShare(liveShareEnabled, !liveShareTools)}
                  >
                    <span
                      className="live-toggle-track relative [margin-top:1px] [height:19px] [width:34px] [flex:0_0_auto] [border-radius:999px] [background:#cbdadd] [transition:background_0.15s]"
                      aria-hidden="true"
                    >
                      <span className="live-toggle-thumb absolute [top:2px] [left:2px] [height:15px] [width:15px] [border-radius:50%] [box-shadow:0_1px_3px_rgb(24_58_67_/_25%)] [background:#fff] [transition:transform_0.15s]" />
                    </span>
                    <span className="live-toggle-copy grid [min-width:0] gap-0.5">
                      <strong>Presentation tools</strong>
                      <small>Show the toolbar, laser pointer, and annotation tools.</small>
                    </span>
                  </Button>
                  {liveShareError && <p className="code-error">{liveShareError}</p>}
                  {liveShareEnabled && liveShareUrl ? (
                    <>
                      <div className="live-share-url mt-3.5 grid [gap:9px] [border-radius:var(--ui-radius)] [padding:11px] [background:#f3f8f8] [border:1px_solid_#d5e2e4]">
                        <span className="live-share-label [font-size:9px] font-bold [letter-spacing:0.08em] [color:#71878e] uppercase">
                          Public link
                        </span>
                        <code>{liveShareUrl}</code>
                        <div className="live-share-url-actions flex flex-wrap [gap:7px]">
                          <Button variant="bare" type="button" onClick={() => void copyLiveShare(liveShareUrl, "link")}>
                            <Copy size={13} /> {liveShareCopied === "link" ? "Copied" : "Copy link"}
                          </Button>
                          <Button
                            variant="bare"
                            type="button"
                            onClick={() => window.open(liveShareUrl, "_blank", "noopener,noreferrer")}
                          >
                            <PresentationIcon size={13} /> Open preview
                          </Button>
                        </div>
                      </div>
                      <div className="live-share-code mt-3 [border-radius:var(--ui-radius)] [background:#f3f8f8] [border:1px_solid_#d5e2e4]">
                        <div className="live-share-code-head flex items-center justify-between gap-2 [padding:7px_10px] [font-size:9px] font-bold [letter-spacing:0.08em] [color:#526d76] uppercase [border-bottom:1px_solid_#dde8ea]">
                          <span>Iframe embed</span>
                          <Button
                            variant="bare"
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
                      <p className="helper [margin:-5px_0_0] [font-size:10px] [line-height:1.55] [color:#91a0a4]">
                        Paste the snippet into any page.{" "}
                        {liveShareTools ? "Presentation tools are on." : "Presentation tools are hidden."}
                      </p>
                    </>
                  ) : (
                    <div className="live-share-off mt-3.5 flex items-center [gap:9px] [border-radius:var(--ui-radius)] p-3.5 [font-size:10px] [line-height:1.45] [color:#71878e] [background:#f6f9fa] [border:1px_dashed_#cfdee0]">
                      <Link2 size={16} />
                      <span>
                        {liveShareLoading
                          ? "Loading sharing settings…"
                          : "Turn on public sharing to generate a presentation link and iframe embed."}
                      </span>
                    </div>
                  )}
                  <div className="export-actions flex justify-end gap-2 [padding-top:15px] [border-top:1px_solid_#e5ecec]">
                    <Button variant="bare" type="button" onClick={() => setExportOpen(false)}>
                      Close
                    </Button>
                  </div>
                </div>
              )}
            </section>
          </div>
          {exportPreviewOpen && exportPreview && (
            <div className="export-preview-backdrop fixed [inset:0] [z-index:240] grid [place-items:center] p-6 [background:rgb(15_38_46_/_58%)] max-[520px]:p-2.5">
              <section
                className="export-preview-dialog flex [height:min(840px,_calc(100vh_-_48px))] [width:min(1120px,_100%)] flex-col [box-shadow:0_26px_80px_rgb(12_40_48_/_32%)] [background:#fff] [border:1px_solid_#cbdcde] max-[520px]:[height:calc(100vh_-_20px)]"
                role="dialog"
                aria-modal="true"
                aria-labelledby="export-preview-title"
              >
                <header className="export-preview-dialog-head flex flex-wrap items-center justify-between gap-2.5 [padding:12px_14px] [border-bottom:1px_solid_#e5ecec]">
                  <div>
                    <span className="eyebrow">Full preview</span>
                    <h3 id="export-preview-title">Export image</h3>
                  </div>
                  <div
                    className="export-preview-zoom inline-flex items-center [gap:5px]"
                    role="toolbar"
                    aria-label="Preview zoom"
                  >
                    <Button
                      variant="bare"
                      type="button"
                      onClick={() => setExportPreviewZoom((value) => Math.max(25, value - 25))}
                      title="Zoom out"
                      aria-label="Zoom out"
                    >
                      <Minus size={14} />
                    </Button>
                    <span>{exportPreviewZoom}%</span>
                    <Button
                      variant="bare"
                      type="button"
                      onClick={() => setExportPreviewZoom((value) => Math.min(400, value + 25))}
                      title="Zoom in"
                      aria-label="Zoom in"
                    >
                      <Plus size={14} />
                    </Button>
                    <Button variant="bare" type="button" onClick={() => setExportPreviewZoom(100)} title="Fit to width">
                      Fit
                    </Button>
                    <Button
                      variant="bare"
                      className="quiet p-0.5 [color:#9aa8ac]"
                      type="button"
                      onClick={() => setExportPreviewOpen(false)}
                      title="Close preview"
                      aria-label="Close preview"
                    >
                      <X size={16} />
                    </Button>
                  </div>
                  <p className="export-preview-quality-note">
                    This low-quality preview loads faster; downloaded exports use your selected resolution.
                  </p>
                </header>
                <div className="export-preview-viewer [min-height:0] flex-1 overflow-auto [background-color:#f4f8f9] [background-image:linear-gradient(45deg,_#e7eef0_25%,_transparent_25%),_linear-gradient(-45deg,_#e7eef0_25%,_transparent_25%),_linear-gradient(45deg,_transparent_75%,_#e7eef0_75%),_linear-gradient(-45deg,_transparent_75%,_#e7eef0_75%)] [background-size:18px_18px] [background-position:0_0,_0_9px,_9px_-9px,_-9px_0] p-4.5 max-[520px]:p-3">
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
        <div className="import-backdrop fixed [inset:0] [z-index:220] grid [place-items:center] p-6 [background:rgb(18_39_46_/_42%)]">
          <section
            className="import-dialog flex [height:min(720px,_calc(100vh_-_48px))] [width:min(820px,_100%)] flex-col p-5.5 [box-shadow:0_22px_70px_rgb(19_57_67_/_25%)] [background:#fff] [border:1px_solid_#cbdcde]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-title"
          >
            <div className="import-dialog-head flex items-start justify-between pb-3.5 [border-bottom:1px_solid_#e5ecec]">
              <div>
                <span className="eyebrow">Diagram source</span>
                <h2 id="import-title">Import JSON</h2>
              </div>
              <Button
                variant="bare"
                type="button"
                className="quiet p-0.5 [color:#9aa8ac]"
                onClick={() => setImportOpen(false)}
              >
                <X size={17} />
              </Button>
            </div>
            <p className="helper [margin:-5px_0_0] [font-size:10px] [line-height:1.55] [color:#91a0a4]">
              Paste an Archboard diagram object or choose a `.json` file. It must contain `nodes` and `edges` arrays.
            </p>
            <label
              className={`import-drop-zone mb-2.5 grid [justify-items:center] [gap:5px] [border-radius:var(--ui-radius)] p-4.5 text-center [color:#6c858b] [background:#f7fbfb] [border:1px_dashed_#a9cbd0] [transition:border-color_0.15s,_background_0.15s,_color_0.15s] cursor-pointer${importDragActive ? " is-dragging" : ""}`}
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
                className="import-file-input hidden"
                type="file"
                accept=".json,application/json"
                onChange={(event) => event.target.files?.[0] && readImportFile(event.target.files[0])}
              />
            </label>
            <Textarea
              className="diagram-code-editor import-editor [min-height:0] focus:[border-color:#6aaab4] focus:[box-shadow:0_0_0_2px_rgb(74_151_165_/_12%)]"
              value={importDraft}
              onChange={(event) => setImportDraft(event.target.value)}
              spellCheck={false}
              aria-label="Import diagram JSON"
            />
            {importError && <p className="code-error">{importError}</p>}
            <div className="import-actions flex items-center justify-end gap-2 pt-3.5">
              <Button variant="bare" type="button" onClick={() => setImportOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="bare"
                type="button"
                className="primary"
                onClick={() => applyDiagramJson(importDraft, true)}
              >
                <Upload size={15} /> Upload JSON
              </Button>
            </div>
          </section>
        </div>
      )}
      {codeFullscreen && (
        <div className="code-fullscreen-backdrop fixed [inset:0] [z-index:300] grid [place-items:center] p-6 [background:rgb(18_39_46_/_48%)]">
          <section
            className="code-fullscreen flex [height:min(860px,_94vh)] [min-height:0] [width:min(1180px,_100%)] flex-col overflow-hidden [border-radius:var(--ui-radius)] [box-shadow:0_24px_80px_rgb(15_48_58_/_28%)] [background:#fff] [border:1px_solid_#d7e3e5]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="fullscreen-code-title"
          >
            <header className="code-fullscreen-head grid [grid-template-columns:minmax(150px,_1fr)_minmax(260px,_420px)_auto] items-center gap-4 [padding:18px_22px_14px] [border-bottom:1px_solid_#dce7e8] max-[760px]:flex max-[760px]:flex-wrap max-[760px]:items-start max-[760px]:gap-3 max-[760px]:p-3.5">
              <div>
                <span className="eyebrow">Editable source</span>
                <h2 id="fullscreen-code-title">{codeFormat === "mermaid" ? "Mermaid Markdown" : "Diagram JSON"}</h2>
              </div>
              <div
                className="code-format-tabs inline-flex [width:100%] [flex:1_1_100%] gap-4 [border-radius:0] [padding:0] [background:transparent] [border:0]"
                role="tablist"
                aria-label="Full screen code format"
              >
                <Button
                  variant="bare"
                  type="button"
                  className={codeFormat === "json" ? "active" : ""}
                  onClick={() => {
                    cancelPendingCodeApply();
                    setCodeFormat("json");
                    setCodeDraftOverride(null);
                  }}
                  role="tab"
                  aria-selected={codeFormat === "json"}
                >
                  <FileJson size={13} /> JSON
                </Button>
                <Button
                  variant="bare"
                  type="button"
                  className={codeFormat === "mermaid" ? "active" : ""}
                  onClick={() => {
                    cancelPendingCodeApply();
                    setCodeFormat("mermaid");
                    setCodeDraftOverride(null);
                  }}
                  role="tab"
                  aria-selected={codeFormat === "mermaid"}
                >
                  <Code2 size={13} /> Mermaid
                </Button>
              </div>
              <div className="code-panel-actions flex [width:100%] [flex:1_1_100%] flex-wrap items-center gap-1.5">
                <Button
                  variant="bare"
                  type="button"
                  className="quiet code-action-button p-0.5 [color:#9aa8ac]"
                  onClick={refreshCodeSource}
                  title={`Refresh ${codeFormat === "mermaid" ? "Mermaid" : "JSON"}`}
                >
                  <RefreshCw size={13} /> Refresh
                </Button>
                <Button
                  variant="bare"
                  type="button"
                  className="quiet code-action-button p-0.5 [color:#9aa8ac]"
                  onClick={() => void copyCodeSource()}
                  title="Copy current code"
                >
                  <Copy size={13} /> {codeCopied ? "Copied" : "Copy"}
                </Button>
                {codeFormat === "mermaid" && (
                  <Button
                    variant="bare"
                    type="button"
                    className="quiet code-action-button p-0.5 [color:#9aa8ac]"
                    onClick={downloadMermaidMarkdown}
                    title="Download Markdown"
                  >
                    <Download size={13} /> .md
                  </Button>
                )}
                <Button
                  variant="bare"
                  type="button"
                  className="quiet code-action-button p-0.5 [color:#9aa8ac]"
                  onClick={() => setCodeFullscreen(false)}
                  title="Close full screen"
                >
                  <X size={16} /> Close
                </Button>
              </div>
            </header>
            <div className="code-fullscreen-editor [min-height:0] flex-1 overflow-hidden [background:#f8fbfb]">
              <Suspense
                fallback={
                  <div className="code-fullscreen-editor [min-height:0] flex-1 overflow-hidden [background:#f8fbfb]" />
                }
              >
                <MonacoEditor
                  height="100%"
                  language={codeFormat === "mermaid" ? "markdown" : "json"}
                  theme={renderedTheme === "dark" ? "vs-dark" : "light"}
                  value={codeFormat === "mermaid" ? mermaidDiagram(nodes, edges) : codeDraft}
                  onMount={(editor) => {
                    codeEditorRef.current = editor;
                    setCodeEditorReady((value) => value + 1);
                  }}
                  onChange={(value) => {
                    if (codeFormat === "json") {
                      updateCodeDraft(value ?? "");
                    }
                  }}
                  options={{
                    automaticLayout: true,
                    readOnly: codeFormat === "mermaid",
                    minimap: { enabled: false },
                    fontSize: 14,
                    lineNumbers: "on",
                    glyphMargin: false,
                    folding: true,
                    wordWrap: "off",
                    scrollBeyondLastLine: false,
                    padding: { top: 14, bottom: 14 },
                  }}
                />
              </Suspense>
            </div>
            {codeError && <p className="code-error">{codeError}</p>}
          </section>
        </div>
      )}
      {exportBusy && (
        <div
          className="export-busy fixed [inset:0] [z-index:1000] grid [cursor:progress] [place-items:center] [backdrop-filter:blur(2px)] [background:rgb(18_39_46_/_48%)]"
          role="status"
          aria-live="polite"
        >
          <div className="export-busy-card grid [min-width:230px] [justify-items:center] [gap:9px] [border-radius:var(--ui-radius)] [padding:26px_32px] text-center [color:#1d3f4c] [box-shadow:0_24px_70px_rgb(15_48_58_/_28%)] [background:#fff] [border:1px_solid_#d7e3e5]">
            <span className="export-spinner mb-0.5" />
            <strong>Exporting image</strong>
            <span>Rendering your diagram...</span>
          </div>
        </div>
      )}
    </main>
  );
}
