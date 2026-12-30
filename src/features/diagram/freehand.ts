import { getStroke, getStrokePoints } from "perfect-freehand";

export type FreehandPoint = { x: number; y: number; pressure?: number };
export type FreehandStyle = "solid" | "dashed" | "dotted";

export type FreehandPathOptions = {
  strokeWidth: number;
  style?: FreehandStyle;
  isPen?: boolean;
  last?: boolean;
  isHighlighter?: boolean;
  dotAdjustment?: number;
};

export type FreehandPathData =
  | { mode: "fill"; d: string }
  | { mode: "stroke"; d: string; strokeWidth: number; strokeDasharray: string | undefined };

const easeOutSine = (t: number) => Math.sin((t * Math.PI) / 2);
const penEasing = (t: number) => t * 0.65 + Math.sin((t * Math.PI) / 2) * 0.35;
const linear = (t: number) => t;

function modulate(value: number, [inMin, inMax]: [number, number], [outMin, outMax]: [number, number]): number {
  const ratio = Math.max(0, Math.min(1, (value - inMin) / (inMax - inMin)));
  return outMin + (outMax - outMin) * ratio;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Matches tldraw's stylus/pen pressure detection in Drawing.ts. */
export function isPenPressure(pointerType: string, pressure: number): boolean {
  return (
    (pointerType === "pen" && pressure !== 0) || (pressure > 0 && pressure < 0.5) || (pressure > 0.5 && pressure < 1)
  );
}

/** Matches tldraw's getFreehandOptions / getHighlightFreehandSettings in getPath.ts. */
export function getFreehandStrokeOptions({
  strokeWidth,
  style = "solid",
  isPen = false,
  last = true,
  isHighlighter = false,
}: FreehandPathOptions) {
  if (isHighlighter) {
    return {
      size: 1 + strokeWidth,
      thinning: 0,
      streamline: 0.5,
      smoothing: 0.5,
      simulatePressure: false,
      easing: easeOutSine,
      last,
    };
  }
  if (style === "solid") {
    if (isPen) {
      return {
        size: 1 + strokeWidth * 1.2,
        thinning: 0.62,
        streamline: 0.62,
        smoothing: 0.62,
        simulatePressure: false,
        easing: penEasing,
        last,
      };
    }
    return {
      size: strokeWidth,
      thinning: 0.5,
      streamline: modulate(strokeWidth, [9, 16], [0.64, 0.74]),
      smoothing: 0.62,
      easing: easeOutSine,
      simulatePressure: true,
      last,
    };
  }
  return {
    size: strokeWidth,
    thinning: 0,
    streamline: isPen ? 0.62 : modulate(strokeWidth, [9, 16], [0.64, 0.74]),
    smoothing: 0.62,
    simulatePressure: false,
    easing: linear,
    last,
  };
}

/**
 * Turns a closed polygon outline (from perfect-freehand's getStroke) into a
 * smooth closed SVG path of quadratic Bézier curves through segment midpoints.
 */
export function getSvgPathFromStroke(stroke: ReadonlyArray<ReadonlyArray<number>>, closed = true): string {
  const len = stroke.length;
  if (len === 0) {
    return "";
  }
  const first = stroke[0];
  if (!first) {
    return "";
  }
  if (len === 1) {
    return `M ${round(first[0] ?? 0)} ${round(first[1] ?? 0)} Z`;
  }
  if (len === 2) {
    const second = stroke[1] ?? first;
    return `M ${round(first[0] ?? 0)} ${round(first[1] ?? 0)} L ${round(second[0] ?? 0)} ${round(second[1] ?? 0)}${closed ? " Z" : ""}`;
  }
  const second = stroke[1] ?? first;
  const x0 = first[0] ?? 0;
  const y0 = first[1] ?? 0;
  const x1 = second[0] ?? x0;
  const y1 = second[1] ?? y0;
  const parts: Array<string> = [`M ${round((x0 + x1) / 2)} ${round((y0 + y1) / 2)}`];
  for (let i = 1; i < len; i += 1) {
    const curr = stroke[i];
    const next = stroke[(i + 1) % len];
    if (!curr || !next) {
      continue;
    }
    const cx = curr[0] ?? 0;
    const cy = curr[1] ?? 0;
    const nx = next[0] ?? cx;
    const ny = next[1] ?? cy;
    if (!closed && i === len - 1) {
      parts.push(`L ${round(cx)} ${round(cy)}`);
      break;
    }
    parts.push(`Q ${round(cx)} ${round(cy)} ${round((cx + nx) / 2)} ${round((cy + ny) / 2)}`);
  }
  if (closed) {
    parts.push(`Q ${round(x0)} ${round(y0)} ${round((x0 + x1) / 2)} ${round((y0 + y1) / 2)} Z`);
  }
  return parts.join(" ");
}

/**
 * Turns stroke centerline points into smooth quadratic Bézier SVG path commands,
 * matching tldraw's packages/tldraw/src/lib/shapes/shared/freehand/svg.ts.
 */
export function getCenterlineSvgPath(points: ReadonlyArray<{ x: number; y: number }>, closed = false): string {
  const len = points.length;
  if (len < 2) {
    return "";
  }
  const p0 = points[0];
  const p1 = points[1];
  if (!p0 || !p1) {
    return "";
  }
  const loop = closed && len > 2;
  const startX = loop ? (p0.x + p1.x) / 2 : p0.x;
  const startY = loop ? (p0.y + p1.y) / 2 : p0.y;
  if (len === 2) {
    return `M ${round(startX)} ${round(startY)} L ${round(p1.x)} ${round(p1.y)}`;
  }
  const parts: Array<string> = [`M ${round(startX)} ${round(startY)}`];
  for (let i = 1; i < len - 1; i += 1) {
    const curr = points[i];
    const next = points[i + 1];
    if (!curr || !next) {
      continue;
    }
    const midX = (curr.x + next.x) / 2;
    const midY = (curr.y + next.y) / 2;
    parts.push(`Q ${round(curr.x)} ${round(curr.y)} ${round(midX)} ${round(midY)}`);
  }
  const lastPoint = points[len - 1];
  if (lastPoint) {
    if (loop) {
      const mLastX = (lastPoint.x + p0.x) / 2;
      const mLastY = (lastPoint.y + p0.y) / 2;
      parts.push(
        `Q ${round(lastPoint.x)} ${round(lastPoint.y)} ${round(mLastX)} ${round(mLastY)}`,
        `Q ${round(p0.x)} ${round(p0.y)} ${round(startX)} ${round(startY)} Z`,
      );
    } else {
      parts.push(`L ${round(lastPoint.x)} ${round(lastPoint.y)}`);
    }
  }
  return parts.join(" ");
}

/** Matches tldraw's getDot helper for single-point tap strokes. */
export function getFreehandDotPath(point: FreehandPoint, strokeWidth: number): string {
  const r = Math.max(0.5, strokeWidth * 0.5);
  const x = round(point.x);
  const y = round(point.y);
  const rr = round(r);
  const d = round(r * 2);
  return `M ${x} ${y} m -${rr}, 0 a ${rr},${rr} 0 1,0 ${d},0 a ${rr},${rr} 0 1,0 -${d},0`;
}

/** Matches tldraw's getDrawShapeStrokeDashArray helper. */
export function getFreehandDashArray(
  style: FreehandStyle,
  strokeWidth: number,
  dotAdjustment = 0.1,
): string | undefined {
  if (style === "dashed") {
    return `${round(strokeWidth * 2)} ${round(strokeWidth * 2)}`;
  }
  if (style === "dotted") {
    return `${dotAdjustment} ${round(strokeWidth * 2)}`;
  }
  return undefined;
}

function toInputTuples(
  points: ReadonlyArray<FreehandPoint>,
  isPen: boolean,
): Array<[number, number] | [number, number, number]> {
  return points.map(({ x, y, pressure }) => (isPen && pressure !== undefined ? [x, y, pressure] : [x, y]));
}

export function freehandOutlinePath(points: ReadonlyArray<FreehandPoint>, size: number, last = true): string {
  if (points.length === 0) {
    return "";
  }
  const first = points[0];
  if (points.length === 1 && first) {
    return getFreehandDotPath(first, size);
  }
  const options = getFreehandStrokeOptions({ strokeWidth: size, style: "solid", last });
  const outline = getStroke(toInputTuples(points, false), options);
  return getSvgPathFromStroke(outline, true);
}

/**
 * Single shared renderer contract used by Project Mode nodes, live drawing preview,
 * and Presentation Mode annotations — mirroring tldraw's DrawShapeSvg.
 */
export function buildFreehandPathData(
  points: ReadonlyArray<FreehandPoint>,
  options: FreehandPathOptions,
): FreehandPathData {
  const strokeStyle = options.style ?? "solid";
  const isPen = options.isPen ?? false;
  const strokeWidth = Math.max(0.5, options.strokeWidth);
  if (points.length === 0) {
    return { mode: "fill", d: "" };
  }
  const first = points[0];
  if (points.length === 1 && first) {
    return { mode: "fill", d: getFreehandDotPath(first, strokeWidth) };
  }
  const strokeOptions = getFreehandStrokeOptions({ ...options, strokeWidth, style: strokeStyle, isPen });
  const input = toInputTuples(points, isPen);
  if (strokeStyle === "solid") {
    const outline = getStroke(input, strokeOptions);
    return { mode: "fill", d: getSvgPathFromStroke(outline, true) };
  }
  const strokePoints = getStrokePoints(input, strokeOptions);
  const d = getCenterlineSvgPath(
    strokePoints.map(({ point }) => ({ x: point[0] ?? 0, y: point[1] ?? 0 })),
    false,
  );
  if (!d && first) {
    return { mode: "fill", d: getFreehandDotPath(first, strokeWidth) };
  }
  const effectiveStrokeWidth = options.isHighlighter ? strokeOptions.size : strokeWidth;
  return {
    mode: "stroke",
    d,
    strokeWidth: effectiveStrokeWidth,
    strokeDasharray: getFreehandDashArray(strokeStyle, effectiveStrokeWidth, options.dotAdjustment ?? 0.1),
  };
}
