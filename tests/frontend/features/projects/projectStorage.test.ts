import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { initialEdges, initialNodes } from "../../../../src/features/diagram/editorModel";
import type { Project } from "../../../../src/features/diagram/types";
import {
  compressProject,
  decompressProject,
  readWorkspaces,
  scopedStorageKey,
  workspacesKey,
} from "../../../../src/features/projects/projectStorage";

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("project storage compatibility", () => {
  it("round-trips fonts and diagram metadata while preserving omitted presentation flags", () => {
    const project: Project = {
      id: "sample",
      name: "Sample",
      createdAt: 1,
      updatedAt: 2,
      nodes: initialNodes.map((node) => ({
        ...node,
        data: { ...node.data, fontFamily: "DM Mono", customData: "kept" },
      })),
      edges: initialEdges,
    };
    const summary = compressProject(project);
    expect(summary).not.toHaveProperty("presentation");
    const restored = decompressProject(summary);
    expect(restored).toMatchObject(project);
    expect(restored).not.toHaveProperty("presentation");
    expect(decompressProject(compressProject({ ...project, presentation: false }))).toHaveProperty(
      "presentation",
      false,
    );
  });

  it("keeps valid workspace membership and discards malformed folder records", () => {
    localStorage.setItem(
      scopedStorageKey(workspacesKey),
      JSON.stringify({
        folders: [{ id: "folder", name: "Workspace", createdAt: 1 }, { id: 4 }],
        membership: { project: "folder", missing: "unknown", invalid: 42 },
      }),
    );
    expect(readWorkspaces()).toEqual({
      folders: [{ id: "folder", name: "Workspace", createdAt: 1 }],
      membership: { project: "folder" },
    });
  });
});
