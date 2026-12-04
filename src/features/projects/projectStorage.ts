import type { Edge, Node } from "@xyflow/react";
import md5 from "md5";
import { create } from "zustand";
import type { ChatPart } from "../assistant/AssistantChat";
import { deflateCompress, deflateDecompress } from "../diagram/compression";
import type { DiagramState } from "../diagram/editorModel";
import {
  initialEdges,
  initialNodes,
  normalizeDiagramEdges,
  normalizeDiagramNodes,
  normalizeLoadedNodes,
} from "../diagram/editorModel";
import { huffmanDecompress } from "../diagram/huffman";
import type { EdgeData, NodeData, Project } from "../diagram/types";
import type { RemoteProject } from "./project-api";
import type {
  ActiveProjectRecord,
  LegacyProjectSummary,
  ProjectSummary,
  WorkspaceFolder,
  WorkspaceState,
} from "./types";

export type AssistantRenderOptions = {
  width?: number;
  height?: number;
  scale?: number;
  originX?: number;
  originY?: number;
};

export function loadSavedDiagram() {
  try {
    const saved = JSON.parse(localStorage.getItem(scopedStorageKey(legacyDiagramKey)) || "null");
    if (!saved?.nodes || !saved?.edges) return { nodes: initialNodes, edges: initialEdges };
    return {
      nodes: normalizeLoadedNodes(normalizeDiagramNodes(saved.nodes)),
      edges: normalizeDiagramEdges(saved.edges),
    };
  } catch {
    return { nodes: initialNodes, edges: initialEdges };
  }
}
export const projectsKey = "archboard-projects";
export const workspacesKey = "archboard-workspaces";
export const activeProjectKey = "archboard-active-project";
export const legacyDiagramKey = "archboard-diagram";
export const seedVersionKey = "archboard-seed-version";
let projectStorageScope = "anonymous";
export function setProjectStorageScope(userId: string | null) {
  projectStorageScope = userId ? md5(userId) : "anonymous";
}
export function scopedStorageKey(key: string) {
  return `${key}:${projectStorageScope}`;
}
export function clearProjectStorage(userId: string | null) {
  if (!userId) return;
  const scope = md5(userId);
  [projectsKey, workspacesKey, activeProjectKey, legacyDiagramKey, seedVersionKey].forEach((key) => {
    localStorage.removeItem(`${key}:${scope}`);
  });
  clearLegacySharedProjectStorage();
  localStorage.removeItem(`archboard-migrated-user:${userId}`);
}
export function clearLegacySharedProjectStorage() {
  [projectsKey, workspacesKey, activeProjectKey, legacyDiagramKey, seedVersionKey].forEach((key) => {
    localStorage.removeItem(key);
  });
}
export type ExportFormat = "png" | "svg" | "jpg" | "json";
export type ExportSettings = {
  format: ExportFormat;
  transparent: boolean;
  quality: number;
  dpi: number;
  margin: number;
};
export function escapeHtmlAttribute(value: string) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
export const exportSettingsKey = "archboard-export-settings";
const defaultExportSettings: ExportSettings = { format: "png", transparent: false, quality: 90, dpi: 144, margin: 40 };
export const clampExportMargin = (value: number) => Math.max(0, Math.min(400, Math.round(value)));
export function readExportSettings(): ExportSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(exportSettingsKey) || "null") as Partial<ExportSettings> | null;
    const format = saved?.format;
    const quality = Number(saved?.quality),
      dpi = Number(saved?.dpi),
      margin = Number(saved?.margin);
    return {
      format:
        format === "png" || format === "svg" || format === "jpg" || format === "json"
          ? format
          : defaultExportSettings.format,
      transparent: typeof saved?.transparent === "boolean" ? saved.transparent : defaultExportSettings.transparent,
      quality: Number.isFinite(quality) ? Math.max(40, Math.min(100, quality)) : defaultExportSettings.quality,
      dpi: [96, 144, 192, 300].includes(dpi) ? dpi : defaultExportSettings.dpi,
      margin: Number.isFinite(margin) ? clampExportMargin(margin) : defaultExportSettings.margin,
    };
  } catch {
    return defaultExportSettings;
  }
}
export async function downloadSkillFile() {
  const response = await fetch("/SKILL.md");
  const content = response.ok
    ? await response.text()
    : "Use Archboard's nodes and edges JSON format to draft an importable architecture diagram.";
  const href = URL.createObjectURL(new Blob([content], { type: "text/markdown" }));
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = "SKILL.md";
  anchor.click();
  URL.revokeObjectURL(href);
}
export const inspectorTabKey = "archboard-inspector-tab";
export type AssistantProvider = "openai";
export const defaultAssistantModel = "gpt-4o-mini";
export function assistantTextParts(text: string): ChatPart[] {
  const blocks = text.split(/\n\[Attached file: ([^\]]+)\]\n/);
  if (blocks.length === 1) return text ? [{ type: "text", text }] : [];
  const parts: ChatPart[] = [];
  if (blocks[0]) parts.push({ type: "text", text: blocks[0].replace(/\n+$/, "") });
  for (let index = 1; index + 1 < blocks.length; index += 2) {
    const name = blocks[index];
    const content = blocks[index + 1];
    if (name === undefined || content === undefined) continue;
    const [fileText = ""] = content.split(/\n\[End attached file\]/);
    parts.push({
      type: "file",
      name,
      mimeType: "text/plain",
      size: new TextEncoder().encode(fileText).length,
    });
  }
  return parts;
}
export function assistantContentParts(content: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(content))
    return content.filter((part): part is Record<string, unknown> => Boolean(part && typeof part === "object"));
  return content && typeof content === "object" ? [content as Record<string, unknown>] : [];
}
export const inspectorScrollKey = "archboard-inspector-scroll";
export type InspectorTab = "text" | "appearance" | "themes" | "connector";
const inspectorTabValues: InspectorTab[] = ["text", "appearance", "themes", "connector"];
function isInspectorTab(value: unknown): value is InspectorTab {
  return value === "text" || value === "appearance" || value === "themes" || value === "connector";
}
export function readInspectorTab(): InspectorTab {
  try {
    const saved = localStorage.getItem(inspectorTabKey);
    return isInspectorTab(saved) ? saved : "text";
  } catch {
    return "text";
  }
}
export function writeInspectorTab(tab: InspectorTab) {
  try {
    localStorage.setItem(inspectorTabKey, tab);
  } catch {
    /* Ignore unavailable storage. */
  }
}
export type InspectorScrollPositions = Partial<Record<InspectorTab, number>>;
export function readInspectorScrollPositions(): InspectorScrollPositions {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(inspectorScrollKey) || "null");
    if (!saved || typeof saved !== "object") return {};
    const positions: InspectorScrollPositions = {};
    for (const tab of inspectorTabValues) {
      const value = Number((saved as Record<string, unknown>)[tab]);
      if (Number.isFinite(value) && value >= 0) positions[tab] = value;
    }
    return positions;
  } catch {
    return {};
  }
}
export function writeInspectorScrollPositions(positions: InspectorScrollPositions) {
  try {
    localStorage.setItem(inspectorScrollKey, JSON.stringify(positions));
  } catch {
    /* Ignore unavailable storage. */
  }
}
export function hasSummaryMetadata(value: Partial<ProjectSummary>): boolean {
  return (
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.createdAt === "number" &&
    typeof value.updatedAt === "number" &&
    typeof value.nodeCount === "number"
  );
}
export function isProjectSummary(value: unknown): value is ProjectSummary {
  if (!value || typeof value !== "object") return false;
  const project = value as Partial<ProjectSummary>,
    compression = project.compression;
  return (
    hasSummaryMetadata(project) &&
    !!compression &&
    compression.codec === "deflate" &&
    typeof compression.data === "string" &&
    typeof compression.originalSize === "number"
  );
}
export function isLegacyProjectSummary(value: unknown): value is LegacyProjectSummary {
  if (!value || typeof value !== "object") return false;
  const project = value as Partial<LegacyProjectSummary>,
    huffman = project.huffman;
  return (
    hasSummaryMetadata(project) &&
    !!huffman &&
    typeof huffman.tree === "string" &&
    typeof huffman.data === "string" &&
    typeof huffman.bitLength === "number" &&
    typeof huffman.originalSize === "number"
  );
}
export function isLegacyProject(value: unknown): value is Project {
  if (!value || typeof value !== "object") return false;
  const project = value as Partial<Project>;
  return (
    typeof project.id === "string" &&
    typeof project.name === "string" &&
    typeof project.createdAt === "number" &&
    typeof project.updatedAt === "number" &&
    Array.isArray(project.nodes) &&
    Array.isArray(project.edges)
  );
}
export function compressProject(project: Project): ProjectSummary {
  return {
    id: project.id,
    name: project.name,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    ...(project.presentation === undefined ? {} : { presentation: project.presentation }),
    nodeCount: project.nodes.length,
    compression: deflateCompress(JSON.stringify({ nodes: project.nodes, edges: project.edges })),
  };
}
export function remoteProjectSummary(project: RemoteProject): ProjectSummary {
  return {
    id: project.id,
    name: project.name,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    ...(project.presentation === undefined ? {} : { presentation: project.presentation }),
    nodeCount: project.nodeCount,
    compression: project.compression,
  };
}
export function migrateLegacySummary(summary: LegacyProjectSummary): ProjectSummary | null {
  try {
    return {
      id: summary.id,
      name: summary.name,
      createdAt: summary.createdAt,
      updatedAt: summary.updatedAt,
      ...(summary.presentation === undefined ? {} : { presentation: summary.presentation }),
      nodeCount: summary.nodeCount,
      compression: deflateCompress(huffmanDecompress(summary.huffman)),
    };
  } catch {
    return null;
  }
}
export function writeProjectSummaries(projects: ProjectSummary[]) {
  localStorage.setItem(scopedStorageKey(projectsKey), JSON.stringify(projects));
}
export function readProjectSummaries(createDefault = false): ProjectSummary[] {
  let saved: unknown = null;
  try {
    saved = JSON.parse(localStorage.getItem(scopedStorageKey(projectsKey)) || "null");
  } catch {
    /* Recover from the legacy project data below. */
  }
  if (Array.isArray(saved)) {
    const summaries: ProjectSummary[] = [];
    let changed = false;
    for (const item of saved) {
      if (isProjectSummary(item)) summaries.push(item);
      else if (isLegacyProjectSummary(item)) {
        const migrated = migrateLegacySummary(item);
        if (migrated) summaries.push(migrated);
        changed = true;
      } else if (isLegacyProject(item)) {
        summaries.push(compressProject(item));
        changed = true;
      } else changed = true;
    }
    if (changed) writeProjectSummaries(summaries);
    localStorage.removeItem(scopedStorageKey(legacyDiagramKey));
    return summaries;
  }
  if (!createDefault && !localStorage.getItem(scopedStorageKey(legacyDiagramKey))) return [];
  const diagram = loadSavedDiagram(),
    now = Date.now();
  const project: Project = {
    id: `project-${now}`,
    name: sampleProjectName,
    ...diagram,
    createdAt: now,
    updatedAt: now,
  };
  const summaries = [compressProject(project)];
  writeProjectSummaries(summaries);
  localStorage.removeItem(scopedStorageKey(legacyDiagramKey));
  return summaries;
}
export function readActiveProject(): ActiveProjectRecord | null {
  try {
    const saved = JSON.parse(
      localStorage.getItem(scopedStorageKey(activeProjectKey)) || "null",
    ) as ActiveProjectRecord | null;
    if (
      saved?.project &&
      typeof saved.project.id === "string" &&
      Array.isArray(saved.project.nodes) &&
      Array.isArray(saved.project.edges)
    )
      return saved;
  } catch {
    /* Treat invalid active data as absent. */
  }
  return null;
}
export function writeActiveProject(project: Project) {
  localStorage.setItem(
    scopedStorageKey(activeProjectKey),
    JSON.stringify({ project, savedAt: Date.now() } satisfies ActiveProjectRecord),
  );
}
export function clearActiveProject() {
  localStorage.removeItem(scopedStorageKey(activeProjectKey));
}
export function decompressProject(summary: ProjectSummary): Project | null {
  try {
    const diagram = JSON.parse(deflateDecompress(summary.compression)) as { nodes?: unknown[]; edges?: unknown[] };
    if (!Array.isArray(diagram.nodes) || !Array.isArray(diagram.edges)) return null;
    return {
      id: summary.id,
      name: summary.name,
      createdAt: summary.createdAt,
      updatedAt: summary.updatedAt,
      ...(summary.presentation === undefined ? {} : { presentation: summary.presentation }),
      nodes: normalizeLoadedNodes(normalizeDiagramNodes(diagram.nodes)),
      edges: normalizeDiagramEdges(diagram.edges),
    };
  } catch {
    return null;
  }
}
export const sampleProjectName = "Client-Server Architecture";
/** True for starter diagrams from earlier releases that the user never rearranged. */
/** Swaps untouched starter diagrams from earlier releases for the current sample, so existing installs see it too. */
export function readProject(id: string): Project | null {
  const active = readActiveProject();
  if (active?.project.id === id) return active.project;
  const summary = readProjectSummaries(false).find((project) => project.id === id);
  return summary ? decompressProject(summary) : null;
}
export function openProject(id: string): Project | null {
  const active = readActiveProject();
  if (active && active.project.id !== id) closeActiveProject();
  const project = readProject(id);
  if (project) writeActiveProject(project);
  return project;
}
export function closeActiveProject() {
  const active = readActiveProject();
  if (!active) return;
  const summaries = readProjectSummaries(false);
  const summary = compressProject(active.project);
  const index = summaries.findIndex((project) => project.id === active.project.id);
  if (index >= 0) summaries[index] = summary;
  else summaries.unshift(summary);
  writeProjectSummaries(summaries);
  clearActiveProject();
}
export function saveActiveDiagram(id: string, nodes: Node<NodeData>[], edges: Edge<EdgeData>[]) {
  const active = readActiveProject();
  if (!active || active.project.id !== id) return;
  writeActiveProject({ ...active.project, nodes, edges, updatedAt: Date.now() });
}
export function storeProjectRecords(projects: Project[]) {
  if (!projects.length) return;
  writeProjectSummaries([...projects.map(compressProject), ...readProjectSummaries(false)]);
}
export function createProjectRecord() {
  const now = Date.now();
  const project: Project = {
    id: `project-${now}`,
    name: "Untitled architecture",
    nodes: [],
    edges: [],
    createdAt: now,
    updatedAt: now,
  };
  storeProjectRecords([project]);
  return project.id;
}
export function duplicateProjectRecord(id: string) {
  const source = readProject(id);
  if (!source) return null;
  const now = Date.now();
  const copy: Project = {
    ...source,
    id: `project-${now}`,
    name: `${source.name} copy`,
    createdAt: now,
    updatedAt: now,
    nodes: source.nodes.map((node) => ({ ...node, id: `${node.id}-${now}`, selected: false })),
    edges: source.edges.map((edge) => ({
      ...edge,
      id: `${edge.id}-${now}`,
      source: `${edge.source}-${now}`,
      target: `${edge.target}-${now}`,
      selected: false,
    })),
  };
  storeProjectRecords([copy]);
  const folderId = readWorkspaces().membership[id];
  if (folderId) moveProjectsToWorkspace([copy.id], folderId);
  return copy.id;
}
export function renameProjectRecord(id: string, name: string) {
  const now = Date.now();
  const active = readActiveProject();
  if (active?.project.id === id) writeActiveProject({ ...active.project, name, updatedAt: now });
  const summaries = readProjectSummaries(false);
  const index = summaries.findIndex((project) => project.id === id);
  const summary = summaries[index];
  if (summary) {
    summaries[index] = { ...summary, name, updatedAt: now };
    writeProjectSummaries(summaries);
  }
}
export function deleteProjectRecords(ids: string[]) {
  const deleted = new Set(ids);
  writeProjectSummaries(readProjectSummaries(false).filter((project) => !deleted.has(project.id)));
  const active = readActiveProject();
  if (active && deleted.has(active.project.id)) clearActiveProject();
  const workspaces = readWorkspaces();
  const membership = Object.fromEntries(
    Object.entries(workspaces.membership).filter(([projectId]) => !deleted.has(projectId)),
  );
  writeWorkspaces({ ...workspaces, membership });
}
export function isWorkspaceFolder(value: unknown): value is WorkspaceFolder {
  if (!value || typeof value !== "object") return false;
  const folder = value as Partial<WorkspaceFolder>;
  return typeof folder.id === "string" && typeof folder.name === "string" && typeof folder.createdAt === "number";
}
export function readWorkspaces(): WorkspaceState {
  let saved: unknown = null;
  try {
    saved = JSON.parse(localStorage.getItem(scopedStorageKey(workspacesKey)) || "null");
  } catch {
    /* Treat invalid workspace data as absent. */
  }
  if (!saved || typeof saved !== "object") return { folders: [], membership: {} };
  const folders = Array.isArray((saved as WorkspaceState).folders)
    ? (saved as WorkspaceState).folders.filter(isWorkspaceFolder)
    : [];
  const ids = new Set(folders.map((folder) => folder.id));
  const membership: Record<string, string> = {};
  const stored = (saved as WorkspaceState).membership;
  if (stored && typeof stored === "object") {
    for (const [projectId, folderId] of Object.entries(stored)) {
      if (typeof folderId === "string" && ids.has(folderId)) membership[projectId] = folderId;
    }
  }
  return { folders, membership };
}
export function writeWorkspaces(state: WorkspaceState) {
  localStorage.setItem(scopedStorageKey(workspacesKey), JSON.stringify(state));
}
export function createWorkspaceRecord(name: string) {
  const state = readWorkspaces();
  const folder: WorkspaceFolder = { id: `workspace-${Date.now()}`, name, createdAt: Date.now() };
  writeWorkspaces({ ...state, folders: [...state.folders, folder] });
  return folder.id;
}
export function renameWorkspaceRecord(id: string, name: string) {
  const state = readWorkspaces();
  writeWorkspaces({
    ...state,
    folders: state.folders.map((folder) => (folder.id === id ? { ...folder, name } : folder)),
  });
}
export function deleteWorkspaceRecord(id: string) {
  const state = readWorkspaces();
  const membership = Object.fromEntries(Object.entries(state.membership).filter(([, folderId]) => folderId !== id));
  writeWorkspaces({ folders: state.folders.filter((folder) => folder.id !== id), membership });
}
export function moveProjectsToWorkspace(projectIds: string[], folderId: string | null) {
  if (!projectIds.length) return;
  const state = readWorkspaces();
  const membership = { ...state.membership };
  for (const projectId of projectIds) {
    if (folderId) membership[projectId] = folderId;
    else delete membership[projectId];
  }
  writeWorkspaces({ ...state, membership });
}
export function projectRouteHash(projectId: string) {
  const clean = projectId.trim();
  const prefix = clean.slice(0, 3);
  const suffix = clean.slice(-3);
  return `${prefix}-${md5(clean)}-${suffix}`;
}
export function findProjectIdByRouteHash(routeHash: string) {
  return readProjectSummaries(false).find((summary) => projectRouteHash(summary.id) === routeHash)?.id ?? null;
}
export function navigate(path: string) {
  window.history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
export function decodeViewPayload(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
}
export function projectFromViewPayload(payload: unknown, id: string): Project | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as { name?: unknown; presentation?: unknown; nodes?: unknown; edges?: unknown };
  if (!Array.isArray(record.nodes) || !Array.isArray(record.edges)) return null;
  const nodes = normalizeLoadedNodes(normalizeDiagramNodes(record.nodes));
  const edges = normalizeDiagramEdges(
    record.edges.map((edge, index) =>
      edge && typeof edge === "object" && typeof (edge as { id?: unknown }).id !== "string"
        ? { ...edge, id: `view-edge-${index}` }
        : edge,
    ),
  );
  const name = typeof record.name === "string" && record.name.trim() ? record.name.trim() : "Uploaded architecture";
  return {
    id,
    name,
    presentation: record.presentation === true,
    nodes,
    edges,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}
export function readViewProject(hash: string): Project | null {
  const encoded = new URLSearchParams(hash.replace(/^#/, "")).get("data");
  if (!encoded) return null;
  try {
    return projectFromViewPayload(decodeViewPayload(encoded), "view-archboard-dig");
  } catch {
    return null;
  }
}

export const useDiagram = create<DiagramState>((set, get) => ({
  nodes: loadSavedDiagram().nodes,
  edges: loadSavedDiagram().edges,
  referenceImage: null,
  editingNodeId: null,
  past: [],
  future: [],
  snapshot: () => {
    const s = get();
    set({
      past: [...s.past.slice(-30), { nodes: s.nodes, edges: s.edges, referenceImage: s.referenceImage }],
      future: [],
    });
  },
  setDiagram: (nodes, edges) => set({ nodes, edges }),
  setReferenceImage: (referenceImage) => set({ referenceImage }),
  setEditingNodeId: (editingNodeId) => set({ editingNodeId }),
  undo: () => {
    const s = get();
    const previous = s.past.at(-1);
    if (!previous) return null;
    set({
      nodes: previous.nodes,
      edges: previous.edges,
      referenceImage: previous.referenceImage ?? null,
      past: s.past.slice(0, -1),
      future: [{ nodes: s.nodes, edges: s.edges, referenceImage: s.referenceImage }, ...s.future],
    });
    return previous;
  },
  redo: () => {
    const s = get();
    const next = s.future[0];
    if (!next) return null;
    set({
      nodes: next.nodes,
      edges: next.edges,
      referenceImage: next.referenceImage ?? null,
      future: s.future.slice(1),
      past: [...s.past, { nodes: s.nodes, edges: s.edges, referenceImage: s.referenceImage }],
    });
    return next;
  },
}));
