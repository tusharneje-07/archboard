import { applyPatch, deepClone } from "fast-json-patch";
import { z } from "zod";

import type { Metadata } from "../../lib/validation";
import { isError, metadataSchema } from "../../lib/validation";

export const pointSchema = z.object({ x: z.number(), y: z.number() });
export type DiagramPoint = z.infer<typeof pointSchema>;
export const diagramNodeSchema = z.looseObject({
  id: z.string(),
  position: pointSchema,
  data: metadataSchema,
  type: z.string().optional(),
  parentId: z.string().optional(),
  extent: z.string().optional(),
  zIndex: z.number().optional(),
  style: metadataSchema.optional(),
});
export const diagramEdgeSchema = z.looseObject({
  id: z.string(),
  source: z.string(),
  target: z.string(),
  data: metadataSchema.optional(),
  sourceHandle: z.string().nullable().optional(),
  targetHandle: z.string().nullable().optional(),
  markerEnd: z.unknown().optional(),
  markerStart: z.unknown().optional(),
});
export const diagramReferenceSchema = z.object({
  src: z.string(),
  width: z.number().optional(),
  height: z.number().optional(),
  opacity: z.number(),
  position: pointSchema,
});
export const diagramSchema = z.object({
  nodes: z.array(diagramNodeSchema),
  edges: z.array(diagramEdgeSchema),
  referenceImage: diagramReferenceSchema.optional(),
});
export type DiagramNode = z.infer<typeof diagramNodeSchema>;
export type DiagramEdge = z.infer<typeof diagramEdgeSchema>;
export type DiagramReference = z.infer<typeof diagramReferenceSchema>;
export type Diagram = z.infer<typeof diagramSchema>;
const patchSchema = z.array(
  z.discriminatedUnion("op", [
    z.object({ op: z.literal("add"), path: z.string(), value: z.unknown() }),
    z.object({ op: z.literal("replace"), path: z.string(), value: z.unknown() }),
    z.object({ op: z.literal("test"), path: z.string(), value: z.unknown() }),
    z.object({ op: z.literal("remove"), path: z.string() }),
    z.object({ op: z.literal("move"), path: z.string(), from: z.string() }),
    z.object({ op: z.literal("copy"), path: z.string(), from: z.string() }),
  ]),
);

const shapeKinds = [
  "rectangle",
  "rounded",
  "ellipse",
  "diamond",
  "text",
  "image",
  "container",
  "line",
  "freehand",
] as const;
const transientFields = ["measured", "selected", "dragging"];

const isRecord = (value: unknown): value is Metadata =>
  Boolean(value && typeof value === "object" && !Array.isArray(value));
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isPoint = (value: unknown): value is DiagramPoint => isRecord(value) && isNumber(value.x) && isNumber(value.y);
const nodeSize = (node: DiagramNode) => ({
  width: Number(node.style?.width ?? node.data?.width ?? 0),
  height: Number(node.style?.height ?? node.data?.height ?? 0),
});

function stripTransient(diagram: Diagram): Diagram {
  const clone = diagramSchema.parse(deepClone(diagram));
  for (const node of Array.isArray(clone.nodes) ? clone.nodes : []) {
    if (!isRecord(node)) {
      continue;
    }
    for (const field of transientFields) {
      delete node[field];
    }
  }
  for (const edge of Array.isArray(clone.edges) ? clone.edges : []) {
    if (!isRecord(edge)) {
      continue;
    }
    for (const field of transientFields) {
      delete edge[field];
    }
  }
  return clone;
}

function connectionPointIds(kind: unknown, value: unknown): Array<string> {
  if (kind === "line" || kind === "text" || kind === "freehand") {
    return [];
  }
  const count = value === 4 || value === 8 || value === 12 || value === 16 ? value : 4;
  if (kind === "ellipse" || kind === "diamond") {
    return Array.from({ length: count }, (_, index) => {
      const cardinal =
        index === 0
          ? "top"
          : index === count / 4
            ? "right"
            : index === count / 2
              ? "bottom"
              : index === (count * 3) / 4
                ? "left"
                : "";
      return cardinal || `${kind === "ellipse" ? "e" : "d"}${index}`;
    });
  }
  const perSide = count / 4;
  return ["top", "right", "bottom", "left"].flatMap((side) =>
    Array.from({ length: perSide }, (_, index) => {
      const isCenter = perSide % 2 === 1 && index === (perSide - 1) / 2;
      return isCenter ? side : `${side}-${index}`;
    }),
  );
}

function handleError(
  edge: DiagramEdge,
  node: DiagramNode,
  handle: string | null | undefined,
  target: boolean,
): string | null {
  if (handle === null || handle === undefined || handle === "") {
    return null;
  }
  const field = target ? "targetHandle" : "sourceHandle";
  if (typeof handle !== "string") {
    return `edge ${edge.id}: ${field} must be a string (found ${JSON.stringify(handle)}).`;
  }
  if (node.data?.kind === "line") {
    const expected = target ? "start" : "end";
    return handle === expected
      ? null
      : `edge ${edge.id}: ${field} ${JSON.stringify(handle)} is invalid for line node ${node.id}; use "${expected}".`;
  }
  if (node.data?.kind === "text" || node.data?.kind === "freehand") {
    return `edge ${edge.id}: ${field} ${JSON.stringify(handle)} is invalid because ${node.data.kind} node ${node.id} has no handles.`;
  }
  const ids = connectionPointIds(node.data?.kind, node.data?.connectionPoints);
  const base = target ? handle.replace(/-target$/, "") : handle;
  if (target && !handle.endsWith("-target")) {
    return `edge ${edge.id}: ${field} ${JSON.stringify(handle)} is invalid for node ${node.id}; target handles end in "-target", for example "${ids[0]}-target".`;
  }
  if (!ids.includes(base)) {
    const valid = ids.map((id) => (target ? `${id}-target` : id));
    return `edge ${edge.id}: ${field} ${JSON.stringify(handle)} is invalid for node ${node.id}; valid handles are ${valid.join(", ")}.`;
  }
  return null;
}

function checkEnum(
  errors: Array<string>,
  owner: string,
  field: string,
  value: unknown,
  allowed: ReadonlyArray<string>,
) {
  if (value === undefined) {
    return;
  }
  if (typeof value !== "string" || !allowed.includes(value)) {
    errors.push(`${owner}: ${field} must be one of ${allowed.join(", ")} (found ${JSON.stringify(value)}).`);
  }
}

export function readDiagram(diagram: Diagram): Diagram {
  return stripTransient(diagram);
}

export function lintDiagram(diagram: Diagram): Array<string> {
  const errors: Array<string> = [];
  const rawNodes: Array<unknown> = Array.isArray(diagram.nodes) ? diagram.nodes : [];
  const rawEdges: Array<unknown> = Array.isArray(diagram.edges) ? diagram.edges : [];
  if (!Array.isArray(diagram.nodes)) {
    errors.push("diagram.nodes must be an array.");
  }
  if (!Array.isArray(diagram.edges)) {
    errors.push("diagram.edges must be an array.");
  }
  rawNodes.forEach((node, index) => {
    if (!isRecord(node)) {
      errors.push(`node nodes[${index}]: must be an object.`);
    }
  });
  rawEdges.forEach((edge, index) => {
    if (!isRecord(edge)) {
      errors.push(`edge edges[${index}]: must be an object.`);
    }
  });
  const nodes = Array.isArray(diagram.nodes) ? diagram.nodes.filter(isRecord) : [];
  const edges = Array.isArray(diagram.edges) ? diagram.edges.filter(isRecord) : [];
  const nodeIds = new Set<string>();
  const nodeIndex = new Map<string, number>();
  const byId = new Map<string, DiagramNode>();

  nodes.forEach((node, index) => {
    const label = typeof node.id === "string" && node.id ? node.id : `nodes[${index}]`;
    if (typeof node.id !== "string" || !node.id) {
      errors.push(`node ${label}: id is required.`);
    } else if (nodeIds.has(node.id)) {
      errors.push(`node ${node.id}: duplicate node id.`);
    } else {
      nodeIds.add(node.id);
      nodeIndex.set(node.id, index);
      byId.set(node.id, node);
    }
    if (!isPoint(node.position)) {
      errors.push(`node ${label}: position must have finite x and y numbers.`);
    }
    if (!isRecord(node.data)) {
      errors.push(`node ${label}: data is required.`);
      return;
    }
    const kind = node.data.kind;
    if (typeof kind !== "string" || !shapeKinds.some((shapeKind) => shapeKind === kind)) {
      errors.push(`node ${label}: data.kind must be one of ${shapeKinds.join(", ")} (found ${JSON.stringify(kind)}).`);
    }
    if (typeof node.data.label !== "string") {
      errors.push(`node ${label}: data.label must be a string.`);
    }
    const styleWidth = node.style?.width;
    const styleHeight = node.style?.height;
    const dataWidth = node.data.width;
    const dataHeight = node.data.height;
    if (!isNumber(styleWidth)) {
      errors.push(`node ${label}: style.width must be a number.`);
    }
    if (!isNumber(styleHeight)) {
      errors.push(`node ${label}: style.height must be a number.`);
    }
    if (!isNumber(dataWidth)) {
      errors.push(`node ${label}: data.width must be a number.`);
    }
    if (!isNumber(dataHeight)) {
      errors.push(`node ${label}: data.height must be a number.`);
    }
    if (isNumber(styleWidth) && isNumber(dataWidth) && styleWidth !== dataWidth) {
      errors.push(`node ${label}: style.width ${styleWidth} must equal data.width ${dataWidth}.`);
    }
    if (isNumber(styleHeight) && isNumber(dataHeight) && styleHeight !== dataHeight) {
      errors.push(`node ${label}: style.height ${styleHeight} must equal data.height ${dataHeight}.`);
    }
    if (kind === "diamond" && isNumber(styleWidth) && isNumber(styleHeight) && styleWidth !== styleHeight) {
      errors.push(`node ${label}: diamond width ${styleWidth} must equal height ${styleHeight}.`);
    }
    checkEnum(errors, `node ${label}`, "data.borderStyle", node.data.borderStyle, ["solid", "dashed"]);
    checkEnum(errors, `node ${label}`, "data.align", node.data.align, ["left", "center", "right"]);
    checkEnum(errors, `node ${label}`, "data.vertical", node.data.vertical, ["top", "center", "bottom"]);
    checkEnum(errors, `node ${label}`, "data.wrapMode", node.data.wrapMode, ["wrap", "nowrap", "break-word"]);
    checkEnum(errors, `node ${label}`, "data.layout", node.data.layout, ["free", "grid", "horizontal", "vertical"]);
    checkEnum(errors, `node ${label}`, "data.imagePosition", node.data.imagePosition, [
      "left",
      "right",
      "top",
      "bottom",
      "center",
    ]);
    checkEnum(errors, `node ${label}`, "data.imageFit", node.data.imageFit, ["cover", "contain", "fill"]);
    checkEnum(errors, `node ${label}`, "data.imageSource", node.data.imageSource, ["url", "upload", "store"]);
    checkEnum(errors, `node ${label}`, "data.imageAssetSource", node.data.imageAssetSource, [
      "simple-icons",
      "svg-logos",
      "iconify",
    ]);
    checkEnum(errors, `node ${label}`, "data.lineArrow", node.data.lineArrow, ["none", "single", "double"]);
    checkEnum(errors, `node ${label}`, "data.lineRoute", node.data.lineRoute, ["straight", "orthogonal", "free"]);
    checkEnum(errors, `node ${label}`, "data.lineLabelDirection", node.data.lineLabelDirection, [
      "horizontal",
      "along",
      "vertical",
    ]);
    checkEnum(errors, `node ${label}`, "data.lineLabelShape", node.data.lineLabelShape, [
      "connector",
      "rectangle",
      "diamond",
      "circle",
      "image",
    ]);
    checkEnum(errors, `node ${label}`, "data.lineLabelImageFit", node.data.lineLabelImageFit, [
      "cover",
      "contain",
      "fill",
    ]);
    checkEnum(errors, `node ${label}`, "data.lineLabelBorderStyle", node.data.lineLabelBorderStyle, [
      "solid",
      "dashed",
    ]);
    if (
      node.data.connectionPoints !== undefined &&
      (!isNumber(node.data.connectionPoints) || ![4, 8, 12, 16].includes(node.data.connectionPoints))
    ) {
      errors.push(
        `node ${label}: data.connectionPoints must be 4, 8, 12, or 16 (found ${JSON.stringify(node.data.connectionPoints)}).`,
      );
    }
  });

  nodes.forEach((node) => {
    const label = typeof node.id === "string" && node.id ? node.id : "node";
    if (node.parentId === undefined) {
      return;
    }
    if (typeof node.parentId !== "string" || !node.parentId) {
      errors.push(`node ${label}: parentId must be a non-empty node id when present.`);
      return;
    }
    const parent = byId.get(node.parentId);
    if (!parent) {
      errors.push(`node ${label}: parentId ${JSON.stringify(node.parentId)} does not exist.`);
      return;
    }
    if (parent.data?.kind !== "container") {
      errors.push(`node ${label}: parentId ${JSON.stringify(node.parentId)} must reference a container node.`);
    }
    if (node.extent !== "parent") {
      errors.push(
        `node ${label}: extent must be "parent" when parentId is set (found ${JSON.stringify(node.extent)}).`,
      );
    }
    const parentIndex = nodeIndex.get(parent.id);
    const childIndex = nodeIndex.get(node.id);
    if (parentIndex !== undefined && childIndex !== undefined && parentIndex > childIndex) {
      errors.push(
        `node ${label}: parent ${parent.id} must appear before it in nodes (parent index ${parentIndex}, child index ${childIndex}).`,
      );
    }
    const seen = new Set<string>([node.id]);
    let cursor: DiagramNode | undefined = parent;
    while (cursor?.parentId) {
      if (seen.has(cursor.id)) {
        errors.push(`node ${label}: parent chain contains a cycle through ${cursor.id}.`);
        break;
      }
      seen.add(cursor.id);
      cursor = byId.get(cursor.parentId);
    }
    const child = nodeSize(node);
    const box = nodeSize(parent);
    if (
      isPoint(node.position) &&
      isNumber(child.width) &&
      isNumber(child.height) &&
      isNumber(box.width) &&
      isNumber(box.height)
    ) {
      const right = node.position.x + child.width;
      const bottom = node.position.y + child.height;
      if (node.position.x < 0 || node.position.y < 0 || right > box.width || bottom > box.height) {
        errors.push(
          `node ${label}: relative box [x ${node.position.x}, y ${node.position.y}, right ${right}, bottom ${bottom}] must fit inside parent ${parent.id} width ${box.width}, height ${box.height}.`,
        );
      }
    }
    if (parent.data?.kind === "container") {
      const parentZ = Number(parent.zIndex ?? 0);
      const childZ = Number(node.zIndex ?? 0);
      if (!(parentZ < childZ)) {
        errors.push(
          `node ${label}: zIndex ${childZ} must be higher than parent container ${parent.id} zIndex ${parentZ}.`,
        );
      }
    }
  });

  const edgeIds = new Set<string>();
  edges.forEach((edge, index) => {
    const label = typeof edge.id === "string" && edge.id ? edge.id : `edges[${index}]`;
    if (typeof edge.id !== "string" || !edge.id) {
      errors.push(`edge ${label}: id is required.`);
    } else if (edgeIds.has(edge.id)) {
      errors.push(`edge ${edge.id}: duplicate edge id.`);
    } else {
      edgeIds.add(edge.id);
    }
    if (typeof edge.source !== "string" || !byId.has(edge.source)) {
      errors.push(`edge ${label}: source ${JSON.stringify(edge.source)} does not exist.`);
    }
    if (typeof edge.target !== "string" || !byId.has(edge.target)) {
      errors.push(`edge ${label}: target ${JSON.stringify(edge.target)} does not exist.`);
    }
    if (!isRecord(edge.data)) {
      errors.push(`edge ${label}: data is required.`);
    } else {
      for (const field of ["route", "arrow", "stroke", "width"]) {
        if (edge.data[field] === undefined) {
          errors.push(`edge ${label}: data.${field} is required.`);
        }
      }
      checkEnum(errors, `edge ${label}`, "data.route", edge.data.route, ["straight", "orthogonal", "free"]);
      checkEnum(errors, `edge ${label}`, "data.arrow", edge.data.arrow, ["none", "single", "double"]);
      checkEnum(errors, `edge ${label}`, "data.labelDirection", edge.data.labelDirection, [
        "horizontal",
        "along",
        "vertical",
      ]);
      checkEnum(errors, `edge ${label}`, "data.labelAlign", edge.data.labelAlign, ["left", "center", "right"]);
      checkEnum(errors, `edge ${label}`, "data.labelShape", edge.data.labelShape, [
        "connector",
        "rectangle",
        "diamond",
        "circle",
        "image",
      ]);
      checkEnum(errors, `edge ${label}`, "data.labelImageFit", edge.data.labelImageFit, ["cover", "contain", "fill"]);
      checkEnum(errors, `edge ${label}`, "data.labelBorderStyle", edge.data.labelBorderStyle, ["solid", "dashed"]);
      if (edge.data.stroke !== undefined && typeof edge.data.stroke !== "string") {
        errors.push(`edge ${label}: data.stroke must be a string.`);
      }
      if (edge.data.width !== undefined && !isNumber(edge.data.width)) {
        errors.push(`edge ${label}: data.width must be a number.`);
      }
    }
    for (const field of ["markerStart", "markerEnd"] as const) {
      const value = edge[field];
      if (value === null || value === undefined) {
        continue;
      }
      const marker = isRecord(value) ? value : undefined;
      if (!marker || marker.color !== edge.data?.stroke || marker.type !== "arrowclosed") {
        errors.push(`edge ${label}: ${field} must be an arrowclosed marker matching data.stroke.`);
      }
    }
    if (
      edge.data?.arrow === "none" &&
      ((edge.markerStart !== null && edge.markerStart !== undefined) ||
        (edge.markerEnd !== null && edge.markerEnd !== undefined))
    ) {
      errors.push(`edge ${label}: arrow none cannot have marker metadata.`);
    }
    if (edge.data?.arrow === "single" && edge.markerStart !== null && edge.markerStart !== undefined) {
      errors.push(`edge ${label}: arrow single cannot have markerStart.`);
    }
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    if (source) {
      const error = handleError(edge, source, edge.sourceHandle, false);
      if (error) {
        errors.push(error);
      }
    }
    if (target) {
      const error = handleError(edge, target, edge.targetHandle, true);
      if (error) {
        errors.push(error);
      }
    }
  });

  const siblings = new Map<string, Array<DiagramNode>>();
  for (const node of nodes) {
    const key = node.parentId ?? "";
    siblings.set(key, [...(siblings.get(key) ?? []), node]);
  }
  for (const group of siblings.values()) {
    for (const [first, a] of group.entries()) {
      for (let second = first + 1; second < group.length; second++) {
        const b = group[second];
        if (!b || !isPoint(a.position) || !isPoint(b.position)) {
          continue;
        }
        const aSize = nodeSize(a);
        const bSize = nodeSize(b);
        if (![aSize.width, aSize.height, bSize.width, bSize.height].every(isNumber)) {
          continue;
        }
        const overlaps =
          a.position.x < b.position.x + bSize.width &&
          a.position.x + aSize.width > b.position.x &&
          a.position.y < b.position.y + bSize.height &&
          a.position.y + aSize.height > b.position.y;
        if (overlaps) {
          errors.push(
            `nodes ${a.id} and ${b.id} overlap: ${a.id} box [x ${a.position.x}, y ${a.position.y}, width ${aSize.width}, height ${aSize.height}] intersects ${b.id} box [x ${b.position.x}, y ${b.position.y}, width ${bSize.width}, height ${bSize.height}].`,
          );
        }
      }
    }
  }

  return errors;
}

export function applyDiagramPatch(
  diagram: Diagram,
  patch: unknown,
): { ok: true; diagram: Diagram } | { ok: false; errors: Array<string> } {
  if (!Array.isArray(patch)) {
    return { ok: false, errors: ["patch must be an array of RFC 6902 operations."] };
  }
  const draft = diagramSchema.parse(deepClone(diagram));
  try {
    applyPatch(draft, patchSchema.parse(patch), true, true);
  } catch (error) {
    return { ok: false, errors: [`Patch failed: ${isError(error) ? error.message : String(error)}`] };
  }
  const candidate: unknown = draft;
  if (!isRecord(candidate) || !Array.isArray(candidate.nodes) || !Array.isArray(candidate.edges)) {
    return { ok: false, errors: ["diagram must contain nodes and edges arrays."] };
  }
  const next = stripTransient(draft);
  const errors = lintDiagram(next);
  return errors.length ? { ok: false, errors } : { ok: true, diagram: next };
}
