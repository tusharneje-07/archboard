const paintPattern =
  /(?:fill|stroke|stop-color|flood-color|lighting-color|color)\s*[:=]\s*["']?\s*(#[\da-f]{3,8}\b|rgba?\([^)]*\)|[a-z]+)\s*["']?/gi;
const namedColors = {
  black: "#000000",
  blue: "#0000FF",
  cyan: "#00FFFF",
  gray: "#808080",
  green: "#008000",
  grey: "#808080",
  lime: "#00FF00",
  magenta: "#FF00FF",
  maroon: "#800000",
  navy: "#000080",
  olive: "#808000",
  orange: "#FFA500",
  purple: "#800080",
  red: "#FF0000",
  silver: "#C0C0C0",
  teal: "#008080",
  white: "#FFFFFF",
  yellow: "#FFFF00",
} satisfies Record<string, string>;

function toHex(value: string) {
  const color = value.trim().toLowerCase();
  const hex = color.match(/^#([\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i)?.[1];
  if (hex) {
    const short = hex.length < 5 ? hex.replaceAll(/./g, "$&$&") : hex;
    return `#${short.slice(0, 6).toUpperCase()}`;
  }
  const named = Object.entries(namedColors).find(([name]) => name === color)?.[1];
  if (named) {
    return named;
  }
  const rgb = color.match(/^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/);
  if (!rgb) {
    return null;
  }
  return `#${rgb
    .slice(1, 4)
    .map((part) => Math.round(Number(part)).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}

export function readSvgColors(svg: string) {
  const colors = new Map<string, string>();
  for (const match of svg.matchAll(paintPattern)) {
    const original = match[1];
    if (!original || ["none", "transparent", "currentcolor", "inherit"].includes(original.toLowerCase())) {
      continue;
    }
    const hex = toHex(original);
    if (hex) {
      colors.set(original, hex);
    }
  }
  return [...colors].map(([source, value]) => ({ source, value }));
}

export function recolorSvg(svg: string, replacements: Readonly<Record<string, string>>) {
  return Object.entries(replacements).reduce((result, [source, replacement]) => {
    const escaped = source.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
    const boundary = source.startsWith("#") ? String.raw`(?![\da-f])` : "";
    return result.replaceAll(new RegExp(`${escaped}${boundary}`, "gi"), replacement);
  }, svg);
}

export function svgDataUrl(svg: string) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function readSvgDataUrl(url: string) {
  if (!url.startsWith("data:image/svg+xml")) {
    return null;
  }
  const separator = url.indexOf(",");
  if (separator < 0) {
    return null;
  }
  const metadata = url.slice(0, separator);
  const encoded = url.slice(separator + 1);
  try {
    return metadata.includes(";base64") ? atob(encoded) : decodeURIComponent(encoded);
  } catch {
    return null;
  }
}
