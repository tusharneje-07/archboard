import { Effect, Schema } from "effect";

import { remoteProjectSchema } from "../../lib/projectContract";
import type { RemoteProject } from "../../lib/projectContract";
import { projectRequest, ProjectRequestError, readResponseMetadata } from "./projectRequest";
import type { WorkspaceState } from "./types";

export const getRemoteWorkspaceState = (getAccessToken: () => Promise<string | null>) =>
  projectRequest(Schema.Struct({ ok: Schema.Literal(true), state: Schema.Unknown }), getAccessToken, "/api/workspaces");

export const saveRemoteWorkspaceState = (getAccessToken: () => Promise<string | null>, state: WorkspaceState) =>
  projectRequest(Schema.Struct({ ok: Schema.Literal(true) }), getAccessToken, "/api/workspaces", {
    method: "PUT",
    body: JSON.stringify(state),
  });

export const listRemoteProjects = (getAccessToken: () => Promise<string | null>) =>
  projectRequest(
    Schema.Struct({
      ok: Schema.Literal(true),
      limit: Schema.NullOr(Schema.Finite),
      count: Schema.Finite,
      projects: Schema.mutable(Schema.Array(remoteProjectSchema)),
      sharedProjects: Schema.optional(Schema.mutable(Schema.Array(remoteProjectSchema))),
    }),
    getAccessToken,
    "/api/projects",
  );

export const getRemoteProject = (getAccessToken: () => Promise<string | null>, projectId: string) =>
  projectRequest(
    Schema.Struct({
      ok: Schema.Literal(true),
      project: remoteProjectSchema,
    }),
    getAccessToken,
    `/api/projects?projectId=${encodeURIComponent(projectId)}`,
  );

const collaboratorSchema = Schema.Struct({
  email: Schema.String,
  userId: Schema.NullOr(Schema.String),
  role: Schema.Literals(["viewer", "editor"]),
  createdAt: Schema.Finite,
});
export type ProjectCollaborator = typeof collaboratorSchema.Type;

export const getProjectCollaborators = (getAccessToken: () => Promise<string | null>, projectId: string) =>
  projectRequest(
    Schema.Struct({
      ok: Schema.Literal(true),
      canManage: Schema.Boolean,
      collaborators: Schema.mutable(Schema.Array(collaboratorSchema)),
    }),
    getAccessToken,
    `/api/project-collaborators?projectId=${encodeURIComponent(projectId)}`,
  );

export const addProjectCollaborator = (
  getAccessToken: () => Promise<string | null>,
  projectId: string,
  email: string,
) =>
  projectRequest(
    Schema.Struct({
      ok: Schema.Literal(true),
      collaborator: collaboratorSchema,
    }),
    getAccessToken,
    "/api/project-collaborators",
    {
      method: "POST",
      body: JSON.stringify({ projectId, email }),
    },
  );

export const updateProjectCollaborator = (
  getAccessToken: () => Promise<string | null>,
  projectId: string,
  email: string,
  role: ProjectCollaborator["role"],
) =>
  projectRequest(
    Schema.Struct({ ok: Schema.Literal(true), collaborator: collaboratorSchema }),
    getAccessToken,
    "/api/project-collaborators",
    { method: "PATCH", body: JSON.stringify({ projectId, email, role }) },
  );

export const removeProjectCollaborator = (
  getAccessToken: () => Promise<string | null>,
  projectId: string,
  email: string,
) =>
  projectRequest(
    Schema.Struct({ ok: Schema.Literal(true), deleted: Schema.Boolean }),
    getAccessToken,
    "/api/project-collaborators",
    {
      method: "DELETE",
      body: JSON.stringify({ projectId, email }),
    },
  );

export const saveRemoteProject = (
  getAccessToken: () => Promise<string | null>,
  project: RemoteProject,
  options: Pick<RequestInit, "keepalive"> = {},
) =>
  projectRequest(
    Schema.Struct({ ok: Schema.Literal(true), project: remoteProjectSchema }),
    getAccessToken,
    "/api/projects",
    {
      ...options,
      method: "POST",
      body: JSON.stringify(project),
    },
  );

export const deleteRemoteProjects = (getAccessToken: () => Promise<string | null>, ids: Array<string>) =>
  projectRequest(Schema.Struct({ ok: Schema.Literal(true), deleted: Schema.Finite }), getAccessToken, "/api/projects", {
    method: "DELETE",
    body: JSON.stringify({ ids }),
  });

export const shareFormatSchema = Schema.Literals(["png", "svg"]);
export type ShareFormat = typeof shareFormatSchema.Type;
const projectShareSchema = Schema.Struct({
  format: shareFormatSchema,
  url: Schema.String,
  revision: Schema.String,
  publishedAt: Schema.Finite,
});

export const getProjectShares = (getAccessToken: () => Promise<string | null>, projectId: string) =>
  projectRequest(
    Schema.Struct({
      ok: Schema.Literal(true),
      shares: Schema.mutable(Schema.Array(projectShareSchema)),
    }),
    getAccessToken,
    `/api/project-share?projectId=${encodeURIComponent(projectId)}`,
  );

export const saveProjectShare = (
  getAccessToken: () => Promise<string | null>,
  payload: { projectId: string; format: ShareFormat; data: string; revision: string; sourceUpdatedAt: number },
) =>
  projectRequest(
    Schema.Struct({
      ok: Schema.Literal(true),
      share: projectShareSchema,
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
  projectRequest(
    Schema.Struct({ ok: Schema.Literal(true), deleted: Schema.Boolean }),
    getAccessToken,
    "/api/project-share",
    {
      method: "DELETE",
      body: JSON.stringify({ projectId, format }),
    },
  );

const liveSettingsSchema = Schema.Struct({ enabled: Schema.Boolean, tools: Schema.Boolean, sharePath: Schema.String });

export const getLiveShareSettings = (getAccessToken: () => Promise<string | null>, projectId: string) =>
  projectRequest(
    liveSettingsSchema,
    getAccessToken,
    `/api/live-presentation?projectId=${encodeURIComponent(projectId)}`,
  );

export const setLiveShareSettings = (
  getAccessToken: () => Promise<string | null>,
  projectId: string,
  enabled: boolean,
  tools: boolean,
) =>
  projectRequest(liveSettingsSchema, getAccessToken, "/api/live-presentation", {
    method: "POST",
    body: JSON.stringify({ projectId, enabled, tools }),
  });

export function confirmLiveShareSettings(
  getAccessToken: () => Promise<string | null>,
  projectId: string,
  enabled: boolean,
  tools: boolean,
) {
  return Effect.gen(function* () {
    const update = yield* Effect.result(setLiveShareSettings(getAccessToken, projectId, enabled, tools));
    if (update._tag === "Success") {
      return { settings: update.success, warning: "" };
    }
    const settings = yield* getLiveShareSettings(getAccessToken, projectId);
    return { settings, warning: update.failure.message };
  }).pipe(Effect.withSpan("project.confirmLiveShareSettings"));
}

const livePresentationSchema = Schema.Struct({
  ok: Schema.Literal(true),
  name: Schema.String,
  presentation: Schema.Boolean,
  nodes: Schema.Array(Schema.Unknown),
  edges: Schema.Array(Schema.Unknown),
});

export function fetchLivePresentation(shareId: string) {
  return Effect.gen(function* () {
    const response = yield* Effect.tryPromise({
      try: (signal) =>
        fetch(`/live/presentation/${encodeURIComponent(shareId)}?response=json`, {
          headers: { Accept: "application/json" },
          signal,
        }),
      catch: (cause) => new ProjectRequestError({ message: "Presentation request failed.", cause }),
    }).pipe(Effect.withSpan("presentation.fetch"));
    const payload = yield* readResponseMetadata(response);
    if (!response.ok || !payload.ok) {
      return yield* new ProjectRequestError({
        message:
          typeof payload.error === "string" && payload.error
            ? payload.error
            : `Presentation request failed (${response.status}).`,
      });
    }
    return yield* Schema.decodeUnknownEffect(livePresentationSchema)(payload).pipe(
      Effect.mapError(
        (cause) => new ProjectRequestError({ message: "Presentation server returned invalid data.", cause }),
      ),
    );
  }).pipe(Effect.withSpan("presentation.load"));
}
