import { useSyncExternalStore } from "react";

type RGB = { b: number; g: number; r: number };

const parseHex = (value: string): RGB | null => {
  const hex = value.trim().replace(/^#/, "");
  if (!/^(?:[\da-f]{3}|[\da-f]{6})$/i.test(hex)) {
    return null;
  }
  const normalized =
    hex.length === 3
      ? `${hex.charAt(0)}${hex.charAt(0)}${hex.charAt(1)}${hex.charAt(1)}${hex.charAt(2)}${hex.charAt(2)}`
      : hex;
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16),
  };
};

const parseBackground = (value: string): RGB | null => {
  const solid = parseHex(value);
  if (solid) {
    return solid;
  }
  const stops = [...value.matchAll(/#[\da-f]{6}/gi)].flatMap((match) => {
    const color = parseHex(match[0]);
    return color ? [color] : [];
  });
  if (stops.length < 2) {
    return null;
  }
  const channels = stops.reduce(
    (total, color) => ({ r: total.r + color.r, g: total.g + color.g, b: total.b + color.b }),
    { r: 0, g: 0, b: 0 },
  );
  return {
    r: Math.round(channels.r / stops.length),
    g: Math.round(channels.g / stops.length),
    b: Math.round(channels.b / stops.length),
  };
};

const luminance = ({ r, g, b }: RGB): number => {
  const linear = [r, g, b].map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (linear[0] ?? 0) + 0.7152 * (linear[1] ?? 0) + 0.0722 * (linear[2] ?? 0);
};

const contrastRatio = (first: RGB, second: RGB): number => {
  const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return ((values[0] ?? 0) + 0.05) / ((values[1] ?? 0) + 0.05);
};

const mix = (color: RGB, target: RGB, amount: number): RGB => ({
  r: Math.round(color.r + (target.r - color.r) * amount),
  g: Math.round(color.g + (target.g - color.g) * amount),
  b: Math.round(color.b + (target.b - color.b) * amount),
});

const toHex = ({ r, g, b }: RGB): string =>
  `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;

export function renderedColor(color: string, background: string, minimumContrast: number): string {
  const source = parseHex(color);
  const canvas = parseBackground(background);
  if (!source || !canvas || contrastRatio(source, canvas) >= minimumContrast) {
    return color;
  }

  const targets: Array<RGB> = [
    { r: 0, g: 0, b: 0 },
    { r: 255, g: 255, b: 255 },
  ];
  const target = targets.sort(
    (first, second) => contrastRatio(mix(source, second, 1), canvas) - contrastRatio(mix(source, first, 1), canvas),
  )[0];
  if (!target) {
    return color;
  }

  for (let amount = 0.05; amount <= 1; amount += 0.05) {
    const adjusted = mix(source, target, amount);
    if (contrastRatio(adjusted, canvas) >= minimumContrast) {
      return toHex(adjusted);
    }
  }
  return toHex(target);
}

export function renderedGradient(gradient: string, background: string, minimumContrast: number): string {
  const match = gradient.match(
    /^linear-gradient\((\d+(?:\.\d+)?)deg,\s*(#[\da-f]{3,6})\s+0%,\s*(#[\da-f]{3,6})\s+100%\)$/i,
  );
  if (!match) {
    return gradient;
  }
  const angle = match[1];
  const first = match[2];
  const second = match[3];
  if (!angle || !first || !second) {
    return gradient;
  }
  return `linear-gradient(${angle}deg, ${renderedColor(first, background, minimumContrast)} 0%, ${renderedColor(second, background, minimumContrast)} 100%)`;
}

export function renderedPaint(paint: string, background: string, minimumContrast: number): string {
  return paint.startsWith("linear-gradient(")
    ? renderedGradient(paint, background, minimumContrast)
    : renderedColor(paint, background, minimumContrast);
}

const subscribeToTheme = (callback: () => void): (() => void) => {
  const observer = new MutationObserver(callback);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "data-export-rendering"],
  });
  return () => observer.disconnect();
};

const getTheme = (): "dark" | "export" | "light" =>
  document.documentElement.hasAttribute("data-export-rendering")
    ? "export"
    : document.documentElement.dataset.theme === "dark"
      ? "dark"
      : "light";

export function useRenderedTheme(): "dark" | "export" | "light" {
  return useSyncExternalStore(subscribeToTheme, getTheme, () => "light");
}
