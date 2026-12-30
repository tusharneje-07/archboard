import type { CompressedProject } from "../diagram/compression";
import type { HuffmanCompressed } from "../diagram/huffman";
import type { Project } from "../diagram/types";

export type ProjectSummary = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  presentation?: boolean;
  nodeCount: number;
  compression: CompressedProject;
  sharedRole?: "owner" | "viewer" | "editor";
  aclVersion?: number;
  ownerEmail?: string | null;
};
export type LegacyProjectSummary = Omit<ProjectSummary, "compression"> & { huffman: HuffmanCompressed };
export type ActiveProjectRecord = { project: Project; savedAt: number };
export type Workspace = { id: string; name: string; createdAt: number };
export type WorkspaceState = { workspaces: Array<Workspace>; membership: Record<string, string> };
export type ProjectDialog =
  | { type: "rename"; project: ProjectSummary }
  | { type: "delete"; projects: Array<ProjectSummary> }
  | { type: "workspace-create" }
  | { type: "workspace-rename"; workspace: Workspace }
  | { type: "workspace-delete"; workspace: Workspace };
