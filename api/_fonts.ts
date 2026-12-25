import { Effect, Schema } from "effect";

import { cacheCatalog, fetchCatalogJson, CatalogError } from "../src/lib/assetCatalog.js";
import type { GoogleFont as FontCatalogItem, GoogleFontAxis as FontAxis } from "../src/lib/fontContract.js";
import type { Metadata } from "../src/lib/validation.js";
import { isRecord } from "../src/lib/validation.js";
import type { ApiRequest, ApiResponse } from "./_request-stream.js";

type RecordValue = Metadata;

const GOOGLE_FONTS_API = "https://www.googleapis.com/webfonts/v1/webfonts";
const GOOGLE_FONTS_METADATA = "https://fonts.google.com/metadata/fonts";
const CACHE_MAX_AGE = 60 * 60;

function asRecord(value: unknown): RecordValue | null {
  return isRecord(value) ? value : null;
}

function asString(value: unknown) {
  return typeof value === "string" ? value : "";
}

function asStringArray(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function normalizeCategory(value: string) {
  return value.trim().toLowerCase().replaceAll(/\s+/g, "-");
}

function normalizeAxes(value: unknown): Array<FontAxis> {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((axis) => {
    const source = asRecord(axis);
    const tag = asString(source?.tag);
    const start = asNumber(source?.start);
    const end = asNumber(source?.end);
    return tag && start !== null && end !== null ? [{ tag, start, end }] : [];
  });
}

function normalizeDeveloperFont(value: unknown): FontCatalogItem | null {
  const source = asRecord(value);
  const family = asString(source?.family).trim();
  if (!family) {
    return null;
  }
  const variants = asStringArray(source?.variants);
  return {
    family,
    category: normalizeCategory(asString(source?.category) || "sans-serif"),
    variants: variants.length ? variants : ["regular"],
    subsets: asStringArray(source?.subsets),
    popularity: asNumber(source?.popularity),
    axes: normalizeAxes(source?.axes),
  };
}

function normalizeMetadataFont(value: unknown): FontCatalogItem | null {
  const source = asRecord(value);
  const family = asString(source?.family).trim();
  if (!family) {
    return null;
  }
  const fontMap = asRecord(source?.fonts);
  const variants = fontMap ? Object.keys(fontMap) : [];
  return {
    family,
    category: normalizeCategory(asString(source?.category) || "sans-serif"),
    variants: variants.length ? variants : ["regular"],
    subsets: asStringArray(source?.subsets),
    popularity: asNumber(source?.popularity),
    axes: normalizeAxes(source?.axes),
  };
}

function fetchCatalog(apiKey?: string) {
  return Effect.gen(function* () {
    const url = new URL(apiKey ? GOOGLE_FONTS_API : GOOGLE_FONTS_METADATA);
    if (apiKey) {
      url.searchParams.set("key", apiKey);
      url.searchParams.set("capability", "WOFF2");
      url.searchParams.set("sort", "popularity");
    }
    const payload = yield* fetchCatalogJson(url, Schema.Record(Schema.String, Schema.Unknown));
    const entries = apiKey ? payload.items : payload.familyMetadataList;
    const normalize = apiKey ? normalizeDeveloperFont : normalizeMetadataFont;
    const items = Array.isArray(entries) ? entries.map(normalize).filter((font) => font !== null) : [];
    if (!items.length) {
      return yield* new CatalogError({ cause: "Empty catalog" });
    }
    return items;
  }).pipe(Effect.withSpan("fonts.catalog"));
}
const loadCatalog = cacheCatalog(
  Effect.suspend(() => {
    const apiKey = process.env.GOOGLE_FONTS_API_KEY?.trim();
    return apiKey ? fetchCatalog(apiKey).pipe(Effect.catch(() => fetchCatalog())) : fetchCatalog();
  }),
);
function sendJson(res: ApiResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", `public, max-age=${CACHE_MAX_AGE}, stale-while-revalidate=86400`);
  res.end(JSON.stringify(payload));
}

export default function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method && req.method !== "GET") {
    res.setHeader("Allow", "GET");
    sendJson(res, 405, { ok: false, error: "Method not allowed." });
    return;
  }
  return Effect.runPromise(
    loadCatalog.pipe(
      Effect.match({
        onSuccess: (fonts) => sendJson(res, 200, { ok: true, fonts }),
        onFailure: () => sendJson(res, 502, { ok: false, error: "Google Fonts catalog is temporarily unavailable." }),
      }),
    ),
  );
}
