import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { initialEdges, initialNodes } from "../../../../src/features/diagram/editorModel";
import { huffmanCompress } from "../../../../src/features/diagram/huffman";
import type { Project } from "../../../../src/features/diagram/types";
import {
  activeProjectKey,
  findProjectIdByRouteHash,
  projectRouteHash,
  openProject,
  useDiagram,
  writeActiveProject,
  saveActiveDiagram,
  storeProjectRecords,
  duplicateProjectRecord,
  readProject,
  projectsKey,
  readActiveProject,
  readProjectSummaries,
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

  it("keeps valid workspace membership and discards malformed workspace records", () => {
    localStorage.setItem(
      scopedStorageKey(workspacesKey),
      JSON.stringify({
        workspaces: [{ id: "workspace-1", name: "Workspace", createdAt: 1 }, { id: 4 }],
        membership: { project: "workspace-1", missing: "unknown", invalid: 42 },
      }),
    );
    expect(readWorkspaces()).toEqual({
      workspaces: [{ id: "workspace-1", name: "Workspace", createdAt: 1 }],
      membership: { project: "workspace-1" },
    });
  });
});

describe("stored input compatibility", () => {
  const project = { id: "p", name: "P", createdAt: 1, updatedAt: 2, nodes: [], edges: [] };

  it("restores opaque active snapshots but requires both arrays", () => {
    const record = { project: { ...project, nodes: [null], extra: 1 }, savedAt: 3 };
    localStorage.setItem(scopedStorageKey(activeProjectKey), JSON.stringify(record));
    expect(readActiveProject()).toEqual(record);
    localStorage.setItem(
      scopedStorageKey(activeProjectKey),
      JSON.stringify({ ...record, project: { ...project, edges: null } }),
    );
    expect(readActiveProject()).toBeNull();
  });

  it("keeps current extensions and migrates both legacy formats in order", () => {
    const summary = compressProject(project);
    const current = { ...summary, presentation: "false", extra: true };
    const legacy = {
      ...project,
      nodeCount: 0,
      huffman: huffmanCompress('{"nodes":[],"edges":[]}'),
      presentation: false,
    };
    const key = scopedStorageKey(projectsKey);
    localStorage.setItem(key, JSON.stringify([current, legacy, null, project]));
    const migratedLegacy = {
      ...summary,
      presentation: false,
      compression: { codec: "deflate" as const, data: "q1bKy09JLVayio7VUUpNSYcwawE=", originalSize: 23 },
    };
    const expected = [current, migratedLegacy, summary];
    expect(readProjectSummaries()).toEqual(expected);
    expect(localStorage.getItem(key)).toBe(JSON.stringify(expected));
  });
});

describe("Project transitions", () => {
  const project: Project = { id: "a", name: "A", nodes: [], edges: [], createdAt: 1, updatedAt: 1 };
  const image = { src: "data:image/png;base64,AA", opacity: 1, position: { x: 1, y: 2 } };
  it("resolves the same deep link when the scoped Project list arrives", () => {
    const hash = projectRouteHash(project.id);
    expect(findProjectIdByRouteHash(hash, [])).toBeNull();
    expect(findProjectIdByRouteHash(hash, [compressProject(project)])).toBe(project.id);
    expect(findProjectIdByRouteHash(hash, [], project.id)).toBe(project.id);
    expect(findProjectIdByRouteHash(hash, [], "another")).toBeNull();
  });
  it("isolates undo, redo and editing state on opening another Project", () => {
    storeProjectRecords([project, { ...project, id: "b" }]);
    openProject("a");
    const store = useDiagram.getState();
    store.snapshot();
    store.snapshot();
    store.undo();
    store.setEditingNodeId("old");
    store.setReferenceImage(image);
    expect(openProject("b")?.id).toBe("b");
    expect(store.undo()).toBeNull();
    expect(store.redo()).toBeNull();
    expect(useDiagram.getState()).toMatchObject({ editingNodeId: null, referenceImage: null });
  });
  it("keeps nested nodes attached in a duplicate", () => {
    const [parent, child] = initialNodes;
    if (!parent || !child) {
      throw new Error("Missing sample nodes");
    }
    writeActiveProject({
      ...project,
      nodes: [
        {
          ...parent,
          position: { x: 500, y: 500 },
          data: { ...parent.data, kind: "container" },
          style: { width: 600, height: 600 },
        },
        { ...child, position: { x: 10, y: 10 }, parentId: parent.id },
      ],
    });
    const copy = readProject(duplicateProjectRecord("a") ?? "");
    expect(copy?.nodes[1]?.parentId).toBe(copy?.nodes[0]?.id);
  });
  it("round trips a changed reference image through active and compressed storage", () => {
    writeActiveProject(project);
    saveActiveDiagram("a", [], [], image);
    const active = readActiveProject()?.project ?? project;
    expect(decompressProject(compressProject(active))?.referenceImage).toEqual(image);
    saveActiveDiagram("a", [], [], null);
    expect(readActiveProject()?.project.referenceImage).toBeNull();
  });
  it("rejects a failed write instead of publishing the old active snapshot", () => {
    writeActiveProject(project);
    vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(saveActiveDiagram("a", initialNodes, [], null)).toBeNull();
    expect(readActiveProject()?.project.nodes).toEqual([]);
  });
});
