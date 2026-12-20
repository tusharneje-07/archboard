import type { Edge, Node } from "@xyflow/react";
import { useEffect, useRef, useState } from "react";

import { useLatestValue } from "@/components/useLatestValue";
import type { EdgeData, NodeData, Project } from "@/features/diagram/types";

import { logger } from "../../../scripts/logger.mjs";
import { createLatestProjectSave } from "./latestProjectSave";
import type { ProjectSaveOptions } from "./latestProjectSave";
import { createProjectSaveSchedule } from "./projectSaveSchedule";
import { readActiveProject, saveActiveDiagram } from "./projectStorage";
import { observeProjectSyncLifecycle } from "./projectSyncLifecycle";
import type { ProjectSyncStatus } from "./projectSyncRetry";

type PersistenceOptions = {
  projectId: string;
  nodes: Array<Node<NodeData>>;
  edges: Array<Edge<EdgeData>>;
  setDiagram: (nodes: Array<Node<NodeData>>, edges: Array<Edge<EdgeData>>) => void;
  syncProjectToRemote: (project: Project, signal: AbortSignal, options: ProjectSaveOptions) => Promise<void>;
};

type DiagramEdit = Pick<PersistenceOptions, "projectId" | "nodes" | "edges">;

function persistDiagram(edit: DiagramEdit) {
  saveActiveDiagram(edit.projectId, edit.nodes, edit.edges);
  const active = readActiveProject();
  return active?.project.id === edit.projectId ? active.project : undefined;
}

export function useProjectPersistence(options: PersistenceOptions) {
  const { projectId, nodes, edges, setDiagram, syncProjectToRemote } = options;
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
    const schedule = createProjectSaveSchedule<DiagramEdit>((edit, keepalive) => {
      const project = cached?.edit === edit ? cached.project : persistDiagram(edit);
      if (!project) {
        return;
      }
      cached = { edit, project };
      if (keepalive) {
        session.flushKeepalive(project);
      } else {
        session.submit(project);
      }
    });
    worker.current = session;
    scheduler.current = schedule;
    const flushLocal = () => {
      persistDiagram(latest.current);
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
  }, [projectId, syncProjectToRemote]);
  useEffect(() => {
    setDiagram(nodes, edges);
    worker.current?.markDirty();
    scheduler.current?.submit({ projectId, nodes, edges });
  }, [nodes, edges, projectId, setDiagram, syncProjectToRemote]);
  return status;
}
