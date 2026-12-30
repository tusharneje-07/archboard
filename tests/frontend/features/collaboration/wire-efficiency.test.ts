import { describe, expect, it } from "vite-plus/test";

import { ProjectRoom } from "../../../../api/collaboration/project-room";
import {
  COLLAB_PROTOCOL_VERSION,
  collaboratorColor,
  diffDiagramToOps,
  hasStringId,
  sanitizeDiagram,
} from "../../../../src/features/collaboration/collaboration-protocol";
import type { ClientMessage, ServerMessage } from "../../../../src/features/collaboration/collaboration-protocol";

const WIRE_CEILINGS = {
  singleNodePatchBytes: 350,
  singleNodePatchMessages: 1,
  snapshotWithoutReferenceImageOverheadBytes: 400,
} as const;

function byteLength(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

function makeSampleDiagram(nodeCount = 20) {
  const nodes = Array.from({ length: nodeCount }, (_, index) => ({
    id: `node-${index}`,
    type: "service",
    position: { x: index * 120, y: (index % 4) * 90 },
    data: { label: `Service ${index}`, fill: "#E2E8F0", description: "Handles API traffic for the core flow." },
    selected: index === 0,
    dragging: false,
  }));
  const edges = Array.from({ length: Math.max(0, nodeCount - 1) }, (_, index) => ({
    id: `edge-${index}`,
    source: `node-${index}`,
    target: `node-${index + 1}`,
    selected: false,
  }));
  return { nodes, edges };
}

function joinPeer(
  room: ProjectRoom,
  sessionId: string,
  user: { userId: string; email: string; name: string },
  out: Array<ServerMessage>,
  initialDiagram?: { nodes: Array<unknown>; edges: Array<unknown> },
) {
  const basePayload: ClientMessage = initialDiagram
    ? {
        type: "join",
        projectId: room.projectId,
        protocolVersion: COLLAB_PROTOCOL_VERSION,
        user: { ...user, color: collaboratorColor(user.userId) },
        initialDiagram,
      }
    : {
        type: "join",
        projectId: room.projectId,
        protocolVersion: COLLAB_PROTOCOL_VERSION,
        user: { ...user, color: collaboratorColor(user.userId) },
      };
  room.handleRawMessage(sessionId, { ...user, role: "owner" }, JSON.stringify(basePayload), (msg) => out.push(msg));
}

describe("collaboration wire efficiency", () => {
  it("strips referenceImage and ephemeral keys when sanitizing a diagram", () => {
    const raw = {
      ...makeSampleDiagram(2),
      referenceImage: "data:image/png;base64," + "A".repeat(40_000),
    };
    const sanitized = sanitizeDiagram(raw);
    expect("referenceImage" in sanitized).toBe(false);
    expect(sanitized.nodes[0]).not.toHaveProperty("selected");
    expect(sanitized.nodes[0]).not.toHaveProperty("dragging");
    expect(sanitized.edges[0]).not.toHaveProperty("selected");
    expect(byteLength(sanitized)).toBeLessThan(byteLength(raw) - 39_000);
  });

  it("emits a compact node.patch op for a single property change instead of a full snapshot", () => {
    const before = sanitizeDiagram(makeSampleDiagram(25));
    const after = {
      ...before,
      nodes: before.nodes.map((node, index) =>
        index === 3 && hasStringId(node) ? { ...node, type: "database" } : node,
      ),
    };
    const ops = diffDiagramToOps(before, after);
    expect(ops).toHaveLength(WIRE_CEILINGS.singleNodePatchMessages);
    expect(ops[0]).toEqual({
      type: "node.patch",
      id: "node-3",
      patch: { type: "database" },
    });
    expect(byteLength(ops[0])).toBeLessThan(WIRE_CEILINGS.singleNodePatchBytes);
    expect(byteLength(ops[0])).toBeLessThan(byteLength(after) / 10);
  });

  it("emits minimal delete and edge upsert ops for structural edits", () => {
    const before = sanitizeDiagram(makeSampleDiagram(10));
    const after = {
      nodes: before.nodes.filter((_, index) => index !== 5),
      edges: [...before.edges, { id: "edge-new", source: "node-0", target: "node-9" }],
    };
    const ops = diffDiagramToOps(before, after);
    expect(ops).toEqual([
      { type: "node.delete", id: "node-5" },
      { type: "edge.upsert", edge: { id: "edge-new", source: "node-0", target: "node-9" } },
    ]);
  });

  it("merges concurrent property patches on the same node with per-property LWW", () => {
    const room = new ProjectRoom("proj-lww");
    const messagesA: Array<ServerMessage> = [];
    const messagesB: Array<ServerMessage> = [];
    const initial = makeSampleDiagram(2);

    joinPeer(room, "a", { userId: "ua", email: "a@test.com", name: "Alice" }, messagesA, initial);
    joinPeer(room, "b", { userId: "ub", email: "b@test.com", name: "Bob" }, messagesB);

    room.handleRawMessage(
      "a",
      { userId: "ua", email: "a@test.com", name: "Alice", role: "owner" },
      JSON.stringify({
        type: "op",
        opId: "op-a-1",
        baseRevision: 0,
        op: { type: "node.patch", id: "node-0", patch: { fill: "#2563EB" } },
      }),
      (msg) => messagesA.push(msg),
    );
    room.handleRawMessage(
      "b",
      { userId: "ub", email: "b@test.com", name: "Bob", role: "editor" },
      JSON.stringify({
        type: "op",
        opId: "op-b-1",
        baseRevision: 0,
        op: { type: "node.patch", id: "node-0", patch: { position: { x: 420, y: 210 } } },
      }),
      (msg) => messagesB.push(msg),
    );

    expect(room.currentSnapshot?.nodes[0]).toMatchObject({
      fill: "#2563EB",
      position: { x: 420, y: 210 },
    });
  });

  it("round-trips room snapshot and revision through exportState/hydrate for DO persistence", () => {
    const room = new ProjectRoom("proj-persist");
    const out: Array<ServerMessage> = [];
    joinPeer(room, "a", { userId: "ua", email: "a@test.com", name: "Alice" }, out, makeSampleDiagram(3));
    room.handleRawMessage(
      "a",
      { userId: "ua", email: "a@test.com", name: "Alice", role: "owner" },
      JSON.stringify({
        type: "op",
        opId: "op-persist-1",
        baseRevision: 0,
        op: { type: "node.patch", id: "node-1", patch: { type: "queue" } },
      }),
      (msg) => out.push(msg),
    );

    const saved = room.exportState();
    const restored = new ProjectRoom("proj-persist");
    restored.hydrate(saved);

    expect(restored.currentRevision).toBe(1);
    const joinOut: Array<ServerMessage> = [];
    joinPeer(restored, "b", { userId: "ub", email: "b@test.com", name: "Bob" }, joinOut);
    const snapshot = joinOut.find((msg) => msg.type === "snapshot");
    expect(snapshot).toBeDefined();
    if (snapshot?.type === "snapshot") {
      expect(snapshot.revision).toBe(1);
      expect(snapshot.hasDiagram).toBe(true);
      expect(snapshot.nodes[1]).toMatchObject({ type: "queue" });
      expect(byteLength(snapshot) - byteLength(restored.currentSnapshot)).toBeLessThan(
        WIRE_CEILINGS.snapshotWithoutReferenceImageOverheadBytes,
      );
    }
  });
});
