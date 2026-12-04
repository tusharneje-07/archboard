export type CompressedProjectPayload = {
  codec: "deflate";
  data: string;
  originalSize: number;
};

export type RemoteProject = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  presentation?: boolean;
  nodeCount: number;
  compression: CompressedProjectPayload;
  workspaceId?: string | null;
};

export type ProjectLimitError = Error & { status: number; limit?: number; count?: number };
type AccessTokenOptions = { forceRefresh?: boolean };
type GetAccessToken = (options?: AccessTokenOptions) => Promise<string | null>;

export async function authenticatedProjectRequest<T>(
  getAccessToken: GetAccessToken,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  let token: string | null = null;
  try {
    token = await getAccessToken();
  } catch (error) {
    try {
      token = await getAccessToken({ forceRefresh: true });
    } catch {
      throw Object.assign(
        new Error(
          `Authentication failed before project request: ${error instanceof Error ? error.message : "could not obtain access token"}`,
        ),
        { status: 401 },
      );
    }
  }
  if (!token) {
    token = await getAccessToken({ forceRefresh: true }).catch(() => null);
  }
  if (!token)
    throw Object.assign(new Error("Authentication required: WorkOS returned no access token."), { status: 401 });

  const request = async (accessToken: string) => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${accessToken}`);
    console.debug("[Archboard auth] project request", {
      path,
      tokenPresent: accessToken.length > 0,
      tokenPrefix: accessToken.slice(0, 12),
    });
    if (init.body) headers.set("Content-Type", "application/json");
    const response = await fetch(path, { ...init, headers });
    const payload = (await response
      .json()
      .catch(() => ({ ok: false, error: "Project server returned invalid data." }))) as {
      ok?: boolean;
      error?: string;
      limit?: number;
      count?: number;
    } & T;
    return { response, payload };
  };

  let result = await request(token);
  if (result.response.status === 401) {
    const refreshedToken = await getAccessToken({ forceRefresh: true }).catch(() => null);
    if (refreshedToken) result = await request(refreshedToken);
  }
  const { response, payload } = result;
  if (!response.ok) {
    console.error("[Archboard auth] project server response", { path, status: response.status, payload });
    const serverError = typeof payload.error === "string" ? payload.error.trim() : "";
    const error = Object.assign(
      new Error(serverError || `Project server rejected ${path} (HTTP ${response.status}).`),
      {
        status: response.status,
        limit: payload.limit,
        count: payload.count,
      },
    ) as ProjectLimitError;
    throw error;
  }
  return payload;
}

export const listRemoteProjects = (getAccessToken: () => Promise<string | null>) =>
  authenticatedProjectRequest<{ ok: true; limit: number; count: number; projects: RemoteProject[] }>(
    getAccessToken,
    "/api/projects",
  );

export const saveRemoteProject = (getAccessToken: () => Promise<string | null>, project: RemoteProject) =>
  authenticatedProjectRequest<{ ok: true; project: RemoteProject }>(getAccessToken, "/api/projects", {
    method: "POST",
    body: JSON.stringify(project),
  });

export const deleteRemoteProjects = (getAccessToken: () => Promise<string | null>, ids: string[]) =>
  authenticatedProjectRequest<{ ok: true; deleted: number }>(getAccessToken, "/api/projects", {
    method: "DELETE",
    body: JSON.stringify({ ids }),
  });

export type ShareFormat = "png" | "svg";
export type ProjectShare = { format: ShareFormat; url: string; revision: string; publishedAt: number };

export const getProjectShares = (getAccessToken: () => Promise<string | null>, projectId: string) =>
  authenticatedProjectRequest<{ ok: true; shares: ProjectShare[] }>(
    getAccessToken,
    `/api/project-share?projectId=${encodeURIComponent(projectId)}`,
  );

export const publishProjectShare = (
  getAccessToken: () => Promise<string | null>,
  payload: { projectId: string; format: ShareFormat; data: string; revision: string; sourceUpdatedAt: number },
) =>
  authenticatedProjectRequest<{ ok: true; share: ProjectShare }>(getAccessToken, "/api/project-share", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const deleteProjectShare = (
  getAccessToken: () => Promise<string | null>,
  projectId: string,
  format: ShareFormat,
) =>
  authenticatedProjectRequest<{ ok: true; deleted: boolean }>(getAccessToken, "/api/project-share", {
    method: "DELETE",
    body: JSON.stringify({ projectId, format }),
  });

export type LiveShareSettings = { enabled: boolean; tools: boolean; sharePath: string };

export const getLiveShareSettings = (getAccessToken: () => Promise<string | null>, projectId: string) =>
  authenticatedProjectRequest<LiveShareSettings>(
    getAccessToken,
    `/api/live-presentation?projectId=${encodeURIComponent(projectId)}`,
  );

export const setLiveShareSettings = (
  getAccessToken: () => Promise<string | null>,
  projectId: string,
  enabled: boolean,
  tools: boolean,
) =>
  authenticatedProjectRequest<LiveShareSettings>(getAccessToken, "/api/live-presentation", {
    method: "POST",
    body: JSON.stringify({ projectId, enabled, tools }),
  });

export type LivePresentationPayload = {
  ok: true;
  name: string;
  presentation: boolean;
  nodes: unknown[];
  edges: unknown[];
};

export async function fetchLivePresentation(shareId: string): Promise<LivePresentationPayload> {
  const response = await fetch(`/live/presentation/${encodeURIComponent(shareId)}?response=json`, {
    headers: { Accept: "application/json" },
  });
  const payload = (await response
    .json()
    .catch(() => ({ ok: false, error: "Presentation server returned invalid data." }))) as {
    ok?: boolean;
    error?: string;
  } & Partial<LivePresentationPayload>;
  if (!response.ok || !payload.ok)
    throw new Error(payload.error || `Presentation request failed (${response.status}).`);
  return payload as LivePresentationPayload;
}
