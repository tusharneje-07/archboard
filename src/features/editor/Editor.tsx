import type { OnMount } from "@monaco-editor/react";
import {
  addEdge,
  Background,
  type Connection,
  Controls,
  type Edge,
  MiniMap,
  type Node,
  ReactFlow,
  reconnectEdge,
  SelectionMode,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Viewport,
  ViewportPortal,
} from "@xyflow/react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileJson,
  Hand,
  Home,
  Link2,
  Maximize2,
  MessageCircle,
  Minus,
  MousePointer2,
  PanelRight,
  Pencil,
  Plus,
  Presentation as PresentationIcon,
  Redo2,
  Settings2,
  Square,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import md5 from "md5";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AssistantPanel } from "../assistant/AssistantPanel";
import { useAssistantChat } from "../assistant/useAssistantChat";
import { applyDiagramPatch, type Diagram, type DiagramReference, readDiagram } from "../diagram/diagram";
import { edgeTypes, nodeTypes, shapeOptions } from "../diagram/diagramNodes";
import {
  absoluteNodePosition,
  baseData,
  connectionPointCount,
  findContainingFrame,
  normalizeDiagramEdges,
  normalizeDiagramNodes,
  normalizeDiamondNode,
  positionNodeInFrame,
  remapConnectionHandles,
  useCanvasWheelNavigation,
  useInitialFocus,
} from "../diagram/editorModel";
import type { EdgeData, NodeData, Project, ShapeKind } from "../diagram/types";
import {
  deleteProjectShare,
  getLiveShareSettings,
  getProjectShares,
  publishProjectShare,
  type ShareFormat,
  setLiveShareSettings,
} from "../projects/project-api";
import {
  type AssistantRenderOptions,
  clampExportMargin,
  closeActiveProject,
  type ExportFormat,
  type ExportSettings,
  escapeHtmlAttribute,
  exportSettingsKey,
  type InspectorScrollPositions,
  type InspectorTab,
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
import {
  AppearancePanel,
  ConnectorPanel,
  Field,
  LayerView,
  type NodeUpdate,
  TextPanel,
  ThemePanel,
} from "./InspectorPanels";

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
  if (!reference || !visible) return null;
  return (
    <ViewportPortal>
      <img
        className="diagram-reference-layer"
        src={reference.src}
        alt=""
        draggable={false}
        style={{
          position: "absolute",
          left: reference.position.x,
          top: reference.position.y,
          ...(reference.width && reference.height ? { width: reference.width, height: reference.height } : {}),
          opacity: reference.opacity,
          objectFit: "fill",
          pointerEvents: "none",
          userSelect: "none",
          zIndex: -1,
        }}
        onLoad={(event) => {
          const image = event.currentTarget;
          if (image.naturalWidth !== reference.width || image.naturalHeight !== reference.height)
            onDimensions(image.naturalWidth, image.naturalHeight);
        }}
      />
    </ViewportPortal>
  );
}

function getTextOverflowNodeIds(root: HTMLElement | null) {
  if (!root) return [];
  return [...root.querySelectorAll<HTMLElement>(".react-flow__node[data-id]")].flatMap((node) => {
    const copy = node.querySelector<HTMLElement>(".node-copy");
    if (!copy) return [];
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
  if (value === null || value === undefined) throw new Error(message);
  return value;
}

export function Editor({
  project,
  profileHash,
  getAccessToken,
  syncProjectToRemote,
}: {
  project: Project;
  profileHash: string;
  getAccessToken: () => Promise<string | null>;
  syncProjectToRemote: (project: Project) => Promise<void>;
}) {
  const documentTitleInputRef = useInitialFocus<HTMLInputElement>();
  const setEditingNodeId = useDiagram((s) => s.setEditingNodeId);
  const [rightTab, setRightTab] = useState<"inspector" | "assistant">("inspector");
  const state = useDiagram(),
    { snapshot, undo, redo, setDiagram } = state;
  const [nodes, setNodes, onNodesChange] = useNodesState(project.nodes.map(normalizeDiamondNode)),
    [edges, setEdges, onEdgesChange] = useEdgesState(project.edges);
  const referenceImage = useDiagram((s) => s.referenceImage);
  const setReferenceImage = useDiagram((s) => s.setReferenceImage);
  useEffect(() => {
    setReferenceImage(project.referenceImage ?? null);
  }, [project.referenceImage, setReferenceImage]);
  const [referenceVisible, setReferenceVisible] = useState(true);
  const assistantDiagramRef = useRef({ nodes, edges, referenceImage, projectName: project.name });
  assistantDiagramRef.current = { nodes, edges, referenceImage, projectName: project.name };
  const dispatchAssistantTool = async (
    name: string,
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>> => {
    const current = assistantDiagramRef.current;
    const diagram: Diagram = {
      nodes: current.nodes as never,
      edges: current.edges as never,
      ...(current.referenceImage ? { referenceImage: current.referenceImage } : {}),
    };
    if (name === "read_diagram") {
      return { ok: true, ...readDiagram(diagram) };
    }
    if (name === "edit_diagram") {
      const result = applyDiagramPatch(diagram, args.patch);
      if (!result.ok) return result;
      const normalizedNodes = normalizeDiagramNodes(result.diagram.nodes);
      snapshot();
      setNodes(normalizedNodes);
      setEdges(result.diagram.edges as never);
      setReferenceImage(result.diagram.referenceImage ?? null);
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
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
      if (!assistantImageExportRef.current) return { ok: false, error: "The diagram image exporter is not ready." };
      const region =
        args.region && typeof args.region === "object"
          ? (args.region as { x?: number; y?: number; width?: number; height?: number })
          : undefined;
      const width = Math.max(1, Math.round(Number(region?.width ?? args.width ?? 1200)));
      const height = Math.max(1, Math.round(Number(region?.height ?? args.height ?? 800)));
      const scale = Math.max(0.05, Math.min(8, Number(args.scale ?? 1)));
      const originX = Number(region?.x ?? args.originX ?? 0),
        originY = Number(region?.y ?? args.originY ?? 0);
      const previousReferenceVisibility = referenceVisible;
      const badges: HTMLElement[] = [];
      try {
        setReferenceVisible(args.showReference !== false);
        if (args.showIds === true)
          for (const node of current.nodes) {
            const host = canvas.current?.querySelector<HTMLElement>(
              `.react-flow__node[data-id="${CSS.escape(node.id)}"]`,
            );
            if (!host) continue;
            const badge = document.createElement("span");
            badge.textContent = node.id;
            Object.assign(badge.style, {
              position: "absolute",
              top: "-18px",
              right: "0",
              zIndex: "10000",
              padding: "2px 5px",
              borderRadius: "4px",
              background: "#17313d",
              color: "white",
              font: "11px monospace",
              pointerEvents: "none",
            });
            host.append(badge);
            badges.push(badge);
          }
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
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
  const [selectedId, setSelectedId] = useState(project.nodes[0]?.id ?? ""),
    [editingName, setEditingName] = useState(false),
    [nameDraft, setNameDraft] = useState(project.name),
    [tab, setTab] = useState<InspectorTab>(readInspectorTab),
    [grid] = useState(true),
    [snap] = useState(true),
    [leftTab, setLeftTab] = useState<"shapes" | "layers" | "code">("shapes"),
    [leftWidth, setLeftWidth] = useState(250),
    [rightWidth, setRightWidth] = useState(250),
    [rightPanelOpen, setRightPanelOpen] = useState(true),
    [exportOpen, setExportOpen] = useState(false),
    [exportTab, setExportTab] = useState<"export" | "link" | "share">("export"),
    [exportBusy, setExportBusy] = useState(false),
    [exportFormat, setExportFormat] = useState<ExportFormat>(() => readExportSettings().format),
    [exportTransparent, setExportTransparent] = useState(() => readExportSettings().transparent),
    [exportQuality, setExportQuality] = useState(() => readExportSettings().quality),
    [exportDpi, setExportDpi] = useState(() => readExportSettings().dpi),
    [exportMargin, setExportMargin] = useState(() => readExportSettings().margin),
    [exportPreview, setExportPreview] = useState(""),
    [exportPreviewLoading, setExportPreviewLoading] = useState(false),
    [exportPreviewFailed, setExportPreviewFailed] = useState(false),
    [exportPreviewOpen, setExportPreviewOpen] = useState(false),
    [exportPreviewZoom, setExportPreviewZoom] = useState(100),
    [liveShareEnabled, setLiveShareEnabled] = useState(false),
    [liveShareTools, setLiveShareTools] = useState(false),
    [liveSharePath, setLiveSharePath] = useState(""),
    [liveShareLoading, setLiveShareLoading] = useState(true),
    [liveShareBusy, setLiveShareBusy] = useState(false),
    [liveShareError, setLiveShareError] = useState(""),
    [liveShareCopied, setLiveShareCopied] = useState<"" | "link" | "iframe">(""),
    [copyPngBusy, setCopyPngBusy] = useState(false),
    [copyPngDone, setCopyPngDone] = useState(false),
    [shareFormat, setShareFormat] = useState<ShareFormat>("png"),
    [shareUrl, setShareUrl] = useState(""),
    [shareError, setShareError] = useState(""),
    [sharePublishedRevision, setSharePublishedRevision] = useState(""),
    [shareLoading, setShareLoading] = useState(true),
    [shareBusy, setShareBusy] = useState(false),
    [shareDeleteBusy, setShareDeleteBusy] = useState(false),
    [importOpen, setImportOpen] = useState(false),
    [importDragActive, setImportDragActive] = useState(false),
    [importFileName, setImportFileName] = useState(""),
    [importDraft, setImportDraft] = useState(() =>
      JSON.stringify({ nodes: project.nodes, edges: project.edges }, null, 2),
    ),
    [importError, setImportError] = useState(""),
    [codeDraft, setCodeDraft] = useState(() => JSON.stringify({ nodes: project.nodes, edges: project.edges }, null, 2)),
    [codeError, setCodeError] = useState(""),
    [codeFormat, setCodeFormat] = useState<"json" | "mermaid">("json"),
    [codeCopied, setCodeCopied] = useState(false),
    [codeFullscreen, setCodeFullscreen] = useState(false),
    [contextMenu, setContextMenu] = useState<{ x: number; y: number; nodeId: string; nodeIds: string[] } | null>(null),
    [codeHighlightId, setCodeHighlightId] = useState(""),
    [_codeEditorReady, setCodeEditorReady] = useState(0);
  const reactFlow = useReactFlow(),
    canvas = useRef<HTMLDivElement>(null),
    dropRef = useRef(false),
    exportBusyRef = useRef(false),
    previewOriginalRef = useRef<{
      width: string;
      height: string;
      flex: string;
      overflow: string;
      viewport: Viewport;
    } | null>(null),
    assistantTransformRef = useRef({ scale: 1, translateX: 0, translateY: 0 }),
    assistantImageExportRef = useRef<((options: AssistantRenderOptions) => Promise<string | null>) | null>(null);
  const latestDiagram = useRef({ nodes, edges });
  latestDiagram.current = { nodes, edges };
  const diagramRevision = useCallback(
    (items = nodes, connections = edges) => md5(JSON.stringify({ nodes: items, edges: connections })),
    [nodes, edges],
  );
  const sharedImageStale = Boolean(sharePublishedRevision) && sharePublishedRevision !== diagramRevision();
  useEffect(() => {
    let active = true;
    setShareLoading(true);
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
        if (active) setShareLoading(false);
      });
    return () => {
      active = false;
    };
  }, [getAccessToken, project.id, shareFormat]);
  useCanvasWheelNavigation(reactFlow, canvas, 0.5, 2);
  const layerRoot = useRef<Root | null>(null);
  const layerHost = useRef<HTMLDivElement | null>(null);
  const codeEditorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const codeDecorationRef = useRef<string[]>([]);
  const selectionStart = useRef<{ x: number; y: number } | null>(null);
  const layerAnchor = useRef("");
  const inspectorScrollRef = useRef<HTMLDivElement | null>(null);
  const [initialInspectorScroll] = useState(readInspectorScrollPositions);
  const inspectorScrollPositions = useRef<InspectorScrollPositions>(initialInspectorScroll);
  const inspectorScrollSaveTimer = useRef<number | null>(null);
  const saveInspectorScroll = (tabToSave: InspectorTab, top: number) => {
    inspectorScrollPositions.current[tabToSave] = Math.max(0, top);
    if (inspectorScrollSaveTimer.current !== null) window.clearTimeout(inspectorScrollSaveTimer.current);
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
    let active = true;
    setLiveShareLoading(true);
    setLiveShareError("");
    void getLiveShareSettings(getAccessToken, project.id)
      .then((settings) => {
        if (!active) return;
        setLiveShareEnabled(settings.enabled);
        setLiveShareTools(settings.tools);
        setLiveSharePath(settings.sharePath);
      })
      .catch(() => {
        if (active) setLiveShareError("Could not load sharing settings.");
      })
      .finally(() => {
        if (active) setLiveShareLoading(false);
      });
    return () => {
      active = false;
    };
  }, [getAccessToken, project.id]);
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
    const name = nameDraft.trim();
    if (name) {
      renameProjectRecord(project.id, name);
      setNameDraft(name);
    } else setNameDraft(project.name);
    setEditingName(false);
  };
  const goHome = () => {
    closeActiveProject();
    navigate(profileHash ? `/${profileHash}` : "/");
  };
  const applyLayerSelection = useCallback(
    (ids: string[], primary: string) => {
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
    [setNodes, setEdges],
  );
  const selectLayer = useCallback(
    (id: string, options: { toggle: boolean; range: boolean; order: string[] }) => {
      const selectedNow = new Set([
        ...nodes.filter((item) => item.selected).map((item) => item.id),
        ...edges.filter((item) => item.selected).map((item) => item.id),
      ]);
      if (options.range && layerAnchor.current) {
        const from = options.order.indexOf(layerAnchor.current),
          to = options.order.indexOf(id);
        if (from >= 0 && to >= 0) {
          const [start, end] = from <= to ? [from, to] : [to, from];
          applyLayerSelection(options.order.slice(start, end + 1), id);
          return;
        }
      }
      if (options.toggle) {
        const next = new Set(selectedNow);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        layerAnchor.current = id;
        applyLayerSelection([...next], next.has(id) ? id : next.has(selectedId) ? selectedId : ([...next][0] ?? ""));
        return;
      }
      layerAnchor.current = id;
      applyLayerSelection([id], id);
    },
    [nodes, edges, applyLayerSelection, selectedId],
  );
  useEffect(() => {
    const host = document.createElement("div");
    host.className = "layers-float-host";
    layerHost.current = host;
    const panel = document.querySelector(".left-panel");
    const footer = panel?.querySelector(".left-footer");
    if (panel && footer) panel.insertBefore(host, footer);
    else panel?.appendChild(host);
    layerRoot.current = createRoot(host);
    return () => {
      const root = layerRoot.current;
      layerRoot.current = null;
      window.queueMicrotask(() => {
        root?.unmount();
        host.remove();
      });
    };
  }, []);
  const diagramJson = useCallback(() => JSON.stringify({ nodes, edges }, null, 2), [nodes, edges]);
  const mermaidDiagram = () => {
    const safeMermaidId = (id: string, index: number) => {
      const clean = id.replace(/[^A-Za-z0-9_]/g, "_");
      return /^[_A-Za-z]/.test(clean) ? clean : `node_${index}_${clean || index}`;
    };
    const cleanMermaidText = (text: string) =>
      text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/\{/g, "&#123;")
        .replace(/\}/g, "&#125;")
        .replace(/\[/g, "&#91;")
        .replace(/\]/g, "&#93;")
        .replace(/\n/g, "<br/>")
        .trim();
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
            if (child.data.kind === "ellipse") lines.push(`    ${childId}(["${childLabel}"])`);
            else if (child.data.kind === "diamond") lines.push(`    ${childId}{"${childLabel}"}`);
            else lines.push(`    ${childId}["${childLabel}"]`);
          });
        lines.push("  end");
      } else if (!node.parentId) {
        if (kind === "ellipse") lines.push(`  ${id}(["${label}"])`);
        else if (kind === "diamond") lines.push(`  ${id}{"${label}"}`);
        else lines.push(`  ${id}["${label}"]`);
      }
    });

    edges.forEach((edge) => {
      const source = ids.get(edge.source);
      const target = ids.get(edge.target);
      if (!source || !target) return;
      const label = edge.data?.label ? `|${cleanMermaidText(edge.data.label)}|` : "";
      if (edge.data?.arrow === "double") lines.push(`  ${source} <--${label}--> ${target}`);
      else if (edge.data?.arrow === "none") lines.push(`  ${source} ---${label} ${target}`);
      else lines.push(`  ${source} -->${label} ${target}`);
    });
    return lines.join("\n");
  };
  const parseDiagramJson = (source: string): { nodes: Node<NodeData>[]; edges: Edge<EdgeData>[] } => {
    const value: unknown = JSON.parse(source);
    if (
      !value ||
      typeof value !== "object" ||
      !Array.isArray((value as { nodes?: unknown }).nodes) ||
      !Array.isArray((value as { edges?: unknown }).edges)
    ) {
      throw new Error("JSON must contain nodes and edges arrays.");
    }
    return {
      nodes: normalizeDiagramNodes((value as { nodes: unknown[] }).nodes),
      edges: normalizeDiagramEdges((value as { edges: unknown[] }).edges),
    };
  };
  const applyDiagramJson = (source: string, closeImport = false) => {
    try {
      const value = parseDiagramJson(source);
      setNodes(value.nodes);
      setEdges(value.edges);
      setCodeDraft(JSON.stringify(value, null, 2));
      setCodeError("");
      setImportError("");
      if (closeImport) setImportOpen(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid diagram JSON.";
      if (closeImport) setImportError(message);
      else setCodeError(message);
    }
  };
  const refreshCodeSource = () => {
    setCodeError("");
    setCodeCopied(false);
    setCodeDraft(codeFormat === "mermaid" ? mermaidDiagram() : diagramJson());
  };
  const copyCodeSource = async () => {
    const source = codeFormat === "mermaid" ? mermaidDiagram() : codeDraft;
    await navigator.clipboard.writeText(source);
    setCodeCopied(true);
    window.setTimeout(() => setCodeCopied(false), 1400);
  };
  const downloadMermaidMarkdown = () => {
    const source = mermaidDiagram();
    const blob = new Blob([`## ${project.name}\n\n\`\`\`mermaid\n${source}\n\`\`\`\n`], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${
      project.name
        .replace(/[^a-z0-9]+/gi, "-")
        .replace(/^-|-$/g, "")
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
    if (layerHost.current) layerHost.current.style.display = leftTab === "layers" ? "block" : "none";
    if (leftTab === "code") {
      setCodeDraft(diagramJson());
      setCodeError("");
    }
  }, [leftTab, diagramJson]);
  useEffect(() => {
    if (leftTab !== "code" || !codeHighlightId || !codeEditorRef.current) return;
    const marker = `"id": "${codeHighlightId}"`;
    const model = codeEditorRef.current.getModel();
    if (!model) return;
    const start = model.getValue().indexOf(marker);
    if (start < 0) return;
    const editor = codeEditorRef.current;
    const objectStartIndex = model.getValue().lastIndexOf("{", start - 1);
    if (objectStartIndex < 0) return;
    let depth = 0,
      inString = false,
      escaped = false,
      end = -1;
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
      if (inString) continue;
      if (character === "{") depth += 1;
      if (character === "}" && --depth === 0) {
        end = index + 1;
        break;
      }
    }
    if (end < 0) return;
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
    const start = event.clientX,
      width = side === "left" ? leftWidth : rightWidth;
    document.body.classList.add("panel-resizing");
    const move = (current: PointerEvent) => {
      const next = Math.max(
        190,
        Math.min(420, width + (side === "left" ? current.clientX - start : start - current.clientX)),
      );
      side === "left" ? setLeftWidth(next) : setRightWidth(next);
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
    const onDragStart = (event: DragEvent) => {
      const item = (event.target as HTMLElement).closest(".shape-item");
      if (!item) return;
      const kind = shapeOptions.find(([, label]) => item.textContent?.includes(label))?.[0];
      if (kind) event.dataTransfer?.setData("application/archboard-shape", kind);
    };
    document.addEventListener("dragstart", onDragStart);
    return () => document.removeEventListener("dragstart", onDragStart);
  }, []);
  useEffect(() => {
    const surface = canvas.current;
    if (!surface) return;
    const onDrop = (event: DragEvent) => {
      event.preventDefault();
      const kind = event.dataTransfer?.getData("application/archboard-shape") as ShapeKind;
      if (!kind) return;
      dropRef.current = true;
      const position = reactFlow.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });
      const width =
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
                    : 170,
        height =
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
      const frame = kind === "container" ? undefined : findContainingFrame(nodes, position, width, height);
      snapshot();
      const id = `${kind}-${Date.now()}`;
      setNodes((ns) => [
        ...ns.map((item) => ({ ...item, selected: false })),
        {
          id,
          type: "shape",
          ...(frame ? { parentId: frame.id, extent: "parent" as const } : {}),
          position: frame ? { x: position.x - frame.position.x, y: position.y - frame.position.y } : position,
          zIndex: kind === "container" ? 0 : 2,
          selected: true,
          style: { width, height },
          data: { ...baseData(kind), width, height },
        },
      ]);
      setSelectedId(id);
    };
    surface.addEventListener("dragover", (event) => event.preventDefault());
    surface.addEventListener("drop", onDrop);
    return () => surface.removeEventListener("drop", onDrop);
  }, [reactFlow, setNodes, snapshot, nodes]);
  useEffect(() => {
    setDiagram(nodes, edges);
    saveActiveDiagram(project.id, nodes, edges);
    const active = readActiveProject();
    if (!active) return;
    const timer = window.setTimeout(() => {
      void syncProjectToRemote(active.project).catch((error) => {
        console.warn("Project sync failed:", error);
      });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [nodes, edges, project.id, setDiagram, syncProjectToRemote]);
  const deleteDiagramObjects = useCallback(
    (nodeIds: string[], edgeIds: string[]) => {
      if (!nodeIds.length && !edgeIds.length) return;
      snapshot();
      const removed = new Set(nodeIds);
      setNodes((items) => {
        const absolute = (node: Node<NodeData>, seen = new Set<string>()): { x: number; y: number } => {
          const parent = node.parentId ? items.find((item) => item.id === node.parentId) : undefined;
          if (!parent || seen.has(node.id)) return node.position;
          seen.add(node.id);
          const point = absolute(parent, seen);
          return { x: point.x + node.position.x, y: point.y + node.position.y };
        };
        const hasRemovedAncestor = (node: Node<NodeData>) => {
          const seen = new Set<string>();
          let parentId = node.parentId;
          while (parentId && !seen.has(parentId)) {
            if (removed.has(parentId)) return true;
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
    [snapshot, setNodes, setEdges],
  );
  const deleteSelected = useCallback(() => {
    const selectedNodes = nodes.filter((n) => n.selected || n.id === selectedId).map((n) => n.id),
      selectedEdges = edges.filter((e) => e.selected || e.id === selectedId).map((e) => e.id);
    deleteDiagramObjects(selectedNodes, selectedEdges);
  }, [nodes, edges, selectedId, deleteDiagramObjects]);
  const deleteShapes = useCallback((ids: string[]) => deleteDiagramObjects(ids, []), [deleteDiagramObjects]);
  const clipboard = useRef<{
    nodes: Node<NodeData>[];
    edges: Edge<EdgeData>[];
  } | null>(null);
  const pasteStep = useRef(0);
  const copySelectedShapes = useCallback((): string[] | null => {
    const ids = new Set(nodes.filter((node) => node.selected || node.id === selectedId).map((node) => node.id));
    if (!ids.size) return null;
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
        .map(({ data, ...edge }) => ({
          ...edge,
          ...(data === undefined ? {} : { data: { ...data } }),
          selected: false,
        })),
    };
    pasteStep.current = 0;
    return [...ids];
  }, [nodes, edges, selectedId]);
  const pasteShapes = useCallback(() => {
    const payload = clipboard.current;
    if (!payload?.nodes.length) return;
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
      return {
        ...node,
        id: required(ids.get(node.id), "Missing node id mapping"),
        ...(parentId ? { parentId, ...(extent === undefined ? {} : { extent }) } : {}),
        position: { x: position.x + offset, y: position.y + offset },
        selected: true,
        dragging: false,
      };
    });
    const pastedEdges: Edge<EdgeData>[] = payload.edges.map((edge, index) => ({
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
  }, [snapshot, setNodes, setEdges, nodes]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "z") {
        e.preventDefault();
        e.shiftKey ? redoDiagram() : undoDiagram();
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "y") redoDiagram();
      const target = e.target as HTMLElement;
      const typing = target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      const selection = window.getSelection();
      const editingText =
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
        (target.isContentEditable && !!selection && !selection.isCollapsed);
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !editingText) {
        const key = e.key.toLowerCase();
        if (key === "c") {
          if (copySelectedShapes()) e.preventDefault();
        } else if (key === "x") {
          const copied = copySelectedShapes();
          if (copied) {
            e.preventDefault();
            deleteShapes(copied);
          }
        } else if (key === "v") {
          if (clipboard.current?.nodes.length) {
            e.preventDefault();
            pasteShapes();
          }
        }
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (typing) return;
        e.preventDefault();
        deleteSelected();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [redoDiagram, undoDiagram, copySelectedShapes, deleteSelected, deleteShapes, pasteShapes]);
  const selected = nodes.find((n) => n.id === selectedId),
    selectedEdge = edges.find((e) => e.id === selectedId);
  const availableTabs: [InspectorTab, ...InspectorTab[]] = selectedEdge
    ? ["connector"]
    : selected?.data.kind === "line"
      ? ["connector", "appearance", "themes"]
      : ["text", "appearance", "themes"];
  const activeTab = availableTabs.includes(tab) ? tab : availableTabs[0];
  useEffect(() => {
    const node = inspectorScrollRef.current;
    if (node) node.scrollTop = inspectorScrollPositions.current[activeTab] ?? 0;
  }, [activeTab]);
  const absolutePosition = useCallback(
    (node: Node<NodeData>, allNodes = nodes): { x: number; y: number } => {
      const parent = node.parentId ? allNodes.find((item) => item.id === node.parentId) : undefined;
      if (!parent) return node.position;
      const parentPosition = absolutePosition(parent, allNodes),
        parentWidth = Number(parent.style?.width ?? parent.data.width ?? 330),
        parentHeight = Number(parent.style?.height ?? parent.data.height ?? 220),
        savedAsAbsolute = node.position.x > parentWidth || node.position.y > parentHeight;
      return savedAsAbsolute
        ? node.position
        : { x: node.position.x + parentPosition.x, y: node.position.y + parentPosition.y };
    },
    [nodes],
  );
  const getExportBounds = useCallback(() => {
    const items = nodes.map((node) => ({
      position: absolutePosition(node),
      width: Number(node.style?.width ?? node.data.width ?? 170),
      height: Number(node.style?.height ?? node.data.height ?? 76),
    }));
    if (!items.length) return null;
    let minX = Math.min(...items.map((item) => item.position.x));
    let minY = Math.min(...items.map((item) => item.position.y));
    let maxX = Math.max(...items.map((item) => item.position.x + item.width));
    let maxY = Math.max(...items.map((item) => item.position.y + item.height));

    const canvasElement = canvas.current;
    if (canvasElement) {
      const canvasRect = canvasElement.getBoundingClientRect();
      const viewport = reactFlow.getViewport();
      const zoom = viewport.zoom || 1;
      canvasElement.querySelectorAll<HTMLElement>(".edge-label").forEach((label) => {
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
  }, [nodes, absolutePosition, reactFlow]);
  const frameAt = useCallback(
    (position: { x: number; y: number }, width: number, height: number, ignoredId?: string) =>
      nodes.find((frame) => {
        if (frame.data.kind !== "container" || frame.id === ignoredId) return false;
        const framePosition = absolutePosition(frame);
        const frameWidth = Number(frame.style?.width ?? frame.data.width ?? 330),
          frameHeight = Number(frame.style?.height ?? frame.data.height ?? 220);
        const overlaps =
          position.x < framePosition.x + frameWidth &&
          position.x + width > framePosition.x &&
          position.y < framePosition.y + frameHeight &&
          position.y + height > framePosition.y;
        return overlaps;
      }),
    [nodes, absolutePosition],
  );
  const arrangeFrame = useCallback((frameId: string, items: Node<NodeData>[]) => {
    const frame = items.find((item) => item.id === frameId),
      children = items.filter((item) => item.parentId === frameId && item.data.kind !== "container");
    if (!frame || !children.length) return items;
    const columns =
        frame.data.layout === "horizontal"
          ? children.length
          : frame.data.layout === "vertical"
            ? 1
            : Math.max(1, Math.ceil(Math.sqrt(children.length))),
      gap = 18,
      padding = 24,
      titleSpace = 48;
    const cellWidth = Math.max(150, ...children.map((child) => Number(child.style?.width ?? child.data.width ?? 170))),
      cellHeight = Math.max(56, ...children.map((child) => Number(child.style?.height ?? child.data.height ?? 76)));
    const rows = Math.ceil(children.length / columns),
      width = padding * 2 + columns * cellWidth + (columns - 1) * gap,
      height = titleSpace + padding + rows * cellHeight + (rows - 1) * gap + padding;
    return items.map((item) => {
      if (item.id === frameId)
        return { ...item, style: { ...item.style, width, height }, data: { ...item.data, width, height } };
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
    let next = nodes,
      changed = false,
      framesToArrange = new Set<string>();
    nodes
      .filter((item) => !item.parentId && item.data.kind !== "container")
      .forEach((item) => {
        const position = absolutePosition(item),
          width = Number(item.style?.width ?? item.data.width ?? 170),
          height = Number(item.style?.height ?? item.data.height ?? 76),
          frame = nodes.find((candidate) => {
            if (candidate.data.kind !== "container") return false;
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
    if (changed) setNodes(next);
  }, [nodes, setNodes, arrangeFrame, absolutePosition]);
  const moveNodeToFrame = useCallback(
    (nodeId: string, frameId?: string) => {
      const node = nodes.find((item) => item.id === nodeId),
        frame = frameId ? nodes.find((item) => item.id === frameId && item.data.kind === "container") : undefined;
      if (!node || node.data.kind === "container" || node.parentId === frameId) return;
      const absolute = absolutePosition(node),
        framePosition = frame ? absolutePosition(frame) : undefined;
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
        if (frame) next = arrangeFrame(frame.id, next);
        if (node.parentId) next = arrangeFrame(node.parentId, next);
        return next;
      });
    },
    [nodes, absolutePosition, snapshot, setNodes, arrangeFrame],
  );
  useEffect(() => {
    layerRoot.current?.render(
      <LayerView
        nodes={nodes}
        edges={edges}
        selectedIds={
          new Set([
            ...nodes.filter((item) => item.selected).map((item) => item.id),
            ...edges.filter((item) => item.selected).map((item) => item.id),
          ])
        }
        select={selectLayer}
        moveToFrame={moveNodeToFrame}
      />,
    );
  }, [nodes, edges, moveNodeToFrame, selectLayer]);
  const arrangeSelectedFrame = () => {
    if (selected?.data.kind !== "container") return;
    snapshot();
    setNodes((items) => arrangeFrame(selected.id, items));
  };
  const addShape = useCallback(
    (kind: ShapeKind, pos = { x: 240, y: 160 }) => {
      if (dropRef.current) {
        dropRef.current = false;
        return;
      }
      snapshot();
      const id = `${kind}-${Date.now()}`;
      const width =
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
                    : 170,
        height =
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
      const selectedFrame = selected?.data.kind === "container" ? selected : undefined;
      const selectedFramePosition = selectedFrame ? absolutePosition(selectedFrame) : undefined;
      const absolute = selectedFramePosition
        ? { x: selectedFramePosition.x + 24, y: selectedFramePosition.y + 56 }
        : pos;
      const node: Node<NodeData> = {
        id,
        type: "shape",
        ...(selectedFrame && kind !== "container" ? { parentId: selectedFrame.id, extent: "parent" } : {}),
        position: selectedFrame && kind !== "container" ? { x: 24, y: 56 } : absolute,
        zIndex: kind === "container" ? 0 : 2,
        style: { width, height },
        data: { ...baseData(kind), width, height },
      };
      setNodes((ns) => {
        const next = [...ns.map((item) => ({ ...item, selected: false })), { ...node, selected: true }];
        return selectedFrame ? arrangeFrame(selectedFrame.id, next) : next;
      });
      setSelectedId(id);
    },
    [selected, setNodes, snapshot, arrangeFrame, absolutePosition],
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
    if (!selected) return;
    snapshot();
    setNodes((ns) =>
      ns.map((n) => {
        if (n.id !== selected.id) return n;
        const data = { ...n.data, ...patch };
        for (const key of clear) delete data[key];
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
    if (!selectedEdge) return;
    snapshot();
    setEdges((es) =>
      es.map((edge) => {
        if (edge.id !== selectedEdge.id) return edge;
        const { markerStart: _markerStart, markerEnd: _markerEnd, ...unmarked } = edge;
        return { ...unmarked, data: { ...required(edge.data, "Missing edge data"), ...patch } };
      }),
    );
  };
  const selectedLayoutNodes = () => nodes.filter((node) => node.selected);
  const applyLayoutPositions = (positions: Map<string, { x: number; y: number }>) => {
    if (positions.size < 2) return;
    snapshot();
    setNodes((items) =>
      items.map((node) => {
        const absolute = positions.get(node.id);
        if (!absolute) return node;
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
    const items = selectedLayoutNodes();
    if (items.length < 2) return;
    const boxes = items.map((node) => ({
      node,
      position: absolutePosition(node),
      width: Number(node.style?.width ?? node.data.width ?? 170),
      height: Number(node.style?.height ?? node.data.height ?? 76),
    }));
    const left = Math.min(...boxes.map((box) => box.position.x)),
      right = Math.max(...boxes.map((box) => box.position.x + box.width)),
      top = Math.min(...boxes.map((box) => box.position.y)),
      bottom = Math.max(...boxes.map((box) => box.position.y + box.height));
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
  const distributeSelected = (axis: "horizontal" | "vertical") => {
    const items = selectedLayoutNodes();
    if (items.length < 3) return;
    const boxes = items
      .map((node) => ({
        node,
        position: absolutePosition(node),
        width: Number(node.style?.width ?? node.data.width ?? 170),
        height: Number(node.style?.height ?? node.data.height ?? 76),
      }))
      .sort((a, b) => (axis === "horizontal" ? a.position.x - b.position.x : a.position.y - b.position.y));
    const [first] = boxes;
    const last = boxes.at(-1);
    if (!first || !last) return;
    const totalSize = boxes.reduce((sum, box) => sum + (axis === "horizontal" ? box.width : box.height), 0),
      start = axis === "horizontal" ? first.position.x : first.position.y,
      end = axis === "horizontal" ? last.position.x + last.width : last.position.y + last.height,
      gap = (end - start - totalSize) / (boxes.length - 1);
    let cursor = start;
    applyLayoutPositions(
      new Map(
        boxes.map((box) => {
          const position = {
            x: axis === "horizontal" ? cursor : box.position.x,
            y: axis === "vertical" ? cursor : box.position.y,
          };
          cursor += (axis === "horizontal" ? box.width : box.height) + gap;
          return [box.node.id, position] as const;
        }),
      ),
    );
  };
  const tidySelected = () => {
    const items = selectedLayoutNodes();
    if (items.length < 2) return;
    const boxes = items
        .map((node) => ({
          node,
          position: absolutePosition(node),
          width: Number(node.style?.width ?? node.data.width ?? 170),
          height: Number(node.style?.height ?? node.data.height ?? 76),
        }))
        .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x),
      columns = Math.max(1, Math.ceil(Math.sqrt(boxes.length))),
      cellWidth = Math.max(...boxes.map((box) => box.width)),
      cellHeight = Math.max(...boxes.map((box) => box.height)),
      gap = 32,
      left = Math.min(...boxes.map((box) => box.position.x)),
      top = Math.min(...boxes.map((box) => box.position.y));
    applyLayoutPositions(
      new Map(
        boxes.map((box, index) => [
          box.node.id,
          {
            x: left + (index % columns) * (cellWidth + gap),
            y: top + Math.floor(index / columns) * (cellHeight + gap),
          },
        ]),
      ),
    );
  };
  const autoLayoutSelected = () => {
    const items = selectedLayoutNodes();
    if (items.length < 2) return;
    const ids = new Set(items.map((node) => node.id)),
      ranks = new Map(items.map((node) => [node.id, 0]));
    for (let pass = 0; pass < items.length; pass++)
      for (const edge of edges)
        if (ids.has(edge.source) && ids.has(edge.target))
          ranks.set(edge.target, Math.max(ranks.get(edge.target) ?? 0, (ranks.get(edge.source) ?? 0) + 1));
    const groups = new Map<number, Node<NodeData>[]>();
    for (const node of items) {
      const rank = ranks.get(node.id) ?? 0;
      groups.set(rank, [...(groups.get(rank) ?? []), node]);
    }
    const left = Math.min(...items.map((node) => absolutePosition(node).x)),
      top = Math.min(...items.map((node) => absolutePosition(node).y)),
      positions = new Map<string, { x: number; y: number }>();
    [...groups.entries()]
      .sort(([a], [b]) => a - b)
      .forEach(([rank, group]) => {
        group.forEach((node, index) => {
          positions.set(node.id, { x: left + rank * 260, y: top + index * 150 });
        });
      });
    applyLayoutPositions(positions);
  };
  const handleNodeDragStop = (_event: MouseEvent | TouchEvent, node: Node<NodeData>) => {
    if (node.data.kind === "container") return;
    const currentParent = node.parentId ? nodes.find((item) => item.id === node.parentId) : undefined;
    const parentPosition = currentParent ? absolutePosition(currentParent) : { x: 0, y: 0 };
    const position = (node as Node<NodeData> & { positionAbsolute?: { x: number; y: number } }).positionAbsolute ?? {
      x: node.position.x + parentPosition.x,
      y: node.position.y + parentPosition.y,
    };
    const width = Number(node.style?.width ?? node.data.width ?? 170),
      height = Number(node.style?.height ?? node.data.height ?? 76);
    const intersecting = reactFlow
      .getIntersectingNodes(node, true)
      .find((item) => item.data.kind === "container" && item.id !== node.id);
    const frame = intersecting
      ? nodes.find((item) => item.id === intersecting.id)
      : frameAt(position, width, height, node.id);
    if (frame?.id === node.parentId) return;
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
    if (!exportOpen || exportFormat === "json" || !canvas.current) return;
    let active = true;
    setExportPreviewLoading(true);
    setExportPreviewFailed(false);
    const timer = window.setTimeout(() => {
      if (!canvas.current) return;
      const bounds = getExportBounds();
      if (!bounds) {
        if (active) {
          setExportPreviewLoading(false);
          setExportPreviewFailed(true);
        }
        return;
      }
      const margin = clampExportMargin(exportMargin),
        width = bounds.maxX - bounds.minX + margin * 2,
        height = bounds.maxY - bounds.minY + margin * 2,
        element = canvas.current;
      if (!previewOriginalRef.current)
        previewOriginalRef.current = {
          width: element.style.width,
          height: element.style.height,
          flex: element.style.flex,
          overflow: element.style.overflow,
          viewport: reactFlow.getViewport(),
        };
      element.classList.add("exporting");
      element.style.width = `${width}px`;
      element.style.height = `${height}px`;
      element.style.flex = "0 0 auto";
      element.style.overflow = "visible";
      reactFlow.setViewport({ x: margin - bounds.minX, y: margin - bounds.minY, zoom: 1 });
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          void import("html-to-image")
            .then(({ toPng }) =>
              toPng(element, {
                ...(exportTransparent && (exportFormat === "png" || exportFormat === "svg")
                  ? {}
                  : { backgroundColor: "#f8fafc" }),
                skipFonts: true,
                pixelRatio: 1,
                width,
                height,
                style: { width: `${width}px`, height: `${height}px`, flex: "0 0 auto", overflow: "visible" },
              }),
            )
            .then((data) => {
              if (active) setExportPreview(data);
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
                element.classList.remove("exporting");
                element.style.width = original.width;
                element.style.height = original.height;
                element.style.flex = original.flex;
                element.style.overflow = original.overflow;
                reactFlow.setViewport(original.viewport);
              }
              if (active) setExportPreviewLoading(false);
            });
        }),
      );
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    exportOpen,
    exportTransparent,
    exportMargin,
    exportFormat,
    reactFlow.setViewport,
    reactFlow.getViewport,
    getExportBounds,
  ]);
  useEffect(() => {
    if (exportOpen) return;
    const original = previewOriginalRef.current;
    previewOriginalRef.current = null;
    if (original && canvas.current) {
      canvas.current.classList.remove("exporting");
      canvas.current.style.width = original.width;
      canvas.current.style.height = original.height;
      canvas.current.style.flex = original.flex;
      canvas.current.style.overflow = original.overflow;
      reactFlow.setViewport(original.viewport);
    }
    setExportPreviewLoading(false);
  }, [exportOpen, reactFlow]);
  useEffect(() => {
    if (!exportPreviewOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExportPreviewOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [exportPreviewOpen]);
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
    } = {},
  ) => {
    if (format === "json") {
      exportJson();
      setExportOpen(false);
      return null;
    }
    if (!canvas.current || exportBusyRef.current) return null;
    const originalViewport = reactFlow.getViewport(),
      originalWidth = canvas.current.style.width,
      originalHeight = canvas.current.style.height,
      originalFlex = canvas.current.style.flex,
      originalOverflow = canvas.current.style.overflow;
    const bounds = getExportBounds();
    if (!bounds) return null;
    exportBusyRef.current = true;
    setExportBusy(true);
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const explicitViewport =
      overrides.width !== undefined ||
      overrides.height !== undefined ||
      overrides.scale !== undefined ||
      overrides.originX !== undefined ||
      overrides.originY !== undefined;
    const margin = clampExportMargin(overrides.margin ?? exportMargin),
      minX = bounds.minX,
      minY = bounds.minY;
    const exportWidth = Math.max(
      1,
      Math.round(explicitViewport ? (overrides.width ?? 1200) : bounds.maxX - bounds.minX + margin * 2),
    );
    const exportHeight = Math.max(
      1,
      Math.round(explicitViewport ? (overrides.height ?? 800) : bounds.maxY - bounds.minY + margin * 2),
    );
    const scale = overrides.scale ?? 1,
      originX = overrides.originX ?? 0,
      originY = overrides.originY ?? 0;
    const transparent = overrides.transparent ?? exportTransparent,
      quality = overrides.quality ?? exportQuality,
      dpi = overrides.dpi ?? exportDpi;
    const backgroundColor = transparent ? undefined : "#f8fafc";
    try {
      canvas.current.classList.add("exporting");
      canvas.current.style.width = `${exportWidth}px`;
      canvas.current.style.height = `${exportHeight}px`;
      canvas.current.style.flex = "0 0 auto";
      canvas.current.style.overflow = "visible";
      reactFlow.setViewport(
        explicitViewport
          ? { x: -originX * scale, y: -originY * scale, zoom: scale }
          : { x: margin - minX, y: margin - minY, zoom: 1 },
      );
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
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
          ? await toPng(canvas.current, options)
          : format === "jpg"
            ? await toJpeg(canvas.current, options)
            : await toSvg(canvas.current, {
                ...background,
                skipFonts: true,
                width: exportWidth,
                height: exportHeight,
                style: exportStyle,
              });
      if (overrides.download !== false) {
        const a = document.createElement("a");
        a.href = data;
        a.download = `archboard.${format === "jpg" ? "jpg" : format}`;
        a.click();
        setExportOpen(false);
      }
      return data;
    } finally {
      canvas.current.classList.remove("exporting");
      canvas.current.style.width = originalWidth;
      canvas.current.style.height = originalHeight;
      canvas.current.style.flex = originalFlex;
      canvas.current.style.overflow = originalOverflow;
      reactFlow.setViewport(originalViewport);
      setExportBusy(false);
      exportBusyRef.current = false;
    }
  };
  assistantImageExportRef.current = (options) =>
    exportImage("png", { ...options, download: false, transparent: false, dpi: 96 });
  const copyPngToClipboard = async () => {
    if (copyPngBusy || exportBusyRef.current) return;
    if (!navigator.clipboard || typeof ClipboardItem === "undefined") {
      window.alert("Copying images to the clipboard is not supported in this browser.");
      return;
    }
    setCopyPngBusy(true);
    try {
      const data = await exportImage("png", { download: false, transparent: true });
      if (!data) throw new Error("Could not compile the diagram image.");
      const blob = await (await fetch(data)).blob();
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setCopyPngDone(true);
      window.setTimeout(() => setCopyPngDone(false), 1600);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Could not copy the image to the clipboard.");
    } finally {
      setCopyPngBusy(false);
    }
  };
  const updateLiveShare = async (enabled: boolean, tools: boolean) => {
    if (liveShareBusy || liveShareLoading) return;
    setLiveShareEnabled(enabled);
    setLiveShareTools(tools);
    setLiveShareBusy(true);
    setLiveShareError("");
    try {
      const settings = await setLiveShareSettings(getAccessToken, project.id, enabled, tools);
      setLiveSharePath(settings.sharePath);
    } catch (error) {
      setLiveShareError(error instanceof Error ? error.message : "Could not update sharing settings.");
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
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setLiveShareCopied(kind);
    window.setTimeout(() => setLiveShareCopied(""), 1600);
  };
  const exportJson = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify({ nodes, edges }, null, 2)], {
        type: "application/json",
      }),
    );
    a.download = `${project.name.replace(/[\\/:*?"<>|]+/g, "-").trim() || "archboard-diagram"}.json`;
    a.click();
  };
  const publishShare = async () => {
    if (shareBusy || exportBusyRef.current) return;
    const sourceRevision = diagramRevision();
    setShareBusy(true);
    setShareError("");
    try {
      const data = await exportImage(shareFormat, { download: false, transparent: true });
      if (!data) throw new Error("Could not compile the diagram image.");
      if (diagramRevision(latestDiagram.current.nodes, latestDiagram.current.edges) !== sourceRevision)
        throw new Error("The diagram changed while compiling. Publish again.");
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
      setShareError(error instanceof Error ? error.message : "Could not publish the shared image.");
    } finally {
      setShareBusy(false);
    }
  };
  const stopSharing = async () => {
    if (
      shareBusy ||
      shareDeleteBusy ||
      !shareUrl ||
      !window.confirm(`Stop sharing the public ${shareFormat.toUpperCase()} image?`)
    )
      return;
    setShareDeleteBusy(true);
    setShareError("");
    try {
      await deleteProjectShare(getAccessToken, project.id, shareFormat);
      setShareUrl("");
      setSharePublishedRevision("");
    } catch (error) {
      setShareError(error instanceof Error ? error.message : "Could not delete the public image URL.");
    } finally {
      setShareDeleteBusy(false);
    }
  };
  const selectSingleNode = (id: string) => {
    setNodes((items) => items.map((node) => ({ ...node, selected: node.id === id })));
    setEdges((items) => items.map((edge) => ({ ...edge, selected: false })));
    setSelectedId(id);
  };
  const showNodeInCode = (id: string) => {
    setCodeDraft(diagramJson());
    setCodeHighlightId(id);
    setLeftTab("code");
    setContextMenu(null);
  };
  const exportSelectedJson = (ids: string[]) => {
    const included = new Set(ids);
    let changed = true;
    while (changed) {
      changed = false;
      nodes.forEach((node) => {
        if (node.parentId && included.has(node.parentId) && !included.has(node.id)) {
          included.add(node.id);
          changed = true;
        }
      });
    }
    const selection = {
      nodes: nodes.filter((node) => included.has(node.id)),
      edges: edges.filter((edge) => included.has(edge.source) && included.has(edge.target)),
    };
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(new Blob([JSON.stringify(selection, null, 2)], { type: "application/json" }));
    anchor.download = `archboard-selection-${Date.now()}.json`;
    anchor.click();
    URL.revokeObjectURL(anchor.href);
    setContextMenu(null);
  };
  const changeLayerOrder = (ids: string[], mode: "front" | "back" | "forward" | "backward") => {
    const selectedIds = new Set(ids);
    if (!selectedIds.size) return;
    snapshot();
    setNodes((items) => {
      const zIndexes = items.map((item) => Number(item.zIndex ?? 0));
      const highest = Math.max(...zIndexes, 0),
        lowest = Math.min(...zIndexes, 0);
      return items.map((item) => {
        if (!selectedIds.has(item.id)) return item;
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
  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="document-title">
          <div className="document-name-group">
            {editingName ? (
              <input
                ref={documentTitleInputRef}
                className="document-title-input"
                value={nameDraft}
                onChange={(event) => setNameDraft(event.target.value)}
                onBlur={saveProjectName}
                onKeyDown={(event) => {
                  if (event.key === "Enter") saveProjectName();
                  if (event.key === "Escape") {
                    setNameDraft(project.name);
                    setEditingName(false);
                  }
                }}
              />
            ) : (
              <>
                <button
                  type="button"
                  className="document-name"
                  onClick={() => setEditingName(true)}
                  title="Rename project"
                >
                  {nameDraft}
                </button>
                <button
                  className="document-edit"
                  type="button"
                  onClick={() => setEditingName(true)}
                  title="Rename project"
                  aria-label="Rename project"
                >
                  <Pencil size={13} strokeWidth={2} />
                </button>
              </>
            )}
          </div>
        </div>
        <div className="top-actions">
          <button type="button" className="icon-button" onClick={goHome} title="Home">
            <Home size={17} />
          </button>
          <button type="button" className="icon-button" onClick={openImportDialog} title="Import JSON">
            <Upload size={17} />
          </button>
          <button
            type="button"
            className="icon-button"
            disabled={copyPngBusy || exportBusy}
            onClick={() => void copyPngToClipboard()}
            title={copyPngDone ? "Copied PNG to clipboard" : "Copy diagram as PNG to clipboard"}
            aria-label="Copy diagram as PNG to clipboard"
          >
            {copyPngDone ? <Check size={17} /> : <Copy size={17} />}
          </button>
          <div className="top-actions-separator" />
          <button
            type="button"
            className="presentation-button"
            onClick={() => window.open(`/present/${project.id}`, "_blank", "noopener,noreferrer")}
            title="Open presentation in a new tab"
          >
            <PresentationIcon size={15} />
            Present
          </button>
          <button
            type="button"
            className="quick-png-button"
            disabled={exportBusy}
            onClick={() => void exportImage("png", { dpi: 300, transparent: true })}
            title="Download a 300 DPI PNG with a transparent background"
          >
            <Download size={16} />
            Quick PNG
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => {
              setExportPreviewOpen(false);
              setExportPreviewZoom(100);
              setExportPreview("");
              setExportPreviewLoading(true);
              setExportPreviewFailed(false);
              setExportOpen(true);
            }}
          >
            <Download size={16} />
            Export &amp; Share
          </button>
        </div>
      </header>
      <div className="workspace">
        <aside className="left-panel" style={{ width: leftWidth, flexBasis: leftWidth }}>
          <div className="panel-tabs">
            <button type="button" className={leftTab === "shapes" ? "active" : ""} onClick={() => setLeftTab("shapes")}>
              Shapes
            </button>
            <button type="button" className={leftTab === "layers" ? "active" : ""} onClick={() => setLeftTab("layers")}>
              Layers
            </button>
            <button type="button" className={leftTab === "code" ? "active" : ""} onClick={() => setLeftTab("code")}>
              <FileJson size={13} /> Code
            </button>
          </div>
          {leftTab === "shapes" && (
            <>
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">Library</span>
                  <h2>Shapes</h2>
                </div>
              </div>
              <div className="shape-panel-scroll">
                <p className="panel-note">Drag onto the canvas or click to place.</p>
                <div className="shape-list">
                  {shapeOptions.map(([kind, label, Icon]) => (
                    <button
                      type="button"
                      key={kind}
                      className="shape-item"
                      draggable
                      onDragEnd={(e) => {
                        const rect = canvas.current?.getBoundingClientRect();
                        addShape(kind, {
                          x: e.clientX - (rect?.left ?? 0),
                          y: e.clientY - (rect?.top ?? 0),
                        });
                      }}
                      onClick={() => addShape(kind)}
                    >
                      <span className={`shape-icon ${kind}`}>
                        <Icon size={18} />
                      </span>
                      <span>{label}</span>
                      <Plus size={13} className="shape-plus" />
                    </button>
                  ))}
                </div>
                {sharedImageStale && (
                  <div className="share-stale-banner" role="status">
                    <strong>Shared image is stale.</strong>
                    <span>Your public image no longer matches this canvas.</span>
                    <button
                      type="button"
                      onClick={() => {
                        setExportOpen(true);
                        setExportTab("link");
                      }}
                    >
                      Publish updated image
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
          {leftTab === "code" && (
            <div className="code-panel">
              <div className="code-panel-head">
                <div>
                  <span className="eyebrow">Current file</span>
                  <strong>{codeFormat === "mermaid" ? "Mermaid Markdown" : "Diagram JSON"}</strong>
                </div>
                <div className="code-format-tabs" role="tablist" aria-label="Code format">
                  <button
                    type="button"
                    className={codeFormat === "json" ? "active" : ""}
                    onClick={() => {
                      setCodeFormat("json");
                      setCodeDraft(diagramJson());
                      setCodeError("");
                      setCodeCopied(false);
                    }}
                    role="tab"
                    aria-selected={codeFormat === "json"}
                  >
                    <FileJson size={13} /> JSON
                  </button>
                  <button
                    type="button"
                    className={codeFormat === "mermaid" ? "active" : ""}
                    onClick={() => {
                      setCodeFormat("mermaid");
                      setCodeDraft(mermaidDiagram());
                      setCodeError("");
                      setCodeCopied(false);
                    }}
                    role="tab"
                    aria-selected={codeFormat === "mermaid"}
                  >
                    ⌘ Mermaid
                  </button>
                </div>
                <div className="code-panel-actions">
                  <button
                    type="button"
                    className="quiet"
                    onClick={refreshCodeSource}
                    title={`Refresh ${codeFormat === "mermaid" ? "Mermaid" : "JSON"}`}
                  >
                    Refresh
                  </button>
                  <button
                    type="button"
                    className="quiet"
                    onClick={() => void copyCodeSource()}
                    title="Copy current code"
                  >
                    <Copy size={13} /> {codeCopied ? "Copied" : "Copy"}
                  </button>
                  {codeFormat === "mermaid" && (
                    <button type="button" className="quiet" onClick={downloadMermaidMarkdown} title="Download Markdown">
                      <Download size={13} /> .md
                    </button>
                  )}
                  <button
                    type="button"
                    className="quiet"
                    onClick={() => setCodeFullscreen(true)}
                    title="Open code in full screen"
                  >
                    <Maximize2 size={14} /> <span>Full screen</span>
                  </button>
                </div>
              </div>
              {!codeFullscreen && (
                <Suspense fallback={<div className="diagram-monaco-editor" />}>
                  <MonacoEditor
                    className="diagram-monaco-editor"
                    height="100%"
                    language={codeFormat === "mermaid" ? "markdown" : "json"}
                    theme="light"
                    value={codeFormat === "mermaid" ? mermaidDiagram() : codeDraft}
                    onMount={(editor) => {
                      codeEditorRef.current = editor;
                      setCodeEditorReady((value) => value + 1);
                    }}
                    onChange={(value) => {
                      if (codeFormat === "json") setCodeDraft(value ?? "");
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
              {codeFormat === "json" && (
                <button type="button" className="code-apply" onClick={() => applyDiagramJson(codeDraft)}>
                  <FileJson size={14} /> Apply JSON
                </button>
              )}
            </div>
          )}
          <div className="left-footer">
            <div className="hint">
              <Hand size={14} /> Space + drag to pan
            </div>
            <div className="hint">
              <MousePointer2 size={14} /> Shift + click to multi-select
            </div>
          </div>
          <div className="panel-resizer right-edge" onPointerDown={(event) => startPanelResize("left", event)} />
        </aside>
        <section className="canvas-shell">
          <div className="canvas-stage" ref={canvas}>
            {selectedLayoutNodes().length >= 2 && (
              <div className="selection-toolbar" role="toolbar" aria-label="Align selected shapes">
                <span className="selection-count">{selectedLayoutNodes().length} selected</span>
                <button type="button" onClick={() => alignSelected("left")} title="Align left">
                  <AlignLeft size={14} />
                </button>
                <button type="button" onClick={() => alignSelected("centerX")} title="Horizontal centers">
                  <AlignCenter size={14} />
                </button>
                <button type="button" onClick={() => alignSelected("right")} title="Align right">
                  <AlignRight size={14} />
                </button>
                <span className="selection-divider" />
                <button type="button" onClick={() => alignSelected("top")} title="Align top">
                  <AlignVerticalJustifyStart size={14} />
                </button>
                <button type="button" onClick={() => alignSelected("centerY")} title="Vertical centers">
                  <AlignVerticalJustifyCenter size={14} />
                </button>
                <button type="button" onClick={() => alignSelected("bottom")} title="Align bottom">
                  <AlignVerticalJustifyEnd size={14} />
                </button>
                <span className="selection-divider" />
                <button
                  type="button"
                  onClick={() => distributeSelected("horizontal")}
                  title="Distribute horizontal spacing"
                >
                  H Space
                </button>
                <button
                  type="button"
                  onClick={() => distributeSelected("vertical")}
                  title="Distribute vertical spacing"
                >
                  V Space
                </button>
                <button type="button" onClick={tidySelected} title="Tidy up selected shapes">
                  Tidy
                </button>
                <button type="button" onClick={autoLayoutSelected} title="Auto layout selected shapes">
                  Auto
                </button>
              </div>
            )}
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onlyRenderVisibleElements={false}
              onNodesChange={(changes) => {
                if (changes.some((c) => c.type === "position" && c.dragging === true)) snapshot();
                onNodesChange(changes);
              }}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onReconnect={onReconnect}
              edgesReconnectable
              reconnectRadius={24}
              onNodeDragStop={handleNodeDragStop}
              onNodeDoubleClick={(_, node) => setEditingNodeId(node.id)}
              onNodeContextMenu={(event, node) => {
                event.preventDefault();
                const selectedIds = nodes.filter((item) => item.selected).map((item) => item.id);
                const nodeIds = selectedIds.includes(node.id) ? selectedIds : [node.id];
                if (!selectedIds.includes(node.id)) selectSingleNode(node.id);
                setSelectedId(node.id);
                setContextMenu({ x: event.clientX, y: event.clientY, nodeId: node.id, nodeIds });
              }}
              onNodeClick={(event, n) => {
                setEditingNodeId(null);
                setContextMenu(null);
                if (event.ctrlKey || event.metaKey) {
                  setEdges((items) => items.map((item) => ({ ...item, selected: false })));
                  if (n.selected) {
                    if (selectedId === n.id) {
                      const fallback = nodes.find((item) => item.id !== n.id && item.selected);
                      setSelectedId(fallback?.id ?? "");
                    }
                  } else setSelectedId(n.id);
                  return;
                }
                setSelectedId(n.id);
                setNodes((items) => items.map((item) => ({ ...item, selected: item.id === n.id })));
                setEdges((items) => items.map((item) => ({ ...item, selected: false })));
              }}
              onEdgeClick={(_, e) => {
                setEditingNodeId(null);
                setSelectedId(e.id);
                setEdges((items) => items.map((item) => ({ ...item, selected: item.id === e.id })));
                setNodes((items) => items.map((item) => ({ ...item, selected: false })));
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
                if (!start || !canvas.current || !("clientX" in event)) return;
                const end = event as unknown as { clientX: number; clientY: number };
                const selection = {
                  left: Math.min(start.x, end.clientX),
                  right: Math.max(start.x, end.clientX),
                  top: Math.min(start.y, end.clientY),
                  bottom: Math.max(start.y, end.clientY),
                };
                if (selection.right - selection.left < 4 || selection.bottom - selection.top < 4) return;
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
                setSelectedId("");
                setContextMenu(null);
                setNodes((items) => items.map((item) => ({ ...item, selected: false })));
                setEdges((items) => items.map((item) => ({ ...item, selected: false })));
              }}
              panOnDrag={[1]}
              panActivationKeyCode="Space"
              zoomOnScroll={false}
              selectionOnDrag
              selectionMode={SelectionMode.Partial}
              multiSelectionKeyCode={["Control", "Meta"]}
              snapToGrid={snap}
              snapGrid={[16, 16]}
              fitView
              defaultEdgeOptions={{ type: "smart" }}
            >
              <Background gap={20} size={2} color={grid ? "#b8cbd0" : "transparent"} />
              <ReferenceImageLayer
                reference={referenceImage}
                visible={referenceVisible}
                onDimensions={(width, height) => {
                  if (referenceImage && (referenceImage.width !== width || referenceImage.height !== height))
                    setReferenceImage({ ...referenceImage, width, height });
                }}
              />
              <MiniMap nodeColor={(n) => (n.data as NodeData).fill} maskColor="rgba(248,250,252,.75)" />
              <Controls showInteractive={false} />
            </ReactFlow>
            {!rightPanelOpen && (
              <button
                className="panel-reopen"
                type="button"
                title="Show inspector"
                aria-label="Show inspector"
                onClick={() => setRightPanelOpen(true)}
              >
                <PanelRight size={17} />
              </button>
            )}
            {contextMenu && (
              <div className="shape-context-menu" style={{ left: contextMenu.x, top: contextMenu.y }}>
                <button type="button" onClick={() => showNodeInCode(contextMenu.nodeId)}>
                  <FileJson size={14} /> Show in Code Pane
                </button>
                {contextMenu.nodeIds.length === 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      selectSingleNode(contextMenu.nodeId);
                      setContextMenu(null);
                    }}
                  >
                    <PanelRight size={14} /> Edit Properties
                  </button>
                )}
                <button type="button" onClick={() => changeLayerOrder(contextMenu.nodeIds, "front")}>
                  <ChevronUp size={14} /> Bring to Front
                </button>
                <button type="button" onClick={() => changeLayerOrder(contextMenu.nodeIds, "back")}>
                  <ChevronDown size={14} /> Bring to Back
                </button>
                <button type="button" onClick={() => changeLayerOrder(contextMenu.nodeIds, "forward")}>
                  <ChevronUp size={14} /> Move Front
                </button>
                <button type="button" onClick={() => changeLayerOrder(contextMenu.nodeIds, "backward")}>
                  <ChevronDown size={14} /> Move Back
                </button>
                <button type="button" onClick={() => exportSelectedJson(contextMenu.nodeIds)}>
                  <Download size={14} /> Export Shape(s)
                </button>
              </div>
            )}
            <div className="canvas-history">
              <button type="button" onClick={undoDiagram} disabled={!state.past.length} title="Undo">
                <Undo2 size={15} />
              </button>
              <button type="button" onClick={redoDiagram} disabled={!state.future.length} title="Redo">
                <Redo2 size={15} />
              </button>
            </div>
          </div>
        </section>
        <aside
          className={`right-panel${rightPanelOpen ? "" : " is-collapsed"}${rightTab === "assistant" ? " assistant-mode" : ""}`}
          style={{ width: rightPanelOpen ? rightWidth : 0, flexBasis: rightPanelOpen ? rightWidth : 0 }}
        >
          <div className="right-panel-head">
            <div className="panel-mode-tabs" role="tablist" aria-label="Right panel">
              <button
                type="button"
                className={rightTab === "inspector" ? "active" : ""}
                role="tab"
                aria-selected={rightTab === "inspector"}
                onClick={() => setRightTab("inspector")}
              >
                Inspector
              </button>
              <button
                type="button"
                className={rightTab === "assistant" ? "active" : ""}
                role="tab"
                aria-selected={rightTab === "assistant"}
                onClick={() => {
                  setRightTab("assistant");
                  setRightPanelOpen(true);
                  setRightWidth((width) => Math.max(width, 360));
                  void assistant.initializeAssistant().catch(() => {});
                }}
              >
                <MessageCircle size={13} /> Assistant
              </button>
            </div>
            {rightTab === "assistant" && (
              <button
                type="button"
                className="assistant-gear"
                title="Assistant settings"
                aria-label="Open assistant settings in your profile"
                onClick={() => navigate("/profile#assistant-settings")}
              >
                <Settings2 size={16} />
              </button>
            )}
            <button
              className="panel-toggle"
              type="button"
              title="Hide inspector"
              aria-label="Hide inspector"
              onClick={() => setRightPanelOpen(false)}
            >
              <PanelRight size={17} />
            </button>
          </div>
          {rightTab === "assistant" ? (
            <section className="assistant-panel" aria-label="Diagram assistant">
              <AssistantPanel
                messages={assistant.chatMessages}
                busy={assistant.chatBusy}
                input={assistant.chatInput}
                attachments={assistant.chatAttachments}
                error={assistant.chatError}
                onInputChange={assistant.setChatInput}
                onAttachmentsChange={assistant.setChatAttachments}
                onSend={(text, attachments) => void assistant.sendChatMessage(text, attachments)}
                onStop={() =>
                  assistant.stopAssistantRequest("Stopped. Your prompt remains in the durable conversation.")
                }
              />
              <p className="assistant-footer-note">
                Enter to send · Shift+Enter for a new line · Images up to 8 MB, text files up to 1 MB
              </p>
            </section>
          ) : (
            <div className="inspector-pane">
              <div className="panel-heading">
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
              {selected || selectedEdge ? (
                <>
                  <div className="inspector-tabs">
                    {availableTabs.map((t) => (
                      <button
                        type="button"
                        className={activeTab === t ? "active" : ""}
                        key={t}
                        onClick={() => setTab(t)}
                      >
                        {selected?.data.kind === "line" && t === "connector" ? "Text" : t}
                      </button>
                    ))}
                  </div>
                  <div
                    className="inspector-scroll"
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
                        data={{
                          route: selected.data.lineRoute ?? "straight",
                          arrow: selected.data.lineArrow ?? "single",
                          stroke: selected.data.lineStroke ?? "#27576B",
                          width: selected.data.lineWidth ?? 1.5,
                          dashed: selected.data.lineDashed ?? false,
                          dash: selected.data.lineDash ?? 6,
                          gap: selected.data.lineGap ?? 5,
                          label: selected.data.label,
                          ...(selected.data.lineLabelDirection === undefined
                            ? {}
                            : { labelDirection: selected.data.lineLabelDirection }),
                          ...(selected.data.lineLabelHtml === undefined
                            ? {}
                            : { labelHtml: selected.data.lineLabelHtml }),
                          labelColor: selected.data.textColor,
                          labelFill: selected.data.fill,
                          labelBorder: selected.data.border,
                          labelBorderWidth: selected.data.borderWidth,
                          labelRadius: selected.data.radius,
                          labelPadding: selected.data.padding,
                          labelFontFamily: selected.data.fontFamily,
                          labelFontSize: selected.data.fontSize,
                          labelFontWeight: selected.data.fontWeight,
                          labelAlign: selected.data.align,
                        }}
                        update={(patch) =>
                          updateSelected({
                            ...(patch.route ? { lineRoute: patch.route } : {}),
                            ...(patch.arrow ? { lineArrow: patch.arrow } : {}),
                            ...(patch.stroke ? { lineStroke: patch.stroke } : {}),
                            ...(patch.width !== undefined ? { lineWidth: patch.width } : {}),
                            ...(patch.dashed !== undefined ? { lineDashed: patch.dashed } : {}),
                            ...(patch.dash !== undefined ? { lineDash: patch.dash } : {}),
                            ...(patch.gap !== undefined ? { lineGap: patch.gap } : {}),
                            ...(patch.label !== undefined ? { label: patch.label } : {}),
                            ...(patch.labelDirection ? { lineLabelDirection: patch.labelDirection } : {}),
                            ...(patch.labelHtml !== undefined ? { lineLabelHtml: patch.labelHtml } : {}),
                            ...(patch.labelColor ? { textColor: patch.labelColor } : {}),
                            ...(patch.labelFill ? { fill: patch.labelFill } : {}),
                            ...(patch.labelBorder ? { border: patch.labelBorder } : {}),
                            ...(patch.labelBorderWidth !== undefined ? { borderWidth: patch.labelBorderWidth } : {}),
                            ...(patch.labelRadius !== undefined ? { radius: patch.labelRadius } : {}),
                            ...(patch.labelPadding !== undefined ? { padding: patch.labelPadding } : {}),
                            ...(patch.labelFontFamily ? { fontFamily: patch.labelFontFamily } : {}),
                            ...(patch.labelFontSize !== undefined ? { fontSize: patch.labelFontSize } : {}),
                            ...(patch.labelFontWeight !== undefined ? { fontWeight: patch.labelFontWeight } : {}),
                            ...(patch.labelAlign ? { align: patch.labelAlign } : {}),
                          })
                        }
                        includeLabelColors={false}
                        includeRouting={false}
                      />
                    )}
                    {selectedEdge && activeTab === "connector" && (
                      <ConnectorPanel data={required(selectedEdge.data, "Missing edge data")} update={updateEdge} />
                    )}
                  </div>
                  <button
                    type="button"
                    className="delete-object"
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
                  </button>
                </>
              ) : (
                <div className="empty-inspector">
                  <Square size={24} />
                  <strong>Select an object</strong>
                  <span>Properties and styling controls will appear here.</span>
                </div>
              )}
            </div>
          )}
          <div className="panel-resizer left-edge" onPointerDown={(event) => startPanelResize("right", event)} />
        </aside>
      </div>
      {exportOpen && (
        <>
          <div className="export-backdrop">
            <section className="export-dialog" role="dialog" aria-modal="true" aria-labelledby="export-title">
              <div className="export-dialog-head">
                <div>
                  <span className="eyebrow">Canvas export</span>
                  <h2 id="export-title">Export &amp; Share</h2>
                </div>
                <button type="button" className="quiet" onClick={() => setExportOpen(false)}>
                  <X size={17} />
                </button>
              </div>
              <div className="export-tabs" role="tablist">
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
                    <div className="export-preview">
                      {exportPreviewLoading || (!exportPreview && !exportPreviewFailed) ? (
                        <div className="export-preview-loading" role="status" aria-live="polite">
                          <span className="export-preview-spinner" aria-hidden="true" />
                          <span>Rendering preview…</span>
                        </div>
                      ) : exportPreviewFailed ? (
                        <div className="export-preview-loading export-preview-failed">Preview unavailable</div>
                      ) : (
                        <>
                          <img src={exportPreview} alt="Diagram export preview" />
                          <button
                            className="export-preview-expand"
                            type="button"
                            title="View the full export image"
                            onClick={() => {
                              setExportPreviewZoom(100);
                              setExportPreviewOpen(true);
                            }}
                          >
                            <Maximize2 size={13} /> Full preview
                          </button>
                        </>
                      )}
                    </div>
                  )}
                  <div className="export-options">
                    <Field label="Format">
                      <select
                        value={exportFormat}
                        onChange={(e) => setExportFormat(e.target.value as typeof exportFormat)}
                      >
                        <option value="json">JSON</option>
                        <option value="png">PNG</option>
                        <option value="svg">SVG</option>
                        <option value="jpg">JPG</option>
                      </select>
                    </Field>
                    {(exportFormat === "png" || exportFormat === "jpg") && (
                      <Field label="DPI">
                        <select value={exportDpi} onChange={(e) => setExportDpi(+e.target.value)}>
                          <option value="96">96 DPI</option>
                          <option value="144">144 DPI</option>
                          <option value="192">192 DPI</option>
                          <option value="300">300 DPI</option>
                        </select>
                      </Field>
                    )}
                    {exportFormat === "jpg" && (
                      <Field label="Quality">
                        <input
                          type="range"
                          min="40"
                          max="100"
                          value={exportQuality}
                          onChange={(e) => setExportQuality(+e.target.value)}
                        />
                        <b>{exportQuality}%</b>
                      </Field>
                    )}
                    {exportFormat !== "json" && (
                      <div className="export-check-row">
                        {exportFormat !== "jpg" && (
                          <label className="export-check">
                            <input
                              type="checkbox"
                              checked={exportTransparent}
                              onChange={(e) => setExportTransparent(e.target.checked)}
                            />{" "}
                            Transparent background
                          </label>
                        )}
                        <label className="export-margin" title="Space around the diagram in the exported image">
                          <span>Margin</span>
                          <input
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
                  <div className="export-actions">
                    <button type="button" onClick={() => setExportOpen(false)}>
                      Cancel
                    </button>
                    <button type="button" className="primary" disabled={exportBusy} onClick={() => void exportImage()}>
                      <Download size={15} /> Download {exportFormat.toUpperCase()}
                    </button>
                  </div>
                </>
              ) : exportTab === "link" ? (
                <div className="share-panel">
                  <Field label="Image format">
                    <select
                      value={shareFormat}
                      disabled={shareLoading || Boolean(shareUrl) || shareBusy || shareDeleteBusy}
                      title={shareUrl ? "Delete the current public URL before changing format" : undefined}
                      onChange={(event) => {
                        setShareFormat(event.target.value as ShareFormat);
                        setShareUrl("");
                        setShareError("");
                      }}
                    >
                      <option value="png">PNG</option>
                      <option value="svg">SVG</option>
                    </select>
                  </Field>
                  <p className="helper">Create a public, read-only image URL for this project.</p>
                  {sharedImageStale && (
                    <div className="share-stale-banner share-dialog-stale" role="status">
                      <strong>Shared image is stale.</strong>
                      <span>Your public image no longer matches this canvas.</span>
                      <button
                        type="button"
                        disabled={shareBusy || shareDeleteBusy || exportBusy}
                        onClick={() => void publishShare()}
                      >
                        {shareBusy ? "Publishing…" : "Update public URL"}
                      </button>
                    </div>
                  )}
                  {shareUrl && (
                    <div className="share-url">
                      <code>
                        {window.location.origin}
                        {shareUrl}
                      </code>
                      <div className="share-url-actions">
                        <button
                          type="button"
                          onClick={() => void navigator.clipboard?.writeText(`${window.location.origin}${shareUrl}`)}
                        >
                          <Copy size={14} /> Copy public URL
                        </button>
                        <button
                          type="button"
                          className="share-delete-button"
                          disabled={shareBusy || shareDeleteBusy}
                          onClick={() => void stopSharing()}
                        >
                          {shareDeleteBusy ? "Stopping…" : "Delete public URL"}
                        </button>
                      </div>
                    </div>
                  )}
                  {shareError && <p className="code-error">{shareError}</p>}
                  <div className="export-actions">
                    <button type="button" onClick={() => setExportOpen(false)}>
                      Cancel
                    </button>
                    {shareLoading ? (
                      <span className="share-active-status" role="status">
                        Checking public URL…
                      </span>
                    ) : shareUrl ? (
                      sharedImageStale ? (
                        <button
                          type="button"
                          className="primary"
                          disabled={shareBusy || shareDeleteBusy || exportBusy}
                          onClick={() => void publishShare()}
                        >
                          {shareBusy ? "Publishing…" : "Update public URL"}
                        </button>
                      ) : (
                        <span className="share-active-status" role="status">
                          Public URL active
                        </span>
                      )
                    ) : (
                      <button
                        type="button"
                        className="primary"
                        disabled={shareBusy || shareDeleteBusy || exportBusy}
                        onClick={() => void publishShare()}
                      >
                        {shareBusy ? "Publishing…" : "Create public URL"}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="live-share-panel">
                  <p className="helper">
                    Embed this diagram in presentation mode anywhere with an iframe. The link always shows the latest
                    saved version and needs no account.
                  </p>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={liveShareEnabled}
                    aria-busy={liveShareBusy}
                    disabled={liveShareLoading || liveShareBusy}
                    className={`live-toggle${liveShareEnabled ? " is-on" : ""}`}
                    onClick={() => void updateLiveShare(!liveShareEnabled, liveShareTools)}
                  >
                    <span className="live-toggle-track" aria-hidden="true">
                      <span className="live-toggle-thumb" />
                    </span>
                    <span className="live-toggle-copy">
                      <strong>Public sharing</strong>
                      <small>Anyone with the link can open this diagram.</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={liveShareTools}
                    aria-busy={liveShareBusy}
                    disabled={liveShareLoading || liveShareBusy}
                    className={`live-toggle${liveShareTools ? " is-on" : ""}`}
                    onClick={() => void updateLiveShare(liveShareEnabled, !liveShareTools)}
                  >
                    <span className="live-toggle-track" aria-hidden="true">
                      <span className="live-toggle-thumb" />
                    </span>
                    <span className="live-toggle-copy">
                      <strong>Presentation tools</strong>
                      <small>Show the toolbar, laser pointer, and annotation tools.</small>
                    </span>
                  </button>
                  {liveShareError && <p className="code-error">{liveShareError}</p>}
                  {liveShareEnabled && liveShareUrl ? (
                    <>
                      <div className="live-share-url">
                        <span className="live-share-label">Public link</span>
                        <code>{liveShareUrl}</code>
                        <div className="live-share-url-actions">
                          <button type="button" onClick={() => void copyLiveShare(liveShareUrl, "link")}>
                            <Copy size={13} /> {liveShareCopied === "link" ? "Copied" : "Copy link"}
                          </button>
                          <button
                            type="button"
                            onClick={() => window.open(liveShareUrl, "_blank", "noopener,noreferrer")}
                          >
                            <PresentationIcon size={13} /> Open preview
                          </button>
                        </div>
                      </div>
                      <div className="live-share-code">
                        <div className="live-share-code-head">
                          <span>Iframe embed</span>
                          <button type="button" onClick={() => void copyLiveShare(liveShareIframe, "iframe")}>
                            <Copy size={12} /> {liveShareCopied === "iframe" ? "Copied" : "Copy code"}
                          </button>
                        </div>
                        <pre>
                          <code>{liveShareIframe}</code>
                        </pre>
                      </div>
                      <p className="helper">
                        Paste the snippet into any page.{" "}
                        {liveShareTools ? "Presentation tools are on." : "Presentation tools are hidden."}
                      </p>
                    </>
                  ) : (
                    <div className="live-share-off">
                      <Link2 size={16} />
                      <span>
                        {liveShareLoading
                          ? "Loading sharing settings…"
                          : "Turn on public sharing to generate a presentation link and iframe embed."}
                      </span>
                    </div>
                  )}
                  <div className="export-actions">
                    <button type="button" onClick={() => setExportOpen(false)}>
                      Close
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>
          {exportPreviewOpen && exportPreview && (
            <div className="export-preview-backdrop">
              <section
                className="export-preview-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="export-preview-title"
              >
                <header className="export-preview-dialog-head">
                  <div>
                    <span className="eyebrow">Full preview</span>
                    <h3 id="export-preview-title">Export image</h3>
                  </div>
                  <div className="export-preview-zoom" role="toolbar" aria-label="Preview zoom">
                    <button
                      type="button"
                      onClick={() => setExportPreviewZoom((value) => Math.max(25, value - 25))}
                      title="Zoom out"
                      aria-label="Zoom out"
                    >
                      <Minus size={14} />
                    </button>
                    <span>{exportPreviewZoom}%</span>
                    <button
                      type="button"
                      onClick={() => setExportPreviewZoom((value) => Math.min(400, value + 25))}
                      title="Zoom in"
                      aria-label="Zoom in"
                    >
                      <Plus size={14} />
                    </button>
                    <button type="button" onClick={() => setExportPreviewZoom(100)} title="Fit to width">
                      Fit
                    </button>
                    <button
                      className="quiet"
                      type="button"
                      onClick={() => setExportPreviewOpen(false)}
                      title="Close preview"
                      aria-label="Close preview"
                    >
                      <X size={16} />
                    </button>
                  </div>
                </header>
                <div className="export-preview-viewer">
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
        <div className="import-backdrop">
          <section className="import-dialog" role="dialog" aria-modal="true" aria-labelledby="import-title">
            <div className="import-dialog-head">
              <div>
                <span className="eyebrow">Diagram source</span>
                <h2 id="import-title">Import JSON</h2>
              </div>
              <button type="button" className="quiet" onClick={() => setImportOpen(false)}>
                <X size={17} />
              </button>
            </div>
            <p className="helper">
              Paste an Archboard diagram object or choose a `.json` file. It must contain `nodes` and `edges` arrays.
            </p>
            <label
              className={`import-drop-zone${importDragActive ? " is-dragging" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                setImportDragActive(true);
              }}
              onDragLeave={() => setImportDragActive(false)}
              onDrop={(event) => {
                event.preventDefault();
                setImportDragActive(false);
                const file = event.dataTransfer.files[0];
                if (file) readImportFile(file);
              }}
            >
              <Upload size={22} />
              <strong>{importFileName || "Drop a JSON file here"}</strong>
              <span>{importFileName ? "File loaded into the code preview" : "or click to browse for a JSON file"}</span>
              <input
                className="import-file-input"
                type="file"
                accept=".json,application/json"
                onChange={(event) => event.target.files?.[0] && readImportFile(event.target.files[0])}
              />
            </label>
            <textarea
              className="diagram-code-editor import-editor"
              value={importDraft}
              onChange={(event) => setImportDraft(event.target.value)}
              spellCheck={false}
              aria-label="Import diagram JSON"
            />
            {importError && <p className="code-error">{importError}</p>}
            <div className="import-actions">
              <button type="button" onClick={() => setImportOpen(false)}>
                Cancel
              </button>
              <button type="button" className="primary" onClick={() => applyDiagramJson(importDraft, true)}>
                <Upload size={15} /> Upload JSON
              </button>
            </div>
          </section>
        </div>
      )}
      {codeFullscreen && (
        <div className="code-fullscreen-backdrop">
          <section className="code-fullscreen" role="dialog" aria-modal="true" aria-labelledby="fullscreen-code-title">
            <header className="code-fullscreen-head">
              <div>
                <span className="eyebrow">Editable source</span>
                <h2 id="fullscreen-code-title">{codeFormat === "mermaid" ? "Mermaid Markdown" : "Diagram JSON"}</h2>
              </div>
              <div className="code-format-tabs" role="tablist" aria-label="Full screen code format">
                <button
                  type="button"
                  className={codeFormat === "json" ? "active" : ""}
                  onClick={() => {
                    setCodeFormat("json");
                    setCodeDraft(diagramJson());
                    setCodeError("");
                  }}
                >
                  <FileJson size={13} /> JSON
                </button>
                <button
                  type="button"
                  className={codeFormat === "mermaid" ? "active" : ""}
                  onClick={() => {
                    setCodeFormat("mermaid");
                    setCodeDraft(mermaidDiagram());
                    setCodeError("");
                  }}
                >
                  ⌘ Mermaid
                </button>
              </div>
              <div className="code-panel-actions">
                <button type="button" className="quiet" onClick={refreshCodeSource}>
                  Refresh
                </button>
                <button type="button" className="quiet" onClick={() => void copyCodeSource()}>
                  <Copy size={13} /> {codeCopied ? "Copied" : "Copy"}
                </button>
                {codeFormat === "mermaid" && (
                  <button type="button" className="quiet" onClick={downloadMermaidMarkdown}>
                    <Download size={13} /> .md
                  </button>
                )}
                <button
                  type="button"
                  className="quiet"
                  onClick={() => setCodeFullscreen(false)}
                  title="Close full screen"
                >
                  <X size={16} /> Close
                </button>
              </div>
            </header>
            <div className="code-fullscreen-editor">
              <Suspense fallback={<div className="code-fullscreen-editor" />}>
                <MonacoEditor
                  height="100%"
                  language={codeFormat === "mermaid" ? "markdown" : "json"}
                  theme="light"
                  value={codeFormat === "mermaid" ? mermaidDiagram() : codeDraft}
                  onMount={(editor) => {
                    codeEditorRef.current = editor;
                    setCodeEditorReady((value) => value + 1);
                  }}
                  onChange={(value) => {
                    if (codeFormat === "json") setCodeDraft(value ?? "");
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
            <footer className="code-fullscreen-actions">
              <button type="button" onClick={() => setCodeFullscreen(false)}>
                Close
              </button>
              {codeFormat === "json" ? (
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    applyDiagramJson(codeDraft);
                    setCodeFullscreen(false);
                  }}
                >
                  <FileJson size={14} /> Apply JSON
                </button>
              ) : (
                <button type="button" className="primary" onClick={downloadMermaidMarkdown}>
                  <Download size={14} /> Download Markdown
                </button>
              )}
            </footer>
          </section>
        </div>
      )}
      {exportBusy && (
        <div className="export-busy" role="status" aria-live="polite">
          <div className="export-busy-card">
            <span className="export-spinner" />
            <strong>Exporting image</strong>
            <span>Rendering your diagram...</span>
          </div>
        </div>
      )}
    </main>
  );
}
