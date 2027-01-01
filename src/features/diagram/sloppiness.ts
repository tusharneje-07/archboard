import type { ShapeKind } from "./types";

export type Sloppiness = 0 | 1 | 2;

export const SLOPPINESS_OPTIONS: ReadonlyArray<{ value: Sloppiness; label: string }> = [
  { value: 0, label: "Architect" },
  { value: 1, label: "Artist" },
  { value: 2, label: "Cartoonist" },
];

export function supportsSloppiness(kind: ShapeKind): boolean {
  return (
    kind === "rectangle" ||
    kind === "rounded" ||
    kind === "ellipse" ||
    kind === "diamond" ||
    kind === "container" ||
    kind === "image" ||
    kind === "line"
  );
}

/** Deterministic string hash for stable Rough.js-style seeding per node ID. */
function hashSeed(input: string): number {
  let hash = 2_166_136_261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return hash >>> 0;
}

/** Small deterministic PRNG (Mulberry32) so sketchy strokes never flicker on re-render. */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d_2b_79_f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function jitter(rng: () => number, amount: number): number {
  return (rng() * 2 - 1) * amount;
}

/**
 * Generates a single bowed quadratic Bézier segment between two points,
 * following Rough.js / Excalidraw's bowing + endpoint jitter algorithm.
 */
function roughLineSegment(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  roughness: number,
  bowing: number,
  rng: () => number,
  moveToStart: boolean,
): string {
  const length = Math.hypot(x2 - x1, y2 - y1);
  if (length < 0.01) {
    return moveToStart ? `M ${round(x1)} ${round(y1)}` : "";
  }
  const offset = Math.min(length * 0.04, roughness * 1.65);
  const sx = x1 + jitter(rng, offset);
  const sy = y1 + jitter(rng, offset);
  const ex = x2 + jitter(rng, offset);
  const ey = y2 + jitter(rng, offset);

  const bowOffset = (bowing * roughness * length) / 180;
  const maxBow = Math.min(length * 0.05, Math.max(1.2, bowOffset));
  const nx = -(y2 - y1) / length;
  const ny = (x2 - x1) / length;
  const midT = 0.42 + rng() * 0.16;
  const bow = jitter(rng, maxBow);
  const cx = sx + (ex - sx) * midT + nx * bow + jitter(rng, offset * 0.6);
  const cy = sy + (ey - sy) * midT + ny * bow + jitter(rng, offset * 0.6);

  return `${moveToStart ? `M ${round(sx)} ${round(sy)} ` : ""}Q ${round(cx)} ${round(cy)} ${round(ex)} ${round(ey)}`;
}

function buildRoughPolygon(
  points: ReadonlyArray<{ x: number; y: number }>,
  roughness: number,
  bowing: number,
  rng: () => number,
): string {
  const parts: Array<string> = [];
  for (let index = 0; index < points.length; index += 1) {
    const start = points[index];
    const end = points[(index + 1) % points.length];
    if (!start || !end) {
      continue;
    }
    parts.push(roughLineSegment(start.x, start.y, end.x, end.y, roughness, bowing, rng, index === 0));
  }
  return parts.join(" ");
}

export function buildSloppyPolylinePaths({
  id,
  points,
  sloppiness,
}: {
  id: string;
  points: ReadonlyArray<{ x: number; y: number }>;
  sloppiness: 1 | 2;
}): [string, string] {
  const roughness = sloppiness === 2 ? 1.4 : 0.7;
  const seed = hashSeed(`${id}:line:${sloppiness}`);
  const buildPass = (rng: () => number, passScale: number) => {
    if (points.length < 2) {
      return "";
    }
    const maxOffset = roughness * passScale;
    const vertices = points.map((point, index) => {
      const endpoint = index === 0 || index === points.length - 1;
      const offset = endpoint ? maxOffset * 0.25 : maxOffset;
      return {
        x: point.x + jitter(rng, offset),
        y: point.y + jitter(rng, offset),
      };
    });
    const first = vertices[0];
    if (!first) {
      return "";
    }
    const parts: Array<string> = [`M ${round(first.x)} ${round(first.y)}`];
    for (let index = 0; index < vertices.length - 1; index += 1) {
      const start = vertices[index];
      const end = vertices[index + 1];
      if (!start || !end) {
        continue;
      }
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const length = Math.hypot(dx, dy);
      if (length < 0.01) {
        continue;
      }
      const nx = -dy / length;
      const ny = dx / length;
      const midT = 0.45 + rng() * 0.1;
      const maxBow = Math.min(length * 0.025, maxOffset * 1.4);
      const bow = jitter(rng, maxBow);
      const cx = start.x + dx * midT + nx * bow;
      const cy = start.y + dy * midT + ny * bow;
      parts.push(`Q ${round(cx)} ${round(cy)} ${round(end.x)} ${round(end.y)}`);
    }
    return parts.join(" ");
  };
  return [buildPass(createRng(seed), 1), buildPass(createRng(seed ^ 0x9e_37_79_b9), 0.7)];
}

export function buildSloppyBezierPaths({
  id,
  points,
  sloppiness,
}: {
  id: string;
  points:
    | readonly [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }]
    | readonly [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
  sloppiness: 1 | 2;
}): [string, string] {
  const roughness = sloppiness === 2 ? 1.4 : 0.7;
  const firstPoint = points[0];
  const lastPoint = points.at(-1);
  if (!firstPoint || !lastPoint) {
    return ["", ""];
  }
  const length = Math.hypot(lastPoint.x - firstPoint.x, lastPoint.y - firstPoint.y);
  const nx = length > 0 ? -(lastPoint.y - firstPoint.y) / length : 0;
  const ny = length > 0 ? (lastPoint.x - firstPoint.x) / length : 0;
  const maxBow = Math.min(length * 0.02, roughness * 2.2);
  const seed = hashSeed(`${id}:bezier:${sloppiness}`);
  const buildPass = (rng: () => number, passScale: number) => {
    const endpointJitter = roughness * 0.25 * passScale;
    const controlJitter = roughness * 0.8 * passScale;
    const adjusted = points.map((point, index) => {
      const endpoint = index === 0 || index === points.length - 1;
      const bow = endpoint ? 0 : jitter(rng, maxBow * passScale);
      return {
        x: point.x + jitter(rng, endpoint ? endpointJitter : controlJitter) + nx * bow,
        y: point.y + jitter(rng, endpoint ? endpointJitter : controlJitter) + ny * bow,
      };
    });
    const start = adjusted[0];
    const end = adjusted.at(-1);
    if (!start || !end) {
      return "";
    }
    if (adjusted.length === 3) {
      const control = adjusted[1];
      return control
        ? `M ${round(start.x)} ${round(start.y)} Q ${round(control.x)} ${round(control.y)} ${round(end.x)} ${round(end.y)}`
        : "";
    }
    const controlOne = adjusted[1];
    const controlTwo = adjusted[2];
    return controlOne && controlTwo
      ? `M ${round(start.x)} ${round(start.y)} C ${round(controlOne.x)} ${round(controlOne.y)} ${round(controlTwo.x)} ${round(controlTwo.y)} ${round(end.x)} ${round(end.y)}`
      : "";
  };
  return [buildPass(createRng(seed), 1), buildPass(createRng(seed ^ 0x9e_37_79_b9), 0.7)];
}

function buildRoundedRectPath(
  width: number,
  height: number,
  radius: number,
  roughness: number,
  bowing: number,
  rng: () => number,
): string {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  if (r < 2) {
    return buildRoughPolygon(
      [
        { x: 0, y: 0 },
        { x: width, y: 0 },
        { x: width, y: height },
        { x: 0, y: height },
      ],
      roughness,
      bowing,
      rng,
    );
  }
  const offset = roughness * 1.4;
  const j = (scale = 1) => jitter(rng, offset * scale);
  return [
    roughLineSegment(r, 0, width - r, 0, roughness, bowing, rng, true),
    `Q ${round(width + j(0.8))} ${round(0 + j(0.8))} ${round(width + j(0.7))} ${round(r + j(0.7))}`,
    roughLineSegment(width, r, width, height - r, roughness, bowing, rng, false),
    `Q ${round(width + j(0.8))} ${round(height + j(0.8))} ${round(width - r + j(0.7))} ${round(height + j(0.7))}`,
    roughLineSegment(width - r, height, r, height, roughness, bowing, rng, false),
    `Q ${round(0 + j(0.8))} ${round(height + j(0.8))} ${round(0 + j(0.7))} ${round(height - r + j(0.7))}`,
    roughLineSegment(0, height - r, 0, r, roughness, bowing, rng, false),
    `Q ${round(0 + j(0.8))} ${round(0 + j(0.8))} ${round(r + j(0.7))} ${round(0 + j(0.7))}`,
  ].join(" ");
}

function buildRoughEllipsePath(width: number, height: number, roughness: number, rng: () => number): string {
  const cx = width / 2;
  const cy = height / 2;
  const rx = width / 2;
  const ry = height / 2;
  const segments = 12;
  const offset = roughness * 1.5;
  const pts: Array<{ x: number; y: number }> = [];
  for (let index = 0; index < segments; index += 1) {
    const angle = (index / segments) * Math.PI * 2 + jitter(rng, 0.06 * roughness);
    pts.push({
      x: cx + Math.cos(angle) * (rx + jitter(rng, offset)),
      y: cy + Math.sin(angle) * (ry + jitter(rng, offset)),
    });
  }
  const first = pts[0];
  const last = pts.at(-1);
  if (!first || !last) {
    return "";
  }
  const startX = (last.x + first.x) / 2;
  const startY = (last.y + first.y) / 2;
  const parts: Array<string> = [`M ${round(startX)} ${round(startY)}`];
  for (let index = 0; index < pts.length; index += 1) {
    const current = pts[index];
    const next = pts[(index + 1) % pts.length];
    if (!current || !next) {
      continue;
    }
    parts.push(
      `Q ${round(current.x)} ${round(current.y)} ${round((current.x + next.x) / 2)} ${round((current.y + next.y) / 2)}`,
    );
  }
  parts.push("Z");
  return parts.join(" ");
}

function buildCleanShapePath(kind: ShapeKind, width: number, height: number, radius: number): string {
  if (kind === "ellipse") {
    const rx = width / 2;
    const ry = height / 2;
    return `M ${round(rx)} 0 A ${round(rx)} ${round(ry)} 0 1 1 ${round(rx)} ${round(height)} A ${round(rx)} ${round(ry)} 0 1 1 ${round(rx)} 0 Z`;
  }
  if (kind === "diamond") {
    return `M ${round(width / 2)} 0 L ${round(width)} ${round(height / 2)} L ${round(width / 2)} ${round(height)} L 0 ${round(height / 2)} Z`;
  }
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  if (r < 0.5) {
    return `M 0 0 H ${round(width)} V ${round(height)} H 0 Z`;
  }
  return `M ${round(r)} 0 H ${round(width - r)} Q ${round(width)} 0 ${round(width)} ${round(r)} V ${round(height - r)} Q ${round(width)} ${round(height)} ${round(width - r)} ${round(height)} H ${round(r)} Q 0 ${round(height)} 0 ${round(height - r)} V ${round(r)} Q 0 0 ${round(r)} 0 Z`;
}

export type SloppyShapePaths = {
  fillPath: string;
  strokePaths: [string, string];
};

/**
 * Generates deterministic Excalidraw/Rough.js-style double-pass SVG paths.
 * Preset mapping matches Excalidraw: 0 = Architect (none), 1 = Artist, 2 = Cartoonist.
 */
export function buildSloppyShapePaths({
  id,
  kind,
  width,
  height,
  radius,
  sloppiness,
}: {
  id: string;
  kind: ShapeKind;
  width: number;
  height: number;
  radius: number;
  sloppiness: 1 | 2;
}): SloppyShapePaths {
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);
  const roughness = sloppiness === 2 ? 2 : 1;
  const bowing = sloppiness === 2 ? 2 : 1;
  const seed = hashSeed(`${id}:${kind}:${sloppiness}`);
  const rng1 = createRng(seed);
  const rng2 = createRng(seed ^ 0x9e_37_79_b9);

  const buildPass = (rng: () => number) => {
    if (kind === "ellipse") {
      return buildRoughEllipsePath(safeWidth, safeHeight, roughness, rng);
    }
    if (kind === "diamond") {
      return buildRoughPolygon(
        [
          { x: safeWidth / 2, y: 0 },
          { x: safeWidth, y: safeHeight / 2 },
          { x: safeWidth / 2, y: safeHeight },
          { x: 0, y: safeHeight / 2 },
        ],
        roughness,
        bowing,
        rng,
      );
    }
    return buildRoundedRectPath(safeWidth, safeHeight, radius, roughness, bowing, rng);
  };

  return {
    fillPath: buildCleanShapePath(kind, safeWidth, safeHeight, radius),
    strokePaths: [buildPass(rng1), buildPass(rng2)],
  };
}
