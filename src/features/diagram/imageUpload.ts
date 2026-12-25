import DOMPurify from "dompurify";
import { Effect } from "effect";

import { readDataUrl, readText } from "../../lib/readFile";
import type { NodeData } from "./types";

export type UploadedImage = Pick<NodeData, "imageUrl" | "imageSource" | "imageAssetId" | "imageAssetName">;
export type ImageUploadResult = { ok: true; image: UploadedImage } | { ok: false; error: string };

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const MIME_TYPES_BY_EXTENSION = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
} as const;
type RasterExtension = keyof typeof MIME_TYPES_BY_EXTENSION;
const SUPPORTED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function isRasterExtension(extension: string): extension is RasterExtension {
  return Object.hasOwn(MIME_TYPES_BY_EXTENSION, extension);
}

function findXmlTagEnd(markup: string, start: number): number {
  let quote = "";
  for (let index = start; index < markup.length; index += 1) {
    const character = markup[index];
    if (quote) {
      if (character === quote) {
        quote = "";
      }
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === ">") {
      return index;
    }
  }
  return -1;
}

function ensureSvgNamespace(markup: string): string {
  const rootMatch = /<((?:[A-Za-z_][\w.-]*:)?svg)\b/i.exec(markup);
  if (!rootMatch || rootMatch.index === undefined) {
    return markup;
  }

  const rootName = rootMatch[1];
  const rootStart = rootMatch.index;
  const rootEnd = findXmlTagEnd(markup, rootStart);
  if (!rootName || rootEnd < 0) {
    return markup;
  }

  const prefix = rootName.includes(":") ? rootName.slice(0, rootName.indexOf(":")) : "";
  const openingTag = markup.slice(rootStart, rootEnd + 1);
  const hasNamespace = Array.from(openingTag.matchAll(/\bxmlns(?::([A-Za-z_][\w.-]*))?\s*=/gi)).some(
    (match) => (match[1] ?? "") === prefix,
  );
  if (hasNamespace) {
    return markup;
  }

  const namespaceAttribute = prefix ? `xmlns:${prefix}` : "xmlns";
  const insertionIndex = rootStart + rootName.length + 1;
  return `${markup.slice(0, insertionIndex)} ${namespaceAttribute}="${SVG_NAMESPACE}"${markup.slice(insertionIndex)}`;
}

function createSvgImage(svgText: string, assetName: string, assetId: string): ImageUploadResult {
  let safeSvg: string;
  try {
    safeSvg = DOMPurify.sanitize(ensureSvgNamespace(svgText), {
      USE_PROFILES: { svg: true, svgFilters: true },
    });
  } catch {
    return { ok: false, error: "That SVG could not be validated." };
  }
  // DOMPurify may strip namespace declarations. Add it before XML parsing so
  // every descendant is parsed in the SVG namespace, not only the root node.
  const svgDocument = new DOMParser().parseFromString(ensureSvgNamespace(safeSvg), "image/svg+xml");
  const svgRoot = svgDocument.documentElement;
  if (svgRoot.localName !== "svg" || svgRoot.namespaceURI !== SVG_NAMESPACE) {
    return { ok: false, error: "That SVG could not be validated." };
  }
  const normalizedSvg = new XMLSerializer().serializeToString(svgRoot);
  return {
    ok: true,
    image: {
      imageUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(normalizedSvg)}`,
      imageSource: "upload",
      imageAssetId: assetId,
      imageAssetName: assetName,
    },
  };
}

function imageUploadFromFile(file: File): Effect.Effect<ImageUploadResult> {
  return Effect.gen(function* () {
    if (file.size > MAX_IMAGE_SIZE) {
      return { ok: false, error: "Images must be smaller than 5 MB." } satisfies ImageUploadResult;
    }

    const extension = file.name.split(".").at(-1)?.toLowerCase() ?? "";
    const isSvg = file.type.toLowerCase() === "image/svg+xml" || extension === "svg";
    const assetName = file.name || (isSvg ? "Pasted SVG" : "Pasted image");
    const assetId = `upload:${assetName}:${file.size}:${file.lastModified}`;

    if (isSvg) {
      return createSvgImage(yield* readText(file), assetName, assetId);
    }
    const extensionMimeType = isRasterExtension(extension) ? MIME_TYPES_BY_EXTENSION[extension] : undefined;
    const mimeType = SUPPORTED_IMAGE_TYPES.has(file.type.toLowerCase()) ? file.type.toLowerCase() : extensionMimeType;
    if (!mimeType) {
      return { ok: false, error: "Use an SVG, PNG, JPG, or WebP image." } satisfies ImageUploadResult;
    }

    const imageUrl = (yield* readDataUrl(file)).replace(/^data:[^;,]*/, `data:${mimeType}`);
    return {
      ok: true,
      image: { imageUrl, imageSource: "upload", imageAssetId: assetId, imageAssetName: assetName },
    } satisfies ImageUploadResult;
  })
    .pipe(Effect.withSpan("image.upload"))
    .pipe(Effect.catch(() => Effect.succeed<ImageUploadResult>({ ok: false, error: "The image could not be read." })));
}

export function readImageUpload(
  file: File,
  onSuccess: (image: UploadedImage) => void,
  onError: (error: string) => void,
) {
  Effect.runFork(
    Effect.gen(function* () {
      const result = yield* imageUploadFromFile(file);
      if (result.ok) {
        onSuccess(result.image);
      } else {
        onError(result.error);
      }
    }),
  );
}

export function imageUploadFromSvg(svgText: string): ImageUploadResult {
  if (svgText.length > MAX_IMAGE_SIZE) {
    return { ok: false, error: "Images must be smaller than 5 MB." } satisfies ImageUploadResult;
  }
  const assetName = "Pasted SVG";
  return createSvgImage(svgText, assetName, `upload:${assetName}:${Date.now()}`);
}

export function extractSvgMarkup(value: string): string | undefined {
  const rootMatch = /<((?:[A-Za-z_][\w.-]*:)?svg)\b/i.exec(value);
  if (!rootMatch || rootMatch.index === undefined) {
    return undefined;
  }

  const rootName = rootMatch[1];
  if (!rootName) {
    return undefined;
  }

  const start = rootMatch.index;
  const openingTagEnd = findXmlTagEnd(value, start);
  if (openingTagEnd < 0) {
    return undefined;
  }
  if (value.slice(start, openingTagEnd).trimEnd().endsWith("/")) {
    return value.slice(start, openingTagEnd + 1);
  }

  const end = value.toLowerCase().lastIndexOf(`</${rootName.toLowerCase()}`);
  if (end < start) {
    return undefined;
  }
  const closingTagEnd = value.indexOf(">", end);
  return closingTagEnd >= end ? value.slice(start, closingTagEnd + 1) : undefined;
}

export function withUploadedImage(data: NodeData, image: UploadedImage): NodeData {
  const next = { ...data, ...image };
  delete next.imageAssetSource;
  delete next.imageSvgSource;
  delete next.imageSvgColors;
  return next;
}

export function withoutImageContent(data: NodeData): NodeData {
  const next = { ...data, imageUrl: "", imageSource: "upload" as const };
  delete next.imageAssetId;
  delete next.imageAssetName;
  delete next.imageAssetSource;
  delete next.imageSvgSource;
  delete next.imageSvgColors;
  return next;
}
