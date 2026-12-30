import { Schema } from "effect";

import { isRecord, metadataSchema } from "../../lib/validation.js";
import type { Metadata } from "../../lib/validation.js";

export const COLLAB_PROTOCOL_VERSION = 1;

export const COLLAB_COLORS = [
  "#0F766E",
  "#2563EB",
  "#7C3AED",
  "#DB2777",
  "#EA580C",
  "#CA8A04",
  "#16A34A",
  "#0891B2",
] as const;

export function collaboratorColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const index = Math.abs(hash) % COLLAB_COLORS.length;
  return COLLAB_COLORS[index] ?? COLLAB_COLORS[0];
}

export const flowPointSchema = Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
});
export type FlowPoint = typeof flowPointSchema.Type;

export const peerUserSchema = Schema.Struct({
  userId: Schema.String,
  name: Schema.String,
  email: Schema.String,
  color: Schema.String,
});
export type PeerUser = typeof peerUserSchema.Type;

export const peerPresenceSchema = Schema.Struct({
  sessionId: Schema.String,
  userId: Schema.String,
  name: Schema.String,
  email: Schema.String,
  color: Schema.String,
  cursor: Schema.NullOr(flowPointSchema),
  selectedNodeIds: Schema.Array(Schema.String),
});
export type PeerPresence = typeof peerPresenceSchema.Type;

export type DiagramSnapshot = {
  nodes: Array<unknown>;
  edges: Array<unknown>;
};

export type CollabEntity = Metadata & { id: string };

const EPHEMERAL_NODE_KEYS = new Set(["selected", "dragging"]);
const EPHEMERAL_EDGE_KEYS = new Set(["selected"]);

function stripKeys(value: unknown, keys: ReadonlySet<string>): Metadata {
  if (!isRecord(value)) {
    return {};
  }
  return Object.fromEntries(Object.entries(value).filter(([key]) => !keys.has(key)));
}

export function sanitizeNode(node: unknown): Metadata {
  return stripKeys(node, EPHEMERAL_NODE_KEYS);
}

export function sanitizeEdge(edge: unknown): Metadata {
  return stripKeys(edge, EPHEMERAL_EDGE_KEYS);
}

export function sanitizeDiagram(diagram: {
  nodes: ReadonlyArray<unknown>;
  edges: ReadonlyArray<unknown>;
}): DiagramSnapshot {
  return {
    nodes: diagram.nodes.map((node) => (isRecord(node) ? sanitizeNode(node) : node)),
    edges: diagram.edges.map((edge) => (isRecord(edge) ? sanitizeEdge(edge) : edge)),
  };
}

export function hasStringId(value: unknown): value is CollabEntity {
  return isRecord(value) && typeof value.id === "string";
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return false;
    }
    return a.every((item, index) => deepEqual(item, b[index]));
  }
  if (isRecord(a) && isRecord(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) {
      return false;
    }
    return keysA.every((key) => Object.hasOwn(b, key) && deepEqual(a[key], b[key]));
  }
  return false;
}

export const nodePositionUpdateSchema = Schema.Struct({
  id: Schema.String,
  position: flowPointSchema,
  parentId: Schema.optional(Schema.NullOr(Schema.String)),
});
export type NodePositionUpdate = typeof nodePositionUpdateSchema.Type;

export const nodesPositionOpSchema = Schema.Struct({
  type: Schema.Literal("nodes.position"),
  updates: Schema.Array(nodePositionUpdateSchema),
});

export const nodeUpsertOpSchema = Schema.Struct({
  type: Schema.Literal("node.upsert"),
  node: Schema.Unknown,
});

export const nodePatchOpSchema = Schema.Struct({
  type: Schema.Literal("node.patch"),
  id: Schema.NonEmptyString,
  patch: metadataSchema,
});

export const nodeDeleteOpSchema = Schema.Struct({
  type: Schema.Literal("node.delete"),
  id: Schema.NonEmptyString,
});

export const edgeUpsertOpSchema = Schema.Struct({
  type: Schema.Literal("edge.upsert"),
  edge: Schema.Unknown,
});

export const edgeDeleteOpSchema = Schema.Struct({
  type: Schema.Literal("edge.delete"),
  id: Schema.NonEmptyString,
});

export const diagramSyncOpSchema = Schema.Struct({
  type: Schema.Literal("diagram.sync"),
  nodes: Schema.Array(Schema.Unknown),
  edges: Schema.Array(Schema.Unknown),
});

export const collabOperationSchema = Schema.Union([
  nodesPositionOpSchema,
  nodeUpsertOpSchema,
  nodePatchOpSchema,
  nodeDeleteOpSchema,
  edgeUpsertOpSchema,
  edgeDeleteOpSchema,
  diagramSyncOpSchema,
]);
export type CollabOperation = typeof collabOperationSchema.Type;

export const clientJoinMessageSchema = Schema.Struct({
  type: Schema.Literal("join"),
  projectId: Schema.NonEmptyString,
  protocolVersion: Schema.Finite,
  user: peerUserSchema,
  initialDiagram: Schema.optional(
    Schema.Struct({
      nodes: Schema.Array(Schema.Unknown),
      edges: Schema.Array(Schema.Unknown),
    }),
  ),
});

export const clientOpMessageSchema = Schema.Struct({
  type: Schema.Literal("op"),
  opId: Schema.NonEmptyString,
  baseRevision: Schema.Finite,
  op: collabOperationSchema,
});

export const clientPresenceMessageSchema = Schema.Struct({
  type: Schema.Literal("presence"),
  cursor: Schema.NullOr(flowPointSchema),
  selectedNodeIds: Schema.Array(Schema.String),
});

export const clientPingMessageSchema = Schema.Struct({
  type: Schema.Literal("ping"),
});

export const clientMessageSchema = Schema.Union([
  clientJoinMessageSchema,
  clientOpMessageSchema,
  clientPresenceMessageSchema,
  clientPingMessageSchema,
]);
export type ClientMessage = typeof clientMessageSchema.Type;

export const serverSnapshotMessageSchema = Schema.Struct({
  type: Schema.Literal("snapshot"),
  sessionId: Schema.String,
  revision: Schema.Finite,
  hasDiagram: Schema.Boolean,
  nodes: Schema.Array(Schema.Unknown),
  edges: Schema.Array(Schema.Unknown),
  peers: Schema.Array(peerPresenceSchema),
});

export const serverAckMessageSchema = Schema.Struct({
  type: Schema.Literal("ack"),
  opId: Schema.String,
  revision: Schema.Finite,
});

export const serverPatchMessageSchema = Schema.Struct({
  type: Schema.Literal("patch"),
  revision: Schema.Finite,
  opId: Schema.String,
  senderSessionId: Schema.String,
  op: collabOperationSchema,
});

export const serverPresenceMessageSchema = Schema.Struct({
  type: Schema.Literal("presence"),
  peer: peerPresenceSchema,
});

export const serverPeerJoinedMessageSchema = Schema.Struct({
  type: Schema.Literal("peer_joined"),
  peer: peerPresenceSchema,
});

export const serverPeerLeftMessageSchema = Schema.Struct({
  type: Schema.Literal("peer_left"),
  sessionId: Schema.String,
});

export const serverErrorMessageSchema = Schema.Struct({
  type: Schema.Literal("error"),
  message: Schema.String,
});

export const serverPongMessageSchema = Schema.Struct({
  type: Schema.Literal("pong"),
});

export const serverMessageSchema = Schema.Union([
  serverSnapshotMessageSchema,
  serverAckMessageSchema,
  serverPatchMessageSchema,
  serverPresenceMessageSchema,
  serverPeerJoinedMessageSchema,
  serverPeerLeftMessageSchema,
  serverErrorMessageSchema,
  serverPongMessageSchema,
]);
export type ServerMessage = typeof serverMessageSchema.Type;

export const decodeClientMessage = Schema.decodeUnknownOption(clientMessageSchema);
export const decodeServerMessage = Schema.decodeUnknownOption(serverMessageSchema);

/** Apply a single collaboration operation to a sanitized diagram snapshot. */
export function applyCollabOperation(snapshot: DiagramSnapshot | null, op: CollabOperation): DiagramSnapshot | null {
  if (op.type === "diagram.sync") {
    return sanitizeDiagram({ nodes: op.nodes, edges: op.edges });
  }
  const base: DiagramSnapshot = snapshot ?? { nodes: [], edges: [] };

  if (op.type === "nodes.position") {
    const updatesById = new Map(op.updates.map((update) => [update.id, update]));
    return {
      ...base,
      nodes: base.nodes.map((node) => {
        if (!hasStringId(node)) {
          return node;
        }
        const update = updatesById.get(node.id);
        if (!update) {
          return node;
        }
        if (update.parentId !== undefined) {
          return {
            ...node,
            position: { x: update.position.x, y: update.position.y },
            parentId: update.parentId ?? undefined,
          };
        }
        return {
          ...node,
          position: { x: update.position.x, y: update.position.y },
        };
      }),
    };
  }

  if (op.type === "node.upsert") {
    const sanitized = sanitizeNode(op.node);
    const id = sanitized.id;
    if (typeof id !== "string") {
      return base;
    }
    const index = base.nodes.findIndex((item) => hasStringId(item) && item.id === id);
    if (index < 0) {
      return { ...base, nodes: [...base.nodes, sanitized] };
    }
    const nodes = [...base.nodes];
    nodes[index] = sanitized;
    return { ...base, nodes };
  }

  if (op.type === "node.patch") {
    const cleanPatch = stripKeys(op.patch, EPHEMERAL_NODE_KEYS);
    if (!isRecord(cleanPatch)) {
      return base;
    }
    return {
      ...base,
      nodes: base.nodes.map((node) => {
        if (!hasStringId(node) || node.id !== op.id) {
          return node;
        }
        return { ...node, ...cleanPatch, id: node.id };
      }),
    };
  }

  if (op.type === "node.delete") {
    return {
      ...base,
      nodes: base.nodes.filter((node) => !hasStringId(node) || node.id !== op.id),
    };
  }

  if (op.type === "edge.upsert") {
    const sanitized = sanitizeEdge(op.edge);
    const id = sanitized.id;
    if (typeof id !== "string") {
      return base;
    }
    const index = base.edges.findIndex((item) => hasStringId(item) && item.id === id);
    if (index < 0) {
      return { ...base, edges: [...base.edges, sanitized] };
    }
    const edges = [...base.edges];
    edges[index] = sanitized;
    return { ...base, edges };
  }

  if (op.type === "edge.delete") {
    return {
      ...base,
      edges: base.edges.filter((edge) => !hasStringId(edge) || edge.id !== op.id),
    };
  }

  return base;
}

/**
 * Diff two sanitized diagrams into the smallest set of per-entity operations.
 * Falls back to `node.upsert` if a property key was removed (since patches merge).
 */
export function diffDiagramToOps(prev: DiagramSnapshot, next: DiagramSnapshot): Array<CollabOperation> {
  const ops: Array<CollabOperation> = [];

  const prevNodes = new Map<string, CollabEntity>();
  for (const node of prev.nodes) {
    if (hasStringId(node)) {
      prevNodes.set(node.id, node);
    }
  }
  const nextNodeIds = new Set<string>();
  for (const node of next.nodes) {
    if (!hasStringId(node)) {
      continue;
    }
    nextNodeIds.add(node.id);
    const previous = prevNodes.get(node.id);
    if (!previous) {
      ops.push({ type: "node.upsert", node });
      continue;
    }
    const removedKey = Object.keys(previous).some((key) => key !== "id" && !Object.hasOwn(node, key));
    if (removedKey) {
      ops.push({ type: "node.upsert", node });
      continue;
    }
    const patch: Metadata = {};
    let changed = false;
    for (const [key, value] of Object.entries(node)) {
      if (key === "id") {
        continue;
      }
      if (!deepEqual(previous[key], value)) {
        patch[key] = value;
        changed = true;
      }
    }
    if (changed) {
      ops.push({ type: "node.patch", id: node.id, patch });
    }
  }
  for (const id of prevNodes.keys()) {
    if (!nextNodeIds.has(id)) {
      ops.push({ type: "node.delete", id });
    }
  }

  const prevEdges = new Map<string, CollabEntity>();
  for (const edge of prev.edges) {
    if (hasStringId(edge)) {
      prevEdges.set(edge.id, edge);
    }
  }
  const nextEdgeIds = new Set<string>();
  for (const edge of next.edges) {
    if (!hasStringId(edge)) {
      continue;
    }
    nextEdgeIds.add(edge.id);
    const previous = prevEdges.get(edge.id);
    if (!previous || !deepEqual(previous, edge)) {
      ops.push({ type: "edge.upsert", edge });
    }
  }
  for (const id of prevEdges.keys()) {
    if (!nextEdgeIds.has(id)) {
      ops.push({ type: "edge.delete", id });
    }
  }

  return ops;
}
