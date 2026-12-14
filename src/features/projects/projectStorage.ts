import type { Edge, Node } from "@xyflow/react";
import md5 from "md5";
import { z } from "zod";
import { create } from "zustand";

import type { Metadata } from "../../lib/validation";
import { isRecord, metadataSchema } from "../../lib/validation";
import type { ChatPart } from "../assistant/AssistantChat";
import { deflateCompress, deflateDecompress } from "../diagram/compression";
import type { DiagramState } from "../diagram/editorModel";
import {
  initialEdges,
  initialNodes,
  normalizeDiagramEdges,
  normalizeDiagramNodes,
  normalizeLoadedNodes,
  normalizeNodeDimensions,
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
    const saved: unknown = JSON.parse(localStorage.getItem(scopedStorageKey(legacyDiagramKey)) || "null");
    if (!isRecord(saved) || !Array.isArray(saved.nodes) || !Array.isArray(saved.edges)) {
      return { nodes: initialNodes, edges: initialEdges };
    }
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
  if (!userId) {
    return;
  }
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
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
export const exportSettingsKey = "archboard-export-settings";
const defaultExportSettings: ExportSettings = { format: "png", transparent: false, quality: 90, dpi: 144, margin: 40 };
export const clampExportMargin = (value: number) => Math.max(0, Math.min(400, Math.round(value)));
export function readExportSettings(): ExportSettings {
  try {
    const saved = metadataSchema.nullable().parse(JSON.parse(localStorage.getItem(exportSettingsKey) || "null"));
    const format = saved?.format;
    const quality = Number(saved?.quality);
    const dpi = Number(saved?.dpi);
    const margin = Number(saved?.margin);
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
  let content = "Use Archboard's nodes and edges JSON format to draft an importable architecture diagram.";
  try {
    const response = await fetch("/SKILL.md");
    if (response.ok) {
      content = await response.text();
    }
  } catch {
    /* Keep a useful skill download available when the hosted file cannot be fetched. */
  }
  const href = URL.createObjectURL(new Blob([content], { type: "text/markdown" }));
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = "SKILL.md";
  anchor.click();
  URL.revokeObjectURL(href);
}
export const inspectorTabKey = "archboard-inspector-tab";
export type AssistantProvider = "openai" | "anthropic" | `custom-${string}`;
export const defaultAssistantModel = "gpt-4o-mini";
export function assistantTextParts(text: string): Array<ChatPart> {
  const blocks = text.split(/\n\[Attached file: ([^\]]+)\]\n/);
  if (blocks.length === 1) {
    return text ? [{ type: "text", text }] : [];
  }
  const parts: Array<ChatPart> = [];
  if (blocks[0]) {
    parts.push({ type: "text", text: blocks[0].replace(/\n+$/, "") });
  }
  for (let index = 1; index + 1 < blocks.length; index += 2) {
    const name = blocks[index];
    const content = blocks[index + 1];
    if (name === undefined || content === undefined) {
      continue;
    }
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
export function assistantContentParts(content: unknown): Array<Metadata> {
  if (Array.isArray(content)) {
    return content.filter((part): part is Metadata => Boolean(part && typeof part === "object"));
  }
  return isRecord(content) ? [content] : [];
}
export const inspectorScrollKey = "archboard-inspector-scroll";
export type InspectorTab = "text" | "appearance" | "themes" | "connector";
const inspectorTabValues: Array<InspectorTab> = ["text", "appearance", "themes", "connector"];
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
    if (!isRecord(saved)) {
      return {};
    }
    const positions: InspectorScrollPositions = {};
    for (const tab of inspectorTabValues) {
      const value = Number(saved[tab]);
      if (Number.isFinite(value) && value >= 0) {
        positions[tab] = value;
      }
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
export function hasSummaryMetadata(value: Metadata): boolean {
  return (
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.createdAt === "number" &&
    typeof value.updatedAt === "number" &&
    typeof value.nodeCount === "number"
  );
}
export function isProjectSummary(value: unknown): value is ProjectSummary {
  if (!isRecord(value)) {
    return false;
  }
  const project = value;
  const compression = project.compression;
  return (
    hasSummaryMetadata(project) &&
    isRecord(compression) &&
    compression.codec === "deflate" &&
    typeof compression.data === "string" &&
    typeof compression.originalSize === "number"
  );
}
export function isLegacyProjectSummary(value: unknown): value is LegacyProjectSummary {
  if (!isRecord(value)) {
    return false;
  }
  const project = value;
  const huffman = project.huffman;
  return (
    hasSummaryMetadata(project) &&
    isRecord(huffman) &&
    typeof huffman.tree === "string" &&
    typeof huffman.data === "string" &&
    typeof huffman.bitLength === "number" &&
    typeof huffman.originalSize === "number"
  );
}
export function isLegacyProject(value: unknown): value is Project {
  if (!isRecord(value)) {
    return false;
  }
  const project = value;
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
  const result: ProjectSummary = {
    id: project.id,
    name: project.name,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    nodeCount: project.nodes.length,
    compression: deflateCompress(JSON.stringify({ nodes: project.nodes, edges: project.edges })),
  };
  if (project.presentation !== undefined) {
    result.presentation = project.presentation;
  }
  return result;
}
export function remoteProjectSummary(project: RemoteProject): ProjectSummary {
  const result: ProjectSummary = {
    id: project.id,
    name: project.name,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    nodeCount: project.nodeCount,
    compression: project.compression,
  };
  if (project.presentation !== undefined) {
    result.presentation = project.presentation;
  }
  return result;
}
export function migrateLegacySummary(summary: LegacyProjectSummary): ProjectSummary | null {
  try {
    const result: ProjectSummary = {
      id: summary.id,
      name: summary.name,
      createdAt: summary.createdAt,
      updatedAt: summary.updatedAt,
      nodeCount: summary.nodeCount,
      compression: deflateCompress(huffmanDecompress(summary.huffman)),
    };
    if (summary.presentation !== undefined) {
      result.presentation = summary.presentation;
    }
    return result;
  } catch {
    return null;
  }
}
function setProjectStorageItem(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function writeProjectSummaries(projects: Array<ProjectSummary>) {
  return setProjectStorageItem(scopedStorageKey(projectsKey), JSON.stringify(projects));
}
export function readProjectSummaries(createDefault = false): Array<ProjectSummary> {
  let saved: unknown;
  try {
    saved = JSON.parse(localStorage.getItem(scopedStorageKey(projectsKey)) || "null");
  } catch {
    /* Recover from the legacy project data below. */
  }
  if (Array.isArray(saved)) {
    const summaries: Array<ProjectSummary> = [];
    let changed = false;
    for (const item of saved) {
      if (isProjectSummary(item)) {
        summaries.push(item);
      } else if (isLegacyProjectSummary(item)) {
        const migrated = migrateLegacySummary(item);
        if (migrated) {
          summaries.push(migrated);
        }
        changed = true;
      } else if (isLegacyProject(item)) {
        summaries.push(compressProject(item));
        changed = true;
      } else {
        changed = true;
      }
    }
    if (changed) {
      writeProjectSummaries(summaries);
    }
    localStorage.removeItem(scopedStorageKey(legacyDiagramKey));
    return summaries;
  }
  if (!createDefault && !localStorage.getItem(scopedStorageKey(legacyDiagramKey))) {
    return [];
  }
  const diagram = loadSavedDiagram();
  const now = Date.now();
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
    const saved: unknown = JSON.parse(localStorage.getItem(scopedStorageKey(activeProjectKey)) || "null");
    if (isRecord(saved) && isLegacyProject(saved.project) && typeof saved.savedAt === "number") {
      return { project: saved.project, savedAt: saved.savedAt };
    }
  } catch {
    /* Treat invalid active data as absent. */
  }
  return null;
}
export function writeActiveProject(project: Project) {
  return setProjectStorageItem(
    scopedStorageKey(activeProjectKey),
    JSON.stringify({ project, savedAt: Date.now() } satisfies ActiveProjectRecord),
  );
}
export function clearActiveProject() {
  localStorage.removeItem(scopedStorageKey(activeProjectKey));
}
export function decompressProject(summary: ProjectSummary): Project | null {
  try {
    const diagram = metadataSchema.parse(JSON.parse(deflateDecompress(summary.compression)));
    if (!Array.isArray(diagram.nodes) || !Array.isArray(diagram.edges)) {
      return null;
    }
    const result: Project = {
      id: summary.id,
      name: summary.name,
      createdAt: summary.createdAt,
      updatedAt: summary.updatedAt,
      nodes: normalizeLoadedNodes(normalizeDiagramNodes(diagram.nodes)),
      edges: normalizeDiagramEdges(diagram.edges),
    };
    if (summary.presentation !== undefined) {
      result.presentation = summary.presentation;
    }
    return result;
  } catch {
    return null;
  }
}
export const sampleProjectName = "Client-Server Architecture";
export const TRIAL_PROJECT_ID = "trial-project";
/** True for starter diagrams from earlier releases that the user never rearranged. */
/** Swaps untouched starter diagrams from earlier releases for the current sample, so existing installs see it too. */
export function readProject(id: string): Project | null {
  const active = readActiveProject();
  if (active?.project.id === id) {
    return active.project;
  }
  const summary = readProjectSummaries(false).find((project) => project.id === id);
  return summary ? decompressProject(summary) : null;
}
export function openProject(id: string): Project | null {
  const active = readActiveProject();
  if (active && active.project.id !== id && !closeActiveProject()) {
    return null;
  }
  const project = readProject(id);
  return project && writeActiveProject(project) ? project : null;
}
export function closeActiveProject() {
  const active = readActiveProject();
  if (!active) {
    return true;
  }
  const summaries = readProjectSummaries(false);
  const summary = compressProject(active.project);
  const index = summaries.findIndex((project) => project.id === active.project.id);
  if (index >= 0) {
    summaries[index] = summary;
  } else {
    summaries.unshift(summary);
  }
  if (!writeProjectSummaries(summaries)) {
    const activeKey = scopedStorageKey(activeProjectKey);
    const activeValue = localStorage.getItem(activeKey);
    localStorage.removeItem(activeKey);
    const saved = writeProjectSummaries(summaries);
    if (!saved && activeValue !== null) {
      setProjectStorageItem(activeKey, activeValue);
    }
    if (!saved) {
      return false;
    }
  }
  clearActiveProject();
  return true;
}
export function saveActiveDiagram(id: string, nodes: Array<Node<NodeData>>, edges: Array<Edge<EdgeData>>) {
  const active = readActiveProject();
  if (!active || active.project.id !== id) {
    return;
  }
  writeActiveProject({
    ...active.project,
    nodes: nodes.map(normalizeNodeDimensions),
    edges,
    updatedAt: Date.now(),
  });
}
export function storeProjectRecords(projects: Array<Project>) {
  if (!projects.length) {
    return;
  }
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
export function ensureTrialProject(): Project | null {
  const existing = readProject(TRIAL_PROJECT_ID);
  if (existing) {
    return existing;
  }

  const now = Date.now();
  const project: Project = {
    id: TRIAL_PROJECT_ID,
    name: "Untitled architecture",
    nodes: [],
    edges: [],
    createdAt: now,
    updatedAt: now,
  };
  const summaries = readProjectSummaries(false);
  return writeProjectSummaries([compressProject(project), ...summaries]) ? project : null;
}
export function copyTrialProjectToUser(userId: string): Project | null {
  setProjectStorageScope(null);
  let trialProject: Project | null;
  try {
    trialProject = readProject(TRIAL_PROJECT_ID);
  } finally {
    setProjectStorageScope(userId);
  }
  if (!trialProject) {
    return null;
  }

  const existing = readProject(TRIAL_PROJECT_ID);
  if (existing) {
    return existing;
  }
  const summaries = readProjectSummaries(false);
  return writeProjectSummaries([compressProject(trialProject), ...summaries]) ? trialProject : null;
}
export function duplicateProjectRecord(id: string) {
  const source = readProject(id);
  if (!source) {
    return null;
  }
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
  if (folderId) {
    moveProjectsToWorkspace([copy.id], folderId);
  }
  return copy.id;
}
export function renameProjectRecord(id: string, name: string) {
  const now = Date.now();
  const active = readActiveProject();
  if (active?.project.id === id) {
    writeActiveProject({ ...active.project, name, updatedAt: now });
  }
  const summaries = readProjectSummaries(false);
  const index = summaries.findIndex((project) => project.id === id);
  const summary = summaries[index];
  if (summary) {
    summaries[index] = { ...summary, name, updatedAt: now };
    writeProjectSummaries(summaries);
  }
}
export function deleteProjectRecords(ids: Array<string>) {
  const deleted = new Set(ids);
  writeProjectSummaries(readProjectSummaries(false).filter((project) => !deleted.has(project.id)));
  const active = readActiveProject();
  if (active && deleted.has(active.project.id)) {
    clearActiveProject();
  }
  const workspaces = readWorkspaces();
  const membership = Object.fromEntries(
    Object.entries(workspaces.membership).filter(([projectId]) => !deleted.has(projectId)),
  );
  writeWorkspaces({ ...workspaces, membership });
}
export function isWorkspaceFolder(value: unknown): value is WorkspaceFolder {
  if (!isRecord(value)) {
    return false;
  }
  const folder = value;
  return typeof folder.id === "string" && typeof folder.name === "string" && typeof folder.createdAt === "number";
}
export function readWorkspaces(): WorkspaceState {
  let saved: unknown;
  try {
    saved = JSON.parse(localStorage.getItem(scopedStorageKey(workspacesKey)) || "null");
  } catch {
    /* Treat invalid workspace data as absent. */
  }
  if (!isRecord(saved)) {
    return { folders: [], membership: {} };
  }
  const folders = Array.isArray(saved.folders) ? saved.folders.filter(isWorkspaceFolder) : [];
  const ids = new Set(folders.map((folder) => folder.id));
  const membership: Record<string, string> = {};
  const stored = saved.membership;
  if (isRecord(stored)) {
    for (const [projectId, folderId] of Object.entries(stored)) {
      if (typeof folderId === "string" && ids.has(folderId)) {
        membership[projectId] = folderId;
      }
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
export function moveProjectsToWorkspace(projectIds: Array<string>, folderId: string | null) {
  if (!projectIds.length) {
    return;
  }
  const state = readWorkspaces();
  const membership = { ...state.membership };
  for (const projectId of projectIds) {
    if (folderId) {
      membership[projectId] = folderId;
    } else {
      delete membership[projectId];
    }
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
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return z.json().parse(JSON.parse(new TextDecoder().decode(bytes)));
}
export function projectFromViewPayload(payload: unknown, id: string): Project | null {
  if (!isRecord(payload)) {
    return null;
  }
  const record = payload;
  if (!Array.isArray(record.nodes) || !Array.isArray(record.edges)) {
    return null;
  }
  const nodes = normalizeLoadedNodes(normalizeDiagramNodes(record.nodes));
  const edges = normalizeDiagramEdges(
    record.edges.map((edge: unknown, index) =>
      isRecord(edge) && typeof edge.id !== "string" ? { ...edge, id: `view-edge-${index}` } : edge,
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
  if (!encoded) {
    return null;
  }
  try {
    return projectFromViewPayload(decodeViewPayload(encoded), "view-archboard-dig");
  } catch {
    return null;
  }
}

const initialDiagram = loadSavedDiagram();

export const useDiagram = create<DiagramState>((set, get) => ({
  nodes: initialDiagram.nodes,
  edges: initialDiagram.edges,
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
    if (!previous) {
      return null;
    }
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
    if (!next) {
      return null;
    }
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
