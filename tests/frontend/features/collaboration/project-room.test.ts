import { describe, expect, it } from "vite-plus/test";

import { ProjectRoom } from "../../../../api/collaboration/project-room";
import {
  COLLAB_PROTOCOL_VERSION,
  collaboratorColor,
  decodeServerMessage,
} from "../../../../src/features/collaboration/collaboration-protocol";
import type { ServerMessage } from "../../../../src/features/collaboration/collaboration-protocol";

describe("collaboration protocol & ProjectRoom", () => {
  it("broadcasts presence cursor updates with matching avatar color to peers", () => {
    const room = new ProjectRoom("proj-1");
    const messagesA: Array<ServerMessage> = [];
    const messagesB: Array<ServerMessage> = [];

    room.handleRawMessage(
      "session-a",
      { userId: "user-a", email: "alice@example.com", name: "Alice", role: "owner" },
      JSON.stringify({
        type: "join",
        projectId: "proj-1",
        protocolVersion: COLLAB_PROTOCOL_VERSION,
        user: { userId: "user-a", name: "Alice", email: "alice@example.com", color: collaboratorColor("user-a") },
      }),
      (msg) => messagesA.push(msg),
    );

    room.handleRawMessage(
      "session-b",
      { userId: "user-b", email: "bob@example.com", name: "Bob", role: "editor" },
      JSON.stringify({
        type: "join",
        projectId: "proj-1",
        protocolVersion: COLLAB_PROTOCOL_VERSION,
        user: { userId: "user-b", name: "Bob", email: "bob@example.com", color: collaboratorColor("user-b") },
      }),
      (msg) => messagesB.push(msg),
    );

    room.handleRawMessage(
      "session-a",
      { userId: "user-a", email: "alice@example.com", name: "Alice", role: "owner" },
      JSON.stringify({
        type: "presence",
        cursor: { x: 240.5, y: 180.25 },
        selectedNodeIds: [],
      }),
      (msg) => messagesA.push(msg),
    );

    const presenceForB = messagesB.find((msg) => msg.type === "presence");
    expect(presenceForB).toBeDefined();
    const decoded = decodeServerMessage(presenceForB);
    expect(decoded._tag).toBe("Some");
    if (decoded._tag === "Some" && decoded.value.type === "presence") {
      expect(decoded.value.peer.cursor).toEqual({ x: 240.5, y: 180.25 });
      expect(decoded.value.peer.color).toBe(collaboratorColor("user-a"));
      expect(decoded.value.peer.name).toBe("Alice");
    }

    const snapshotForB = messagesB.find((msg) => msg.type === "snapshot");
    expect(snapshotForB).toBeDefined();
    if (snapshotForB?.type === "snapshot") {
      expect(snapshotForB.peers[0]?.color).toBe(collaboratorColor("user-a"));
    }
  });

  it("preserves last known cursor position when a connected peer sends null cursor", () => {
    const room = new ProjectRoom("proj-2");
    const messagesB: Array<ServerMessage> = [];

    room.handleRawMessage(
      "session-a",
      { userId: "user-a", email: "alice@example.com", name: "Alice", role: "owner" },
      JSON.stringify({
        type: "join",
        projectId: "proj-2",
        protocolVersion: COLLAB_PROTOCOL_VERSION,
        user: { userId: "user-a", name: "Alice", email: "alice@example.com", color: collaboratorColor("user-a") },
      }),
      () => {},
    );
    room.handleRawMessage(
      "session-b",
      { userId: "user-b", email: "bob@example.com", name: "Bob", role: "editor" },
      JSON.stringify({
        type: "join",
        projectId: "proj-2",
        protocolVersion: COLLAB_PROTOCOL_VERSION,
        user: { userId: "user-b", name: "Bob", email: "bob@example.com", color: collaboratorColor("user-b") },
      }),
      (msg) => messagesB.push(msg),
    );

    room.handleRawMessage(
      "session-a",
      { userId: "user-a", email: "alice@example.com", name: "Alice", role: "owner" },
      JSON.stringify({ type: "presence", cursor: { x: 120, y: 340 }, selectedNodeIds: [] }),
      () => {},
    );
    room.handleRawMessage(
      "session-a",
      { userId: "user-a", email: "alice@example.com", name: "Alice", role: "owner" },
      JSON.stringify({ type: "presence", cursor: null, selectedNodeIds: [] }),
      () => {},
    );

    const lastPresence = messagesB.filter((msg) => msg.type === "presence").at(-1);
    expect(lastPresence).toBeDefined();
    if (lastPresence?.type === "presence") {
      expect(lastPresence.peer.cursor).toEqual({ x: 120, y: 340 });
    }
  });

  it("strips ephemeral selected and dragging flags from stored diagram snapshots", () => {
    const room = new ProjectRoom("proj-3");
    room.handleRawMessage(
      "session-a",
      { userId: "user-a", email: "alice@example.com", name: "Alice", role: "owner" },
      JSON.stringify({
        type: "join",
        projectId: "proj-3",
        protocolVersion: COLLAB_PROTOCOL_VERSION,
        user: { userId: "user-a", name: "Alice", email: "alice@example.com", color: collaboratorColor("user-a") },
        initialDiagram: {
          nodes: [{ id: "n1", position: { x: 10, y: 20 }, selected: true, dragging: true }],
          edges: [{ id: "e1", source: "n1", target: "n2", selected: true }],
        },
      }),
      () => {},
    );

    const snapshot = room.currentSnapshot;
    expect(snapshot).not.toBeNull();
    expect(snapshot?.nodes[0]).toEqual({ id: "n1", position: { x: 10, y: 20 } });
    expect(snapshot?.edges[0]).toEqual({ id: "e1", source: "n1", target: "n2" });
  });
});
