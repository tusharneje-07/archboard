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
};
export type LegacyProjectSummary = Omit<ProjectSummary, "compression"> & { huffman: HuffmanCompressed };
export type ActiveProjectRecord = { project: Project; savedAt: number };
export type WorkspaceFolder = { id: string; name: string; createdAt: number };
export type WorkspaceState = { folders: WorkspaceFolder[]; membership: Record<string, string> };
export type ProjectDialog =
  | { type: "rename"; project: ProjectSummary }
  | { type: "delete"; projects: ProjectSummary[] }
  | { type: "workspace-create" }
  | { type: "workspace-rename"; folder: WorkspaceFolder }
  | { type: "workspace-delete"; folder: WorkspaceFolder };
