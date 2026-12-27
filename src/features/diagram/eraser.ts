import type { Node } from "@xyflow/react";

import { absoluteNodePosition } from "./editorModel";
import type { NodeData } from "./types";

export type SegmentPoint = { x: number; y: number };
export type Bounds = { minX: number; minY: number; maxX: number; maxY: number };

export function distanceToSegmentSquared(point: SegmentPoint, a: SegmentPoint, b: SegmentPoint): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq === 0) {
    const dx = point.x - a.x;
    const dy = point.y - a.y;
    return dx * dx + dy * dy;
  }
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * abx + (point.y - a.y) * aby) / lenSq));
  const dx = point.x - (a.x + abx * t);
  const dy = point.y - (a.y + aby * t);
  return dx * dx + dy * dy;
}

function orientation(a: SegmentPoint, b: SegmentPoint, c: SegmentPoint): number {
  return (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y);
}

function onSegment(a: SegmentPoint, b: SegmentPoint, p: SegmentPoint): boolean {
  return (
    Math.min(a.x, b.x) <= p.x && p.x <= Math.max(a.x, b.x) && Math.min(a.y, b.y) <= p.y && p.y <= Math.max(a.y, b.y)
  );
}

export function segmentsIntersect(a: SegmentPoint, b: SegmentPoint, c: SegmentPoint, d: SegmentPoint): boolean {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  if ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) {
    if ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0)) {
      return true;
    }
  }
  if (o1 === 0 && onSegment(a, b, c)) {
    return true;
  }
  if (o2 === 0 && onSegment(a, b, d)) {
    return true;
  }
  if (o3 === 0 && onSegment(c, d, a)) {
    return true;
  }
  if (o4 === 0 && onSegment(c, d, b)) {
    return true;
  }
  return false;
}

export function segmentToSegmentDistanceSquared(
  a: SegmentPoint,
  b: SegmentPoint,
  c: SegmentPoint,
  d: SegmentPoint,
): number {
  if (segmentsIntersect(a, b, c, d)) {
    return 0;
  }
  return Math.min(
    distanceToSegmentSquared(a, c, d),
    distanceToSegmentSquared(b, c, d),
    distanceToSegmentSquared(c, a, b),
    distanceToSegmentSquared(d, a, b),
  );
}

export function boundsIntersectsSegment(bounds: Bounds, a: SegmentPoint, b: SegmentPoint, margin: number): boolean {
  return !(
    bounds.minX - margin > Math.max(a.x, b.x) ||
    bounds.minY - margin > Math.max(a.y, b.y) ||
    bounds.maxX + margin < Math.min(a.x, b.x) ||
    bounds.maxY + margin < Math.min(a.y, b.y)
  );
}

/**
 * Exact segment-vs-polyline hit test matching tldraw's Polyline2d.hitTestLineSegment
 * so fast eraser swipes never tunnel past thin strokes.
 */
export function hitTestPolylineSegment(
  points: ReadonlyArray<SegmentPoint>,
  a: SegmentPoint,
  b: SegmentPoint,
  margin: number,
): boolean {
  const first = points[0];
  if (!first) {
    return false;
  }
  const marginSq = margin * margin;
  if (points.length === 1) {
    return distanceToSegmentSquared(first, a, b) <= marginSq;
  }
  for (let i = 1; i < points.length; i += 1) {
    const start = points[i - 1];
    const end = points[i];
    if (!start || !end) {
      continue;
    }
    if (segmentToSegmentDistanceSquared(a, b, start, end) <= marginSq) {
      return true;
    }
  }
  return false;
}

export function hitTestFreehandPoints(
  points: ReadonlyArray<SegmentPoint>,
  bounds: Bounds,
  a: SegmentPoint,
  b: SegmentPoint,
  margin: number,
): boolean {
  if (!boundsIntersectsSegment(bounds, a, b, margin)) {
    return false;
  }
  return hitTestPolylineSegment(points, a, b, margin);
}

export function pointInBounds(point: SegmentPoint, bounds: Bounds): boolean {
  return point.x >= bounds.minX && point.x <= bounds.maxX && point.y >= bounds.minY && point.y <= bounds.maxY;
}

export function hitTestRectSegment(
  bounds: Bounds,
  a: SegmentPoint,
  b: SegmentPoint,
  margin: number,
  filled = true,
): boolean {
  if (!boundsIntersectsSegment(bounds, a, b, margin)) {
    return false;
  }
  if (filled && (pointInBounds(a, bounds) || pointInBounds(b, bounds))) {
    return true;
  }
  const tl = { x: bounds.minX, y: bounds.minY };
  const tr = { x: bounds.maxX, y: bounds.minY };
  const br = { x: bounds.maxX, y: bounds.maxY };
  const bl = { x: bounds.minX, y: bounds.maxY };
  return hitTestPolylineSegment([tl, tr, br, bl, tl], a, b, margin);
}

export function hitTestNodeSegment(
  node: Node<NodeData>,
  nodes: Array<Node<NodeData>>,
  a: SegmentPoint,
  b: SegmentPoint,
  margin: number,
): boolean {
  const pos = absoluteNodePosition(node, nodes);
  const width = Number(node.measured?.width ?? node.width ?? node.style?.width ?? node.data.width ?? 170);
  const height = Number(node.measured?.height ?? node.height ?? node.style?.height ?? node.data.height ?? 76);
  const bounds: Bounds = {
    minX: pos.x,
    minY: pos.y,
    maxX: pos.x + width,
    maxY: pos.y + height,
  };
  if (node.data.kind === "freehand") {
    const freehandPoints = node.data.freehandPoints;
    if (!freehandPoints || freehandPoints.length === 0) {
      return false;
    }
    const strokeMargin = margin + Math.max(0, node.data.borderWidth) / 2;
    if (!boundsIntersectsSegment(bounds, a, b, strokeMargin)) {
      return false;
    }
    const worldPoints = freehandPoints.map((point) => ({
      x: pos.x + point.x * width,
      y: pos.y + point.y * height,
    }));
    return hitTestPolylineSegment(worldPoints, a, b, strokeMargin);
  }
  if (node.data.kind === "line") {
    const center = { x: pos.x + width / 2, y: pos.y + height / 2 };
    const angle = ((node.data.lineAngle ?? 0) * Math.PI) / 180;
    const dx = Math.cos(angle) * (width / 2);
    const dy = Math.sin(angle) * (width / 2);
    const start = { x: center.x - dx, y: center.y - dy };
    const end = { x: center.x + dx, y: center.y + dy };
    const lineMargin = margin + Math.max(0, node.data.lineWidth ?? 2) / 2;
    return segmentToSegmentDistanceSquared(a, b, start, end) <= lineMargin * lineMargin;
  }
  if (node.data.kind === "diamond") {
    const midX = pos.x + width / 2;
    const midY = pos.y + height / 2;
    const polygon = [
      { x: midX, y: pos.y },
      { x: pos.x + width, y: midY },
      { x: midX, y: pos.y + height },
      { x: pos.x, y: midY },
      { x: midX, y: pos.y },
    ];
    if (!boundsIntersectsSegment(bounds, a, b, margin)) {
      return false;
    }
    if (hitTestPolylineSegment(polygon, a, b, margin)) {
      return true;
    }
    // Check point inside diamond
    const norm = (p: SegmentPoint) =>
      Math.abs(p.x - midX) / Math.max(1, width / 2) + Math.abs(p.y - midY) / Math.max(1, height / 2) <= 1;
    return norm(a) || norm(b);
  }
  if (node.data.kind === "ellipse") {
    if (!boundsIntersectsSegment(bounds, a, b, margin)) {
      return false;
    }
    const cx = pos.x + width / 2;
    const cy = pos.y + height / 2;
    const rx = Math.max(1, width / 2 + margin);
    const ry = Math.max(1, height / 2 + margin);
    // Sample along the segment (fast and accurate for short pointer moves)
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / Math.max(4, margin)));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const px = a.x + (b.x - a.x) * t;
      const py = a.y + (b.y - a.y) * t;
      const nx = (px - cx) / rx;
      const ny = (py - cy) / ry;
      if (nx * nx + ny * ny <= 1) {
        return true;
      }
    }
    return false;
  }
  return hitTestRectSegment(bounds, a, b, margin, node.data.kind !== "container");
}

/** Smooth fading eraser scribble trail helper matching tldraw's subtle muted trail. */
export function drawScribbleTrail(
  canvas: HTMLCanvasElement,
  points: ReadonlyArray<{ x: number; y: number }>,
  color = "rgba(120, 140, 148, 0.32)",
  size = 12,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }
  const dpr = window.devicePixelRatio || 1;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.scale(dpr, dpr);
  if (points.length >= 2) {
    ctx.strokeStyle = color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const len = points.length;
    for (let i = 1; i < len; i += 1) {
      const prev = points[i - 1];
      const curr = points[i];
      if (!prev || !curr) {
        continue;
      }
      const progress = i / (len - 1);
      ctx.lineWidth = Math.max(1.5, size * progress);
      ctx.globalAlpha = 0.15 + progress * 0.65;
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(curr.x, curr.y);
      ctx.stroke();
    }
  }
  ctx.restore();
}
