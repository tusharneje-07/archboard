import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { logger } from "../../../../scripts/logger.mjs";
import { listRemoteProjects } from "../../../../src/features/projects/project-api";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("remote project response validation", () => {
  it("accepts the development server's JSON null for an unlimited project limit", async () => {
    vi.spyOn(logger, "debug").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ ok: true, limit: null, count: 0, projects: [] }), { status: 200 }),
        ),
    );
    expect(await listRemoteProjects(async () => "test-token")).toMatchObject({ limit: null, projects: [] });
  });
  it("rejects malformed project data instead of trusting a generic assertion", async () => {
    vi.spyOn(logger, "debug").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ ok: true, limit: 25, count: 1, projects: [{ id: 42 }] }), { status: 200 }),
        ),
    );
    await expect(listRemoteProjects(async () => "test-token")).rejects.toThrow();
  });
});
