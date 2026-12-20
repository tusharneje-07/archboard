import type { Edge, Node } from "@xyflow/react";
import { useEffect, useRef } from "react";

import { useLatestValue } from "@/components/useLatestValue";
import type { EdgeData, NodeData, Project } from "@/features/diagram/types";

import { logger } from "../../../scripts/logger.mjs";
import { createLatestProjectSave } from "./latestProjectSave";
import { readActiveProject, saveActiveDiagram } from "./projectStorage";

const AUTOSAVE_DEBOUNCE_MS = 350;
type PersistenceOptions = {
  projectId: string;
  nodes: Array<Node<NodeData>>;
  edges: Array<Edge<EdgeData>>;
  setDiagram: (nodes: Array<Node<NodeData>>, edges: Array<Edge<EdgeData>>) => void;
  syncProjectToRemote: (project: Project, signal: AbortSignal) => Promise<void>;
};

export function useProjectPersistence(options: PersistenceOptions) {
  const { projectId, nodes, edges, setDiagram, syncProjectToRemote } = options;
  const latest = useRef(options);
  useLatestValue(latest, options);
  const worker = useRef<ReturnType<typeof createLatestProjectSave<Project>> | null>(null);
  useEffect(() => {
    const session = createLatestProjectSave(syncProjectToRemote, (error) => logger.warn("Project sync failed:", error));
    worker.current = session;
    return () => {
      worker.current = null;
      void session.close();
    };
  }, [projectId, syncProjectToRemote]);
  useEffect(() => {
    setDiagram(nodes, edges);
    const timer = window.setTimeout(() => {
      saveActiveDiagram(projectId, nodes, edges);
      const active = readActiveProject();
      if (active?.project.id === projectId) {
        worker.current?.submit(active.project);
      }
    }, AUTOSAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [nodes, edges, projectId, setDiagram, syncProjectToRemote]);
  useEffect(() => {
    const flush = () => {
      const current = latest.current;
      saveActiveDiagram(current.projectId, current.nodes, current.edges);
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);
}
