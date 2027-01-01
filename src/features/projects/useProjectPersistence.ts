import type { Edge, Node } from "@xyflow/react";
import type { RefObject } from "react";
import { useEffect, useRef, useState } from "react";

import { useLatestValue } from "@/components/useLatestValue";
import type { EdgeData, NodeData, Project } from "@/features/diagram/types";
import { logger } from "@/lib/logger";

import { createLatestProjectSave } from "./latestProjectSave";
import type { ProjectSave } from "./latestProjectSave";
import { createProjectSaveSchedule, LOCAL_PROJECT_SAVE_IDLE_MS } from "./projectSaveSchedule";
import { saveActiveDiagram } from "./projectStorage";
import { observeProjectSyncLifecycle } from "./projectSyncLifecycle";
import type { ProjectSyncStatus } from "./projectSyncRetry";

type PersistenceOptions = {
  projectId: string;
  referenceImage: Project["referenceImage"];
  nodes: Array<Node<NodeData>>;
  edges: Array<Edge<EdgeData>>;
  setDiagram: (nodes: Array<Node<NodeData>>, edges: Array<Edge<EdgeData>>) => void;
  syncProjectToRemote: ProjectSave<Project>;
  localDatabase: boolean;
  skipNextCloudSaveRef?: RefObject<boolean>;
};

type DiagramEdit = Pick<PersistenceOptions, "projectId" | "nodes" | "edges" | "referenceImage">;

const EPHEMERAL_NODE_KEYS = new Set(["selected", "dragging"]);
const EPHEMERAL_EDGE_KEYS = new Set(["selected"]);

function stripKeys(value: Node<NodeData> | Edge<EdgeData>, keys: ReadonlySet<string>) {
  return Object.fromEntries(Object.entries(value).filter(([key]) => !keys.has(key)));
}

function serializePersistedDiagram(edit: DiagramEdit): string {
  return JSON.stringify({
    projectId: edit.projectId,
    nodes: edit.nodes.map((node) => stripKeys(node, EPHEMERAL_NODE_KEYS)),
    edges: edit.edges.map((edge) => stripKeys(edge, EPHEMERAL_EDGE_KEYS)),
    referenceImage: edit.referenceImage ?? null,
  });
}

function persistDiagram(edit: DiagramEdit) {
  return saveActiveDiagram(edit.projectId, edit.nodes, edit.edges, edit.referenceImage);
}

export function useProjectPersistence(options: PersistenceOptions) {
  const {
    projectId,
    nodes,
    edges,
    referenceImage,
    setDiagram,
    syncProjectToRemote,
    localDatabase,
    skipNextCloudSaveRef,
  } = options;
  const [status, setStatus] = useState<ProjectSyncStatus>("idle");
  const latest = useRef(options);
  useLatestValue(latest, options);
  const scheduler = useRef<ReturnType<typeof createProjectSaveSchedule<DiagramEdit>> | null>(null);
  const worker = useRef<ReturnType<typeof createLatestProjectSave<Project>> | null>(null);
  useEffect(() => {
    const session = createLatestProjectSave(
      syncProjectToRemote,
      (error) => logger.warn("Project sync failed:", error),
      {
        onStatusChange: setStatus,
        isOnline: () => navigator.onLine,
      },
    );
    let cached: { edit: DiagramEdit; project: Project } | undefined;
    const schedule = createProjectSaveSchedule<DiagramEdit>(
      (edit, keepalive) => {
        const project = cached?.edit === edit ? cached.project : persistDiagram(edit);
        if (!project) {
          session.storageFailed();
          return;
        }
        cached = { edit, project };
        if (keepalive) {
          session.flushKeepalive(project);
        } else {
          session.submit(project);
        }
      },
      localDatabase ? LOCAL_PROJECT_SAVE_IDLE_MS : undefined,
    );
    worker.current = session;
    scheduler.current = schedule;
    const flushLocal = () => {
      const project = persistDiagram(latest.current);
      if (localDatabase && project) {
        session.flushKeepalive(project);
      }
    };
    const cleanup = observeProjectSyncLifecycle(
      window,
      document,
      () => schedule.flush(true),
      () => {
        if (!schedule.flushPending()) {
          session.retryNow();
        }
      },
    );
    return () => {
      cleanup();
      schedule.close();
      scheduler.current = null;
      worker.current = null;
      flushLocal();
      void session.close();
    };
  }, [projectId, syncProjectToRemote, localDatabase]);
  const lastContentRef = useRef<{ projectId: string; key: string } | null>(null);
  useEffect(() => {
    setDiagram(nodes, edges);
    const edit: DiagramEdit = { projectId, nodes, edges, referenceImage };
    const key = serializePersistedDiagram(edit);
    const previous = lastContentRef.current;

    // Skip saving the untouched initial snapshot (also handles React StrictMode double-mount).
    if (!previous || previous.projectId !== projectId) {
      lastContentRef.current = { projectId, key };
      return;
    }

    // Remote WebSocket edits are already committed by the collaboration server.
    if (skipNextCloudSaveRef?.current) {
      skipNextCloudSaveRef.current = false;
      lastContentRef.current = { projectId, key };
      persistDiagram(edit);
      return;
    }

    // Ignore ephemeral selection-only or mid-drag updates so they do not trigger database writes.
    if (key === previous.key || nodes.some((node) => node.dragging)) {
      return;
    }

    lastContentRef.current = { projectId, key };
    // Keep a browser recovery copy, then write local development edits straight to its database.
    const project = persistDiagram(edit);
    if (!project) {
      worker.current?.storageFailed();
      return;
    }
    worker.current?.markDirty();
    scheduler.current?.submit(edit);
  }, [nodes, edges, referenceImage, projectId, setDiagram, syncProjectToRemote, localDatabase, skipNextCloudSaveRef]);
  return status;
}
