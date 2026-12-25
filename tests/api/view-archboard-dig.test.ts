import { describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import handler from "../../api/_view-archboard-dig.js";

vi.mock("../../api/_env.js", () => ({ isDev: true }));

type RequestOptions = {
  method?: string;
  url?: string;
  headers?: Record<string, string>;
  body?: unknown;
  query?: Record<string, string>;
};

async function request({
  method = "PUT",
  url = "/view-archboard-dig",
  headers = {},
  body,
  query,
}: RequestOptions = {}) {
  const response = {
    statusCode: 0,
    setHeader: vi.fn<(name: string, value: string) => void>(),
    end: vi.fn<(body?: string | Buffer) => void>(),
  };
  if (query) {
    await handler({ method, url, headers, body, query }, response);
  } else {
    await handler({ method, url, headers, body }, response);
  }
  const raw = response.end.mock.calls[0]?.[0]?.toString() ?? "";
  const payload = raw.startsWith("{") ? uploadResponseSchema.parse(JSON.parse(raw)) : null;
  return { response, payload };
}

const uploadResponseSchema = z.looseObject({
  ok: z.boolean(),
  name: z.string().optional(),
  presentation: z.boolean().optional(),
  nodes: z.number().optional(),
  edges: z.number().optional(),
  viewUrl: z.string().optional(),
});
const diagram = { nodes: [], edges: [] };
const jsonHeaders = { accept: "application/json", "content-type": "application/json" };

describe("view-archboard-dig upload contract", () => {
  it.each([
    ["body", { body: { ...diagram, auth_token: "token" }, headers: jsonHeaders }],
    ["query", { body: diagram, headers: jsonHeaders, query: { auth_token: "token" } }],
    ["X-Auth-Token", { body: diagram, headers: { ...jsonHeaders, "x-auth-token": "token" } }],
    ["Bearer", { body: diagram, headers: { ...jsonHeaders, authorization: "Bearer token" } }],
  ])("accepts a token in the %s", async (_location, options) => {
    const { response, payload } = await request(options);
    expect(response.statusCode).toBe(200);
    expect(payload).toMatchObject({ ok: true, presentation: false, nodes: 0, edges: 0 });
    expect(response.setHeader).toHaveBeenCalledWith("Access-Control-Allow-Origin", "*");
  });

  it("accepts nested diagrams and returns the self-contained presentation URL", async () => {
    const { response, payload } = await request({
      body: { diagram, auth_token: "token", name: "Payments", presentation: true },
      headers: jsonHeaders,
    });
    expect(response.statusCode).toBe(200);
    expect(payload).toMatchObject({ ok: true, name: "Payments", presentation: true });
    expect(payload).toHaveProperty("viewUrl", expect.stringMatching(/^\/view-archboard-dig#data=/));
  });

  it("uses the multipart filename as the default project name", async () => {
    const form = new FormData();
    form.set("auth_token", "token");
    form.set("file", new Blob([JSON.stringify(diagram)], { type: "application/json" }), "payments.json");
    const upload = new Request("http://localhost/view-archboard-dig", { method: "PUT", body: form });
    const { response, payload } = await request({
      headers: { accept: "application/json", "content-type": upload.headers.get("content-type") ?? "" },
      body: Buffer.from(await upload.arrayBuffer()),
    });
    expect(response.statusCode).toBe(200);
    expect(payload).toMatchObject({ ok: true, name: "payments" });
  });

  it("rejects missing tokens and invalid presentation values", async () => {
    expect((await request({ body: diagram, headers: jsonHeaders })).response.statusCode).toBe(401);
    expect(
      (await request({ body: { ...diagram, auth_token: "token", presentation: "yes" }, headers: jsonHeaders })).response
        .statusCode,
    ).toBe(400);
  });

  it("rejects oversized bodies and unsupported methods", async () => {
    expect(
      (
        await request({
          body: Buffer.alloc(5 * 1024 * 1024 + 1),
          headers: jsonHeaders,
        })
      ).response.statusCode,
    ).toBe(413);
    expect((await request({ method: "POST", body: diagram })).response.statusCode).toBe(405);
  });
});
