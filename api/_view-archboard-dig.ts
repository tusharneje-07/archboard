import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { Cause, Effect } from "effect";

import { isRecord, isError } from "../src/lib/validation.js";
import { isValidAuthToken } from "./_auth-tokens.js";
import { isDev } from "./_env.js";
import { readBody, runHandler, badRequest, header, decodeMetadata, RequestError } from "./_request-stream.js";
import type { ApiRequest, ApiResponse } from "./_request-stream.js";

type UploadPayload = {
  token: string;
  diagram: unknown;
  fileName: string;
  name: string;
  presentation: boolean;
};

const maxUploadBytes = 5 * 1024 * 1024;
const indexFile = resolve(process.cwd(), "dist/index.html");
function queryValue(req: ApiRequest, name: string) {
  const fromQuery = req.query?.[name];
  if (Array.isArray(fromQuery)) {
    return fromQuery[0] ?? "";
  }
  if (typeof fromQuery === "string") {
    return fromQuery;
  }
  try {
    return new URL(req.url ?? "/", "https://archboard.local").searchParams.get(name) ?? "";
  } catch {
    return "";
  }
}

function setCors(res: ApiResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, PUT, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, X-Auth-Token, Accept, Origin, X-Requested-With",
  );
  res.setHeader("Access-Control-Max-Age", "86400");
}

function sendJson(res: ApiResponse, status: number, payload: unknown) {
  setCors(res);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

function sendHtml(res: ApiResponse, status: number, html: string) {
  setCors(res);
  res.statusCode = status;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(html);
}

function parsePresentation(value: unknown, present: boolean) {
  if (!present) {
    return false;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true") {
      return true;
    }
    if (normalized === "false") {
      return false;
    }
  }
  throw new RequestError({ status: 400, message: "presentation must be true or false." });
}

function parseUpload(req: ApiRequest, raw: Buffer) {
  return Effect.gen(function* () {
    const contentType = header(req, "content-type") ?? "";
    if (contentType.toLowerCase().includes("multipart/form-data")) {
      const request = new Request("https://archboard.local/view-archboard-dig", {
        method: "PUT",
        headers: { "content-type": contentType },
        body: new Uint8Array(raw),
      });
      const form = yield* Effect.tryPromise({ try: () => request.formData(), catch: badRequest }).pipe(
        Effect.withSpan("upload.formData"),
      );
      const fileValue = form.get("file") ?? form.get("json") ?? form.get("diagram_file") ?? form.get("json_file");
      let diagramText = "";
      let fileName = "";
      if (typeof fileValue === "string") {
        diagramText = fileValue;
      } else if (fileValue && typeof fileValue === "object" && "text" in fileValue) {
        fileName = "name" in fileValue && typeof fileValue.name === "string" ? fileValue.name : "";
        diagramText = yield* Effect.tryPromise({ try: () => fileValue.text(), catch: badRequest }).pipe(
          Effect.withSpan("upload.readFile"),
        );
      }
      if (!diagramText) {
        const diagramField = form.get("diagram");
        if (typeof diagramField === "string") {
          diagramText = diagramField;
        }
      }
      const hasPresentation = form.has("presentation");
      const diagram: unknown = diagramText ? JSON.parse(diagramText) : undefined;
      return {
        token: String(form.get("auth_token") ?? ""),
        diagram,
        fileName,
        name: String(form.get("name") ?? ""),
        presentation: parsePresentation(hasPresentation ? form.get("presentation") : undefined, hasPresentation),
      };
    }

    const parsed: unknown = JSON.parse(raw.toString("utf8"));
    if (!isRecord(parsed)) {
      throw new RequestError({ status: 400, message: "Request body must contain a JSON diagram." });
    }
    const record = parsed;
    const hasPresentation = Object.getOwnPropertyDescriptor(record, "presentation") !== undefined;
    return {
      token: typeof record.auth_token === "string" ? record.auth_token : "",
      diagram: record.diagram ?? (Array.isArray(record.nodes) && Array.isArray(record.edges) ? record : undefined),
      fileName: typeof record.fileName === "string" ? record.fileName : "",
      name: typeof record.name === "string" ? record.name : "",
      presentation: parsePresentation(hasPresentation ? record.presentation : undefined, hasPresentation),
    };
  }).pipe(Effect.withSpan("upload.parseUpload"));
}

function validateDiagram(value: unknown) {
  if (!isRecord(value)) {
    throw new RequestError({ status: 400, message: "The uploaded file must contain a JSON diagram object." });
  }
  const record = value;
  if (!Array.isArray(record.nodes) || !Array.isArray(record.edges)) {
    throw new RequestError({ status: 400, message: "The diagram must contain nodes and edges arrays." });
  }
  if (record.nodes.length > 10_000 || record.edges.length > 20_000) {
    throw new RequestError({ status: 400, message: "The diagram is too large." });
  }
  record.nodes.forEach((node, index) => {
    if (!node || typeof node !== "object") {
      throw new RequestError({ status: 400, message: `Node ${index + 1} must be an object.` });
    }
    const item = decodeMetadata(node);
    if (typeof item.id !== "string" || !item.id) {
      throw new RequestError({ status: 400, message: `Node ${index + 1} is missing an id.` });
    }
    const position = item.position;
    if (!isRecord(position) || typeof position.x !== "number" || typeof position.y !== "number") {
      throw new RequestError({ status: 400, message: `Node ${index + 1} has an invalid position.` });
    }
  });
  record.edges.forEach((edge, index) => {
    if (!edge || typeof edge !== "object") {
      throw new RequestError({ status: 400, message: `Edge ${index + 1} must be an object.` });
    }
    const item = decodeMetadata(edge);
    if (typeof item.source !== "string" || typeof item.target !== "string") {
      throw new RequestError({ status: 400, message: `Edge ${index + 1} is missing source or target.` });
    }
  });
  return { nodes: record.nodes, edges: record.edges };
}

function displayName(fileName: string, fallback: string) {
  const base = (fileName.split(/[\\/]/).pop() ?? fileName).replace(/\.json$/i, "").trim();
  return (base || fallback.trim() || "Uploaded architecture").slice(0, 160);
}

function encodeViewPayload(value: unknown) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function wantsJson(req: ApiRequest) {
  return (header(req, "accept") ?? "").includes("application/json") || queryValue(req, "response") === "json";
}

function handlePut(req: ApiRequest, res: ApiResponse) {
  return Effect.gen(function* () {
    const raw = yield* readBody(req);
    if (raw.length > maxUploadBytes) {
      return sendJson(res, 413, { ok: false, error: "The uploaded file must be 5 MB or smaller." });
    }

    const upload: UploadPayload = yield* parseUpload(req, raw).pipe(
      Effect.catchCause((cause) => Effect.fail(badRequest(Cause.squash(cause)))),
    );
    const bearer = (header(req, "authorization") ?? "").match(/^Bearer\s+(.+)$/i)?.[1] ?? "";
    const token = upload.token || queryValue(req, "auth_token") || header(req, "x-auth-token") || bearer;
    if (!token) {
      return sendJson(res, 401, { ok: false, error: "Missing auth_token." });
    }

    if (!isDev) {
      if (!(yield* isValidAuthToken(token))) {
        return sendJson(res, 401, { ok: false, error: "Invalid auth_token." });
      }
    }

    let diagram: { nodes: Array<unknown>; edges: Array<unknown> };
    try {
      diagram = validateDiagram(upload.diagram);
    } catch (error) {
      return sendJson(res, 400, { ok: false, error: isError(error) ? error.message : "Invalid diagram." });
    }

    const name = displayName(upload.fileName, upload.name);
    const viewUrl = `/view-archboard-dig#data=${encodeViewPayload({ name, presentation: upload.presentation, ...diagram })}`;
    if (wantsJson(req)) {
      return sendJson(res, 200, {
        ok: true,
        name,
        presentation: upload.presentation,
        nodes: diagram.nodes.length,
        edges: diagram.edges.length,
        viewUrl,
      });
    }
    setCors(res);
    res.statusCode = 303;
    res.setHeader("Location", viewUrl);
    res.setHeader("Cache-Control", "no-store");
    res.end();
  }).pipe(Effect.withSpan("upload.handlePut"));
}

function handleGet(res: ApiResponse) {
  return Effect.gen(function* () {
    const html = yield* Effect.tryPromise({ try: () => readFile(indexFile, "utf8"), catch: badRequest })
      .pipe(Effect.withSpan("upload.readHtml"))
      .pipe(Effect.catch(() => Effect.succeed(null)));
    if (html !== null) {
      sendHtml(res, 200, html);
    } else {
      sendHtml(
        res,
        500,
        "<!doctype html><html><body><h1>Archboard view is unavailable</h1><p>The presentation bundle could not be loaded.</p></body></html>",
      );
    }
  }).pipe(Effect.withSpan("upload.handleGet"));
}

export default function handler(req: ApiRequest, res: ApiResponse) {
  return runHandler(
    res,
    Effect.gen(function* () {
      setCors(res);
      if (req.method === "OPTIONS") {
        res.statusCode = 204;
        res.end();
        return;
      }
      if (req.method === "GET" || req.method === "HEAD") {
        yield* handleGet(res);
        return;
      }
      if (req.method === "PUT") {
        yield* handlePut(req, res);
        return;
      }
      res.setHeader("Allow", "GET, PUT, OPTIONS");
      sendJson(res, 405, { ok: false, error: "Method not allowed. Use PUT to upload a diagram." });
    }).pipe(Effect.withSpan("upload.handle")),
  );
}
