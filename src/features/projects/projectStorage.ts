import type { Edge, Node } from "@xyflow/react";
import { Schema } from "effect";
import md5 from "md5";
import { create } from "zustand";

import type { RemoteProject } from "../../lib/projectContract";
import { isRecord } from "../../lib/validation";
import type { ChatPart } from "../assistant/AssistantChat";
import { deflateCompress, deflateDecompress } from "../diagram/compression";
import { diagramReferenceSchema } from "../diagram/diagram";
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
import type { ActiveProjectRecord, LegacyProjectSummary, ProjectSummary, Workspace, WorkspaceState } from "./types";

const storedMetadata = Schema.Record(Schema.String, Schema.Unknown);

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
export const MAX_PROJECT_NAME_LENGTH = 100;
export function limitProjectName(name: string): string {
  return Array.from(name).slice(0, MAX_PROJECT_NAME_LENGTH).join("");
}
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
    const saved = Schema.decodeUnknownSync(Schema.NullOr(storedMetadata))(
      JSON.parse(localStorage.getItem(exportSettingsKey) || "null"),
    );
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
export const inspectorScrollKey = "archboard-inspector-scroll";
const inspectorTabValues = ["text", "appearance", "themes", "connector"] as const;
const inspectorTabSchema = Schema.Literals(inspectorTabValues);
export type InspectorTab = typeof inspectorTabSchema.Type;

function isInspectorTab(value: unknown): value is InspectorTab {
  return Schema.is(inspectorTabSchema)(value);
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
// Historical storage checks accept every JS number, including overflowed JSON exponents.
const storedNumber = Schema.Number;
const projectHeader = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  createdAt: storedNumber,
  updatedAt: storedNumber,
});
const summaryHeader = Schema.Struct({ ...projectHeader.fields, nodeCount: storedNumber });
const deflateSummary = Schema.Struct({
  ...summaryHeader.fields,
  compression: Schema.Struct({ codec: Schema.Literal("deflate"), data: Schema.String, originalSize: storedNumber }),
  aclVersion: Schema.optional(storedNumber),
});
const huffmanSummary = Schema.Struct({
  ...summaryHeader.fields,
  huffman: Schema.Struct({
    tree: Schema.String,
    data: Schema.String,
    bitLength: storedNumber,
    originalSize: storedNumber,
  }),
});
const storedSnapshot = Schema.Struct({
  ...projectHeader.fields,
  nodes: Schema.Array(Schema.Unknown),
  edges: Schema.Array(Schema.Unknown),
});

// Keep the historical shallow checks and original objects. Stored presentation flags
// and snapshot contents are trusted for compatibility, including on active restore.
function hasDeflateSummary(value: unknown): value is ProjectSummary {
  return Schema.is(deflateSummary)(value);
}
function hasHuffmanSummary(value: unknown): value is LegacyProjectSummary {
  return Schema.is(huffmanSummary)(value);
}
function hasStoredSnapshot(value: unknown): value is Project {
  return Schema.is(storedSnapshot)(value);
}
export function compressProject(project: Project): ProjectSummary {
  const result: ProjectSummary = {
    id: project.id,
    name: project.name,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    nodeCount: project.nodes.length,
    compression: deflateCompress(
      JSON.stringify({
        nodes: project.nodes,
        edges: project.edges,
        referenceImage: project.referenceImage ?? undefined,
      }),
    ),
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
  if (project.aclVersion !== undefined) {
    result.aclVersion = project.aclVersion;
  }
  if (project.presentation !== undefined) {
    result.presentation = project.presentation;
  }
  if (project.sharedRole !== undefined) {
    result.sharedRole = project.sharedRole;
  }
  if (project.ownerEmail !== undefined) {
    result.ownerEmail = project.ownerEmail;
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
    const records: ReadonlyArray<unknown> = saved;
    for (const item of records) {
      if (hasDeflateSummary(item)) {
        summaries.push(item);
      } else if (hasHuffmanSummary(item)) {
        const migrated = migrateLegacySummary(item);
        if (migrated) {
          summaries.push(migrated);
        }
        changed = true;
      } else if (hasStoredSnapshot(item)) {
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
    if (isRecord(saved) && hasStoredSnapshot(saved.project) && typeof saved.savedAt === "number") {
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
  if (typeof sessionStorage !== "undefined") {
    sessionStorage.removeItem(sharedActiveProjectKey);
  }
}
const sharedActiveProjectKey = "archboard-shared-active-project-id";
export function openSharedProject(project: Project) {
  if (!writeActiveProject(project)) {
    return null;
  }
  if (typeof sessionStorage !== "undefined") {
    sessionStorage.setItem(sharedActiveProjectKey, project.id);
  }
  useDiagram.setState({
    nodes: project.nodes,
    edges: project.edges,
    referenceImage: project.referenceImage ?? null,
    editingNodeId: null,
    past: [],
    future: [],
  });
  return project;
}
export function decompressProject(summary: ProjectSummary): Project | null {
  try {
    const diagram = Schema.decodeUnknownSync(storedMetadata)(JSON.parse(deflateDecompress(summary.compression)));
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
    if (Schema.is(diagramReferenceSchema)(diagram.referenceImage)) {
      result.referenceImage = diagram.referenceImage;
    }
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
  if (!project || !writeActiveProject(project)) {
    return null;
  }
  useDiagram.setState({
    nodes: project.nodes,
    edges: project.edges,
    referenceImage: project.referenceImage ?? null,
    editingNodeId: null,
    past: [],
    future: [],
  });
  return project;
}
export function closeActiveProject() {
  const active = readActiveProject();
  if (!active) {
    return true;
  }
  if (typeof sessionStorage !== "undefined" && sessionStorage.getItem(sharedActiveProjectKey) === active.project.id) {
    clearActiveProject();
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
export function saveActiveDiagram(
  id: string,
  nodes: Array<Node<NodeData>>,
  edges: Array<Edge<EdgeData>>,
  referenceImage: Project["referenceImage"],
) {
  const active = readActiveProject();
  if (!active || active.project.id !== id) {
    return null;
  }
  const project = {
    ...active.project,
    nodes: nodes.map(normalizeNodeDimensions),
    edges,
    referenceImage: referenceImage ?? null,
    updatedAt: Date.now(),
  };
  return writeActiveProject(project) ? project : null;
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
    name: limitProjectName(`${source.name} copy`),
    createdAt: now,
    updatedAt: now,
    nodes: source.nodes.map((node) => {
      const duplicate = { ...node, id: `${node.id}-${now}`, selected: false };
      if (node.parentId) {
        duplicate.parentId = `${node.parentId}-${now}`;
      }
      return duplicate;
    }),
    edges: source.edges.map((edge) => ({
      ...edge,
      id: `${edge.id}-${now}`,
      source: `${edge.source}-${now}`,
      target: `${edge.target}-${now}`,
      selected: false,
    })),
  };
  storeProjectRecords([copy]);
  const workspaceId = readWorkspaces().membership[id];
  if (workspaceId) {
    moveProjectsToWorkspace([copy.id], workspaceId);
  }
  return copy.id;
}
export function renameProjectRecord(id: string, name: string) {
  const projectName = limitProjectName(name.trim());
  if (!projectName) {
    return;
  }
  const now = Date.now();
  const active = readActiveProject();
  if (active?.project.id === id) {
    writeActiveProject({ ...active.project, name: projectName, updatedAt: now });
  }
  const summaries = readProjectSummaries(false);
  const index = summaries.findIndex((project) => project.id === id);
  const summary = summaries[index];
  if (summary) {
    summaries[index] = { ...summary, name: projectName, updatedAt: now };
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
const workspaceSchema = Schema.Struct({ id: Schema.String, name: Schema.String, createdAt: storedNumber });
function isWorkspace(value: unknown): value is Workspace {
  return Schema.is(workspaceSchema)(value);
}
export function readWorkspaces(): WorkspaceState {
  let saved: unknown;
  try {
    saved = JSON.parse(localStorage.getItem(scopedStorageKey(workspacesKey)) || "null");
  } catch {
    /* Treat invalid workspace data as absent. */
  }
  if (!isRecord(saved)) {
    return { workspaces: [], membership: {} };
  }
  const workspaces = Array.isArray(saved.workspaces) ? saved.workspaces.filter(isWorkspace) : [];
  const ids = new Set(workspaces.map((workspace) => workspace.id));
  const membership: Record<string, string> = {};
  const stored = saved.membership;
  if (isRecord(stored)) {
    for (const [projectId, workspaceId] of Object.entries(stored)) {
      if (typeof workspaceId === "string" && ids.has(workspaceId)) {
        membership[projectId] = workspaceId;
      }
    }
  }
  return { workspaces, membership };
}
export function writeWorkspaces(state: WorkspaceState) {
  localStorage.setItem(scopedStorageKey(workspacesKey), JSON.stringify(state));
}
export function createWorkspaceRecord(name: string) {
  const state = readWorkspaces();
  const workspace: Workspace = { id: `workspace-${Date.now()}`, name, createdAt: Date.now() };
  writeWorkspaces({ ...state, workspaces: [...state.workspaces, workspace] });
  return workspace.id;
}
export function renameWorkspaceRecord(id: string, name: string) {
  const state = readWorkspaces();
  writeWorkspaces({
    ...state,
    workspaces: state.workspaces.map((workspace) => (workspace.id === id ? { ...workspace, name } : workspace)),
  });
}
export function deleteWorkspaceRecord(id: string) {
  const state = readWorkspaces();
  const membership = Object.fromEntries(
    Object.entries(state.membership).filter(([, workspaceId]) => workspaceId !== id),
  );
  writeWorkspaces({ workspaces: state.workspaces.filter((workspace) => workspace.id !== id), membership });
}
export function moveProjectsToWorkspace(projectIds: Array<string>, workspaceId: string | null) {
  if (!projectIds.length) {
    return;
  }
  const state = readWorkspaces();
  const membership = { ...state.membership };
  for (const projectId of projectIds) {
    if (workspaceId) {
      membership[projectId] = workspaceId;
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
export function findProjectIdByRouteHash(
  routeHash: string,
  projects: ReadonlyArray<ProjectSummary>,
  loadedId?: string,
) {
  if (loadedId && projectRouteHash(loadedId) === routeHash) {
    return loadedId;
  }
  return projects.find((summary) => projectRouteHash(summary.id) === routeHash)?.id ?? null;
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
  return Schema.decodeUnknownSync(Schema.Json)(JSON.parse(new TextDecoder().decode(bytes)));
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
