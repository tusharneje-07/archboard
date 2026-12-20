import { z } from "zod";

import { metadataSchema } from "../../lib/validation";
export type CompressedProjectPayload = {
  codec: "deflate";
  data: string;
  originalSize: number;
};

export const remoteProjectSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
  presentation: z.boolean().optional(),
  nodeCount: z.number(),
  compression: z.object({ codec: z.literal("deflate"), data: z.string(), originalSize: z.number() }),
  workspaceId: z.string().nullable().optional(),
});
export type RemoteProject = z.infer<typeof remoteProjectSchema>;

export type ProjectLimitError = Error & { status: number; limit?: number; count?: number };
import { authenticatedProjectRequest } from "./projectRequest";
import type { ProjectRequestOptions } from "./projectRequest";
export { authenticatedProjectRequest } from "./projectRequest";

export const listRemoteProjects = (getAccessToken: () => Promise<string | null>, options: ProjectRequestOptions = {}) =>
  authenticatedProjectRequest(
    z.looseObject({
      ok: z.literal(true),
      limit: z.number().nullable(),
      count: z.number(),
      projects: z.array(remoteProjectSchema),
    }),
    getAccessToken,
    "/api/projects",
    options,
  );

export const saveRemoteProject = (
  getAccessToken: () => Promise<string | null>,
  project: RemoteProject,
  options: ProjectRequestOptions = {},
) =>
  authenticatedProjectRequest(
    z.looseObject({ ok: z.literal(true), project: remoteProjectSchema }),
    getAccessToken,
    "/api/projects",
    {
      ...options,
      method: "POST",
      body: JSON.stringify(project),
    },
  );

export const deleteRemoteProjects = (getAccessToken: () => Promise<string | null>, ids: Array<string>) =>
  authenticatedProjectRequest(
    z.looseObject({ ok: z.literal(true), deleted: z.number() }),
    getAccessToken,
    "/api/projects",
    {
      method: "DELETE",
      body: JSON.stringify({ ids }),
    },
  );

export type ShareFormat = "png" | "svg";
export type ProjectShare = { format: ShareFormat; url: string; revision: string; publishedAt: number };

export const getProjectShares = (getAccessToken: () => Promise<string | null>, projectId: string) =>
  authenticatedProjectRequest(
    z.looseObject({
      ok: z.literal(true),
      shares: z.array(
        z.looseObject({
          format: z.union([z.literal("png"), z.literal("svg")]),
          url: z.string(),
          revision: z.string(),
          publishedAt: z.number(),
        }),
      ),
    }),
    getAccessToken,
    `/api/project-share?projectId=${encodeURIComponent(projectId)}`,
  );

export const publishProjectShare = (
  getAccessToken: () => Promise<string | null>,
  payload: { projectId: string; format: ShareFormat; data: string; revision: string; sourceUpdatedAt: number },
) =>
  authenticatedProjectRequest(
    z.looseObject({
      ok: z.literal(true),
      share: z.looseObject({
        format: z.union([z.literal("png"), z.literal("svg")]),
        url: z.string(),
        revision: z.string(),
        publishedAt: z.number(),
      }),
    }),
    getAccessToken,
    "/api/project-share",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );

export const deleteProjectShare = (
  getAccessToken: () => Promise<string | null>,
  projectId: string,
  format: ShareFormat,
) =>
  authenticatedProjectRequest(
    z.looseObject({ ok: z.literal(true), deleted: z.boolean() }),
    getAccessToken,
    "/api/project-share",
    {
      method: "DELETE",
      body: JSON.stringify({ projectId, format }),
    },
  );

export type LiveShareSettings = { enabled: boolean; tools: boolean; sharePath: string };

export const getLiveShareSettings = (getAccessToken: () => Promise<string | null>, projectId: string) =>
  authenticatedProjectRequest(
    z.looseObject({ enabled: z.boolean(), tools: z.boolean(), sharePath: z.string() }),
    getAccessToken,
    `/api/live-presentation?projectId=${encodeURIComponent(projectId)}`,
  );

export const setLiveShareSettings = (
  getAccessToken: () => Promise<string | null>,
  projectId: string,
  enabled: boolean,
  tools: boolean,
) =>
  authenticatedProjectRequest(
    z.looseObject({ enabled: z.boolean(), tools: z.boolean(), sharePath: z.string() }),
    getAccessToken,
    "/api/live-presentation",
    {
      method: "POST",
      body: JSON.stringify({ projectId, enabled, tools }),
    },
  );

export type LivePresentationPayload = {
  ok: true;
  name: string;
  presentation: boolean;
  nodes: Array<unknown>;
  edges: Array<unknown>;
};

export async function fetchLivePresentation(shareId: string): Promise<LivePresentationPayload> {
  const response = await fetch(`/live/presentation/${encodeURIComponent(shareId)}?response=json`, {
    headers: { Accept: "application/json" },
  });
  const payload = metadataSchema.parse(
    await response.json().catch(() => ({ ok: false, error: "Presentation server returned invalid data." })),
  );
  if (!response.ok || !payload.ok) {
    throw new Error(
      typeof payload.error === "string" && payload.error
        ? payload.error
        : `Presentation request failed (${response.status}).`,
    );
  }
  return z
    .object({
      ok: z.literal(true),
      name: z.string(),
      presentation: z.boolean(),
      nodes: z.array(z.unknown()),
      edges: z.array(z.unknown()),
    })
    .parse(payload);
}
