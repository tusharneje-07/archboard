import { useCallback, useEffect, useRef, useState } from "react";

import { logger } from "@/lib/logger";

import {
  COLLAB_PROTOCOL_VERSION,
  applyCollabOperation,
  collaboratorColor,
  decodeServerMessage,
  diffDiagramToOps,
  hasStringId,
  sanitizeDiagram,
} from "./collaboration-protocol";
import type {
  CollabOperation,
  DiagramSnapshot,
  FlowPoint,
  NodePositionUpdate,
  PeerPresence,
} from "./collaboration-protocol";

export type CollabConnectionStatus = "connecting" | "connected" | "disconnected";

type UseCollaborationOptions = {
  enabled: boolean;
  projectId: string;
  shareToken?: string;
  userId: string;
  userName: string;
  userEmail: string;
  getAccessToken: () => Promise<string | null>;
  getCurrentDiagram: () => DiagramSnapshot;
  onRemoteDiagram: (diagram: DiagramSnapshot) => void;
  onRemotePositions: (updates: Array<NodePositionUpdate>) => void;
};

const CURSOR_THROTTLE_MS = 32;
const POSITION_THROTTLE_MS = 32;
const DIAGRAM_DEBOUNCE_MS = 120;
const HEARTBEAT_MS = 25_000;

function makeOpId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const GUEST_SESSION_KEY = "archboard-collab-guest-id";

function readOrCreateGuestSessionId(): string {
  try {
    const existing = window.sessionStorage.getItem(GUEST_SESSION_KEY);
    if (existing?.trim()) {
      return existing.trim();
    }
    const created = makeOpId();
    window.sessionStorage.setItem(GUEST_SESSION_KEY, created);
    return created;
  } catch {
    return makeOpId();
  }
}

function buildWebSocketUrl(projectId: string, token: string, shareToken: string, guestId: string): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const params = new URLSearchParams({ projectId });
  if (token) {
    params.set("token", token);
  }
  if (shareToken) {
    params.set("share", shareToken);
  }
  if (guestId) {
    params.set("guest", guestId);
  }
  return `${protocol}//${window.location.host}/api/collab/ws?${params.toString()}`;
}

function opPropertyKeys(op: CollabOperation): Array<[string, string]> {
  if (op.type === "node.patch") {
    return Object.keys(op.patch).map((key) => [op.id, key]);
  }
  if (op.type === "nodes.position") {
    return op.updates.map((update) => [update.id, "position"]);
  }
  return [];
}

function filterPendingOpProperties(
  op: CollabOperation,
  pendingByNode: ReadonlyMap<string, ReadonlySet<string>>,
): CollabOperation | null {
  if (pendingByNode.size === 0) {
    return op;
  }
  if (op.type === "node.patch") {
    const locked = pendingByNode.get(op.id);
    if (!locked || locked.size === 0) {
      return op;
    }
    const patch = Object.fromEntries(Object.entries(op.patch).filter(([key]) => !locked.has(key)));
    return Object.keys(patch).length > 0 ? { ...op, patch } : null;
  }
  if (op.type === "nodes.position") {
    const updates = op.updates.filter((update) => !pendingByNode.get(update.id)?.has("position"));
    return updates.length > 0 ? { ...op, updates } : null;
  }
  return op;
}

export function useCollaboration(options: UseCollaborationOptions) {
  const { enabled, projectId, shareToken = "", userId, userName, userEmail } = options;
  const [status, setStatus] = useState<CollabConnectionStatus>(enabled ? "connecting" : "disconnected");
  const [peers, setPeers] = useState<Array<PeerPresence>>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const revisionRef = useRef(0);
  const lastSyncedDiagramRef = useRef<DiagramSnapshot | null>(null);
  const pendingByOpIdRef = useRef<Map<string, Array<[string, string]>>>(new Map());
  const pendingByNodeRef = useRef<Map<string, Set<string>>>(new Map());
  const lastCursorSentRef = useRef(0);
  const lastCursorRef = useRef<FlowPoint | null>(null);
  const lastSelectedNodeIdsRef = useRef<Array<string>>([]);
  const cursorTimerRef = useRef<number | null>(null);
  const pendingCursorRef = useRef<{ cursor: FlowPoint | null; selectedNodeIds: Array<string> } | null>(null);
  const lastPosSentRef = useRef(0);
  const posTimerRef = useRef<number | null>(null);
  const pendingPositionsRef = useRef<Map<string, NodePositionUpdate>>(new Map());
  const diagramTimerRef = useRef<number | null>(null);
  const pendingDiagramRef = useRef<DiagramSnapshot | null>(null);
  const callbacksRef = useRef(options);
  useEffect(() => {
    callbacksRef.current = options;
  }, [options]);

  const sendJson = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const trackPendingOp = useCallback((opId: string, op: CollabOperation) => {
    const keys = opPropertyKeys(op);
    if (keys.length === 0) {
      return;
    }
    pendingByOpIdRef.current.set(opId, keys);
    for (const [nodeId, prop] of keys) {
      let set = pendingByNodeRef.current.get(nodeId);
      if (!set) {
        set = new Set<string>();
        pendingByNodeRef.current.set(nodeId, set);
      }
      set.add(prop);
    }
  }, []);

  const clearPendingOp = useCallback((opId: string) => {
    const keys = pendingByOpIdRef.current.get(opId);
    if (!keys) {
      return;
    }
    pendingByOpIdRef.current.delete(opId);
    for (const [nodeId, prop] of keys) {
      const set = pendingByNodeRef.current.get(nodeId);
      if (!set) {
        continue;
      }
      set.delete(prop);
      if (set.size === 0) {
        pendingByNodeRef.current.delete(nodeId);
      }
    }
  }, []);

  const sendOp = useCallback(
    (op: CollabOperation) => {
      const opId = makeOpId();
      trackPendingOp(opId, op);
      sendJson({
        type: "op",
        opId,
        baseRevision: revisionRef.current,
        op,
      });
    },
    [sendJson, trackPendingOp],
  );

  const flushPositions = useCallback(() => {
    if (pendingPositionsRef.current.size === 0) {
      return;
    }
    const updates = Array.from(pendingPositionsRef.current.values());
    pendingPositionsRef.current.clear();
    lastPosSentRef.current = Date.now();
    lastSyncedDiagramRef.current = applyCollabOperation(lastSyncedDiagramRef.current, {
      type: "nodes.position",
      updates,
    });
    sendOp({ type: "nodes.position", updates });
  }, [sendOp]);

  const broadcastCursor = useCallback(
    (cursor: FlowPoint | null) => {
      if (!enabled || cursor === null) {
        return;
      }
      lastCursorRef.current = cursor;
      const selectedNodeIds = lastSelectedNodeIdsRef.current;
      const now = Date.now();
      const elapsed = now - lastCursorSentRef.current;
      if (elapsed < CURSOR_THROTTLE_MS) {
        pendingCursorRef.current = { cursor, selectedNodeIds };
        if (cursorTimerRef.current === null) {
          cursorTimerRef.current = window.setTimeout(() => {
            cursorTimerRef.current = null;
            const pending = pendingCursorRef.current;
            pendingCursorRef.current = null;
            if (pending) {
              lastCursorSentRef.current = Date.now();
              sendJson({
                type: "presence",
                cursor: pending.cursor,
                selectedNodeIds: pending.selectedNodeIds,
              });
            }
          }, CURSOR_THROTTLE_MS - elapsed);
        }
        return;
      }
      if (cursorTimerRef.current !== null) {
        window.clearTimeout(cursorTimerRef.current);
        cursorTimerRef.current = null;
      }
      pendingCursorRef.current = null;
      lastCursorSentRef.current = now;
      sendJson({
        type: "presence",
        cursor,
        selectedNodeIds,
      });
    },
    [enabled, sendJson],
  );

  const broadcastSelection = useCallback(
    (selectedNodeIds: Array<string>) => {
      if (!enabled) {
        return;
      }
      const prev = lastSelectedNodeIdsRef.current;
      if (prev.length === selectedNodeIds.length && prev.every((id, index) => id === selectedNodeIds[index])) {
        return;
      }
      lastSelectedNodeIdsRef.current = selectedNodeIds;
      sendJson({
        type: "presence",
        cursor: lastCursorRef.current,
        selectedNodeIds,
      });
    },
    [enabled, sendJson],
  );

  const broadcastPositions = useCallback(
    (updates: Array<NodePositionUpdate>) => {
      if (!enabled || updates.length === 0) {
        return;
      }
      for (const update of updates) {
        pendingPositionsRef.current.set(update.id, update);
      }
      const elapsed = Date.now() - lastPosSentRef.current;
      if (elapsed >= POSITION_THROTTLE_MS) {
        if (posTimerRef.current !== null) {
          window.clearTimeout(posTimerRef.current);
          posTimerRef.current = null;
        }
        flushPositions();
        return;
      }
      if (posTimerRef.current === null) {
        posTimerRef.current = window.setTimeout(() => {
          posTimerRef.current = null;
          flushPositions();
        }, POSITION_THROTTLE_MS - elapsed);
      }
    },
    [enabled, flushPositions],
  );

  const broadcastDiagram = useCallback(
    (diagram: DiagramSnapshot) => {
      if (!enabled) {
        return;
      }
      pendingDiagramRef.current = sanitizeDiagram(diagram);
      if (diagramTimerRef.current !== null) {
        window.clearTimeout(diagramTimerRef.current);
      }
      diagramTimerRef.current = window.setTimeout(() => {
        diagramTimerRef.current = null;
        const latest = pendingDiagramRef.current;
        pendingDiagramRef.current = null;
        if (!latest) {
          return;
        }
        const previous = lastSyncedDiagramRef.current;
        lastSyncedDiagramRef.current = latest;
        if (!previous) {
          sendOp({ type: "diagram.sync", nodes: latest.nodes, edges: latest.edges });
          return;
        }
        const ops = diffDiagramToOps(previous, latest);
        for (const op of ops) {
          sendOp(op);
        }
      }, DIAGRAM_DEBOUNCE_MS);
    },
    [enabled, sendOp],
  );

  useEffect(() => {
    if (!enabled || !projectId) {
      return;
    }

    let disposed = false;
    let reconnectTimer: number | null = null;
    let heartbeatTimer: number | null = null;
    let reconnectAttempt = 0;

    const connect = () => {
      if (disposed) {
        return;
      }
      setStatus("connecting");
      void callbacksRef.current
        .getAccessToken()
        .catch(() => null)
        .then((token) => {
          if (disposed) {
            return;
          }
          const guestId = token ? "" : readOrCreateGuestSessionId();
          const ws = new WebSocket(buildWebSocketUrl(projectId, token ?? "", shareToken, guestId));
          wsRef.current = ws;

          ws.addEventListener("open", () => {
            if (disposed) {
              ws.close();
              return;
            }
            reconnectAttempt = 0;
            pendingByOpIdRef.current.clear();
            pendingByNodeRef.current.clear();
            setStatus("connected");
            const sanitizedInitial = sanitizeDiagram(callbacksRef.current.getCurrentDiagram());
            lastSyncedDiagramRef.current = sanitizedInitial;
            ws.send(
              JSON.stringify({
                type: "join",
                projectId,
                protocolVersion: COLLAB_PROTOCOL_VERSION,
                user: {
                  userId,
                  name: userName || userEmail.split("@")[0] || "Collaborator",
                  email: userEmail,
                  color: collaboratorColor(userId || userEmail),
                },
                initialDiagram: sanitizedInitial,
              }),
            );
            heartbeatTimer = window.setInterval(() => {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: "ping" }));
              }
            }, HEARTBEAT_MS);
          });

          ws.addEventListener("message", (event) => {
            if (typeof event.data !== "string") {
              return;
            }
            let parsed: unknown;
            try {
              parsed = JSON.parse(event.data);
            } catch {
              return;
            }
            const decoded = decodeServerMessage(parsed);
            if (decoded._tag === "None") {
              logger.warn("[collab] Ignored unrecognized server message:", parsed);
              return;
            }
            const message = decoded.value;

            if (message.type === "snapshot") {
              revisionRef.current = message.revision;
              setPeers([...message.peers]);
              if (message.hasDiagram && message.revision > 0) {
                if (diagramTimerRef.current !== null) {
                  window.clearTimeout(diagramTimerRef.current);
                  diagramTimerRef.current = null;
                  pendingDiagramRef.current = null;
                }
                const incoming = sanitizeDiagram({ nodes: message.nodes, edges: message.edges });
                lastSyncedDiagramRef.current = incoming;
                callbacksRef.current.onRemoteDiagram(incoming);
              }
              return;
            }

            if (message.type === "ack") {
              revisionRef.current = Math.max(revisionRef.current, message.revision);
              clearPendingOp(message.opId);
              return;
            }

            if (message.type === "patch") {
              revisionRef.current = Math.max(revisionRef.current, message.revision);
              const op = filterPendingOpProperties(message.op, pendingByNodeRef.current);
              if (!op) {
                return;
              }
              if (op.type === "nodes.position") {
                lastSyncedDiagramRef.current = applyCollabOperation(lastSyncedDiagramRef.current, op);
                callbacksRef.current.onRemotePositions([...op.updates]);
                return;
              }
              const base = lastSyncedDiagramRef.current ?? sanitizeDiagram(callbacksRef.current.getCurrentDiagram());
              const next = applyCollabOperation(base, op);
              if (!next) {
                return;
              }
              // Keep pending local property values when merging a full diagram.sync fallback.
              if (op.type === "diagram.sync" && pendingByNodeRef.current.size > 0) {
                const prevById = new Map(base.nodes.filter(hasStringId).map((node) => [node.id, node]));
                next.nodes = next.nodes.map((node) => {
                  if (!hasStringId(node)) {
                    return node;
                  }
                  const locked = pendingByNodeRef.current.get(node.id);
                  const prevNode = prevById.get(node.id);
                  if (!locked || !prevNode) {
                    return node;
                  }
                  const merged = { ...node };
                  for (const prop of locked) {
                    if (Object.hasOwn(prevNode, prop)) {
                      merged[prop] = prevNode[prop];
                    }
                  }
                  return merged;
                });
              }
              lastSyncedDiagramRef.current = next;
              callbacksRef.current.onRemoteDiagram(next);
              return;
            }

            if (message.type === "peer_joined") {
              setPeers((current) => [
                ...current.filter((peer) => peer.sessionId !== message.peer.sessionId),
                message.peer,
              ]);
              if (lastCursorRef.current || lastSelectedNodeIdsRef.current.length > 0) {
                sendJson({
                  type: "presence",
                  cursor: lastCursorRef.current,
                  selectedNodeIds: lastSelectedNodeIdsRef.current,
                });
              }
              return;
            }

            if (message.type === "peer_left") {
              setPeers((current) => current.filter((peer) => peer.sessionId !== message.sessionId));
              return;
            }

            if (message.type === "presence") {
              setPeers((current) => {
                const index = current.findIndex((peer) => peer.sessionId === message.peer.sessionId);
                if (index < 0) {
                  return [...current, message.peer];
                }
                const existing = current[index];
                const next = [...current];
                next[index] =
                  message.peer.cursor === null && existing?.cursor
                    ? { ...message.peer, cursor: existing.cursor }
                    : message.peer;
                return next;
              });
            }
          });

          const scheduleReconnect = () => {
            if (heartbeatTimer !== null) {
              window.clearInterval(heartbeatTimer);
              heartbeatTimer = null;
            }
            if (wsRef.current === ws) {
              wsRef.current = null;
            }
            if (disposed) {
              return;
            }
            setStatus("disconnected");
            const delay = Math.min(1000 * 2 ** reconnectAttempt, 10_000);
            reconnectAttempt += 1;
            reconnectTimer = window.setTimeout(connect, delay);
          };

          ws.addEventListener("close", scheduleReconnect);
          ws.addEventListener("error", () => {
            ws.close();
          });
        });
    };

    connect();

    return () => {
      disposed = true;
      if (cursorTimerRef.current !== null) {
        window.clearTimeout(cursorTimerRef.current);
        cursorTimerRef.current = null;
      }
      if (posTimerRef.current !== null) {
        window.clearTimeout(posTimerRef.current);
        posTimerRef.current = null;
      }
      if (diagramTimerRef.current !== null) {
        window.clearTimeout(diagramTimerRef.current);
        diagramTimerRef.current = null;
      }
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (heartbeatTimer !== null) {
        window.clearInterval(heartbeatTimer);
      }
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws) {
        ws.close();
      }
      setPeers([]);
      setStatus("disconnected");
    };
  }, [enabled, projectId, shareToken, userId, userName, userEmail, sendJson, clearPendingOp]);

  return {
    peers,
    status,
    broadcastCursor,
    broadcastSelection,
    broadcastPositions,
    broadcastDiagram,
  };
}
