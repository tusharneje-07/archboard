import { afterAll, afterEach, describe, expect, it, vi } from "vite-plus/test";

import collaboratorsHandler from "../../api/_project-collaborators.js";
import projectsHandler from "../../api/_projects.js";
import { isRecord } from "../../src/lib/validation.js";

vi.mock("../../api/_env.js", () => ({
  isDev: true,
  devProfileHash: "098f6bcd4621d373cade4e832627b4f6",
  devUserId: "link-owner",
  devUserEmail: "owner@example.test",
  workosClientId: "",
  getWorkosClientId: () => "",
  getWorkosApiKey: () => "",
  getEnv: () => "",
  setRuntimeEnv: () => {},
  workosApiBaseUrl: "https://example.test",
}));

vi.stubEnv("ARCHBOARD_DEV_DB_PATH", ":memory:");

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(() => {
  vi.unstubAllEnvs();
});

async function call(
  route: typeof projectsHandler,
  method: string,
  url: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const response = {
    statusCode: 0,
    setHeader: vi.fn(),
    end: vi.fn<(payload?: string | Buffer) => void>(),
  };
  await route({ method, url, headers, body }, response);
  const text = response.end.mock.calls[0]?.[0]?.toString() ?? "";
  const parsed: unknown = text ? JSON.parse(text) : null;
  return { status: response.statusCode, body: isRecord(parsed) ? parsed : null };
}

function readLink(body: ReturnType<typeof Object> | null) {
  if (!isRecord(body) || !isRecord(body.link)) {
    throw new Error("Expected link response object.");
  }
  return {
    enabled: body.link.enabled === true,
    token: typeof body.link.token === "string" ? body.link.token : "",
    sharePath: typeof body.link.sharePath === "string" ? body.link.sharePath : "",
    aclVersion: typeof body.aclVersion === "number" ? body.aclVersion : -1,
  };
}

function makeProject(id: string, name: string) {
  return {
    id,
    name,
    createdAt: 1,
    updatedAt: 2,
    nodeCount: 0,
    compression: { codec: "deflate", data: "", originalSize: 0 },
  };
}

describe("prod collaboration share links", () => {
  it("enables, scopes, rotates, and disables DB-backed share links", async () => {
    const projectA = makeProject("collab-link-a", "Shared A");
    const projectB = makeProject("collab-link-b", "Private B");
    expect((await call(projectsHandler, "POST", "/api/projects", projectA)).status).toBe(200);
    expect((await call(projectsHandler, "POST", "/api/projects", projectB)).status).toBe(200);

    // Enable editor share link for project A only.
    const enabled = await call(collaboratorsHandler, "POST", "/api/project-collaborators", {
      action: "link",
      projectId: projectA.id,
      enabled: true,
      role: "editor",
    });
    expect(enabled.status).toBe(200);
    const enabledLink = readLink(enabled.body);
    expect(enabledLink.token.length).toBeGreaterThan(10);
    expect(enabledLink.sharePath).toBe(`/project/${projectA.id}?share=${encodeURIComponent(enabledLink.token)}`);

    // Read & save project A with the share token.
    const readA = await call(
      projectsHandler,
      "GET",
      `/api/projects?projectId=${projectA.id}&share=${encodeURIComponent(enabledLink.token)}`,
    );
    expect(readA.status).toBe(200);
    expect(readA.body).toMatchObject({ project: { id: projectA.id } });

    const saveA = await call(
      projectsHandler,
      "POST",
      `/api/projects?share=${encodeURIComponent(enabledLink.token)}`,
      { ...projectA, name: "Edited by guest", updatedAt: 10 },
      {
        "x-archboard-share-token": enabledLink.token,
        "x-archboard-acl-version": String(enabledLink.aclVersion),
      },
    );
    expect(saveA.status).toBe(200);
    expect(saveA.body).toMatchObject({ project: { name: "Edited by guest" } });

    // Token must NOT grant access to project B.
    const readB = await call(
      projectsHandler,
      "GET",
      `/api/projects?projectId=${projectB.id}&share=${encodeURIComponent(enabledLink.token)}`,
    );
    expect(readB.status).toBe(404);
    const saveB = await call(
      projectsHandler,
      "POST",
      `/api/projects?share=${encodeURIComponent(enabledLink.token)}`,
      projectB,
    );
    expect(saveB.status).toBe(403);

    // Rotate invalidates the old token.
    const rotated = await call(collaboratorsHandler, "POST", "/api/project-collaborators", {
      action: "link",
      projectId: projectA.id,
      enabled: true,
      regenerate: true,
    });
    const rotatedLink = readLink(rotated.body);
    expect(rotatedLink.token).not.toBe(enabledLink.token);
    expect(
      (
        await call(
          projectsHandler,
          "GET",
          `/api/projects?projectId=${projectA.id}&share=${encodeURIComponent(enabledLink.token)}`,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await call(
          projectsHandler,
          "GET",
          `/api/projects?projectId=${projectA.id}&share=${encodeURIComponent(rotatedLink.token)}`,
        )
      ).status,
    ).toBe(200);

    // Disable revokes access.
    const disabled = await call(collaboratorsHandler, "POST", "/api/project-collaborators", {
      action: "link",
      projectId: projectA.id,
      enabled: false,
    });
    expect(disabled.status).toBe(200);
    expect(readLink(disabled.body).enabled).toBe(false);
    expect(
      (
        await call(
          projectsHandler,
          "GET",
          `/api/projects?projectId=${projectA.id}&share=${encodeURIComponent(rotatedLink.token)}`,
        )
      ).status,
    ).toBe(404);
  });
});
