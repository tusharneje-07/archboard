import { z } from "zod";

export const MAX_NODES = 200;
export const MAX_EDGES = 400;
const MAX_COORDINATE = 1_000_000;
const MAX_NODE_DIMENSION = 1_000_000;

const finiteNumber = z.number().finite();
const coordinateNumber = finiteNumber.min(-MAX_COORDINATE).max(MAX_COORDINATE);
const positiveNumber = finiteNumber.positive().max(MAX_NODE_DIMENSION);
const imageUrl = z
  .string()
  .url()
  .refine((value) => {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && parsed.username === "" && parsed.password === "" && parsed.hostname !== "";
  }, "imageUrl must be an absolute HTTPS URL without credentials.");
const markerSchema = z
  .object({
    type: z.string().min(1),
    color: z.string().optional(),
    width: positiveNumber.optional(),
    height: positiveNumber.optional(),
  })
  .strict();
const nodeDataSchema = z
  .object({
    kind: z.enum(["rectangle", "rounded", "ellipse", "diamond", "text", "image", "container", "freehand"]),
    label: z.string().optional(),
    html: z.boolean().optional(),
    fill: z.string().optional(),
    border: z.string().optional(),
    textColor: z.string().optional(),
    borderWidth: finiteNumber.optional(),
    borderStyle: z.string().optional(),
    sloppiness: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
    dashLength: finiteNumber.optional(),
    dashGap: finiteNumber.optional(),
    fillOpacity: finiteNumber.optional(),
    borderOpacity: finiteNumber.optional(),
    textOpacity: finiteNumber.optional(),
    radius: finiteNumber.optional(),
    fontFamily: z.string().optional(),
    fontSize: finiteNumber.optional(),
    fontWeight: finiteNumber.optional(),
    align: z.string().optional(),
    vertical: z.string().optional(),
    padding: finiteNumber.optional(),
    paddingX: finiteNumber.optional(),
    paddingY: finiteNumber.optional(),
    clipContent: z.boolean().optional(),
    layout: z.string().optional(),
    width: positiveNumber.optional(),
    height: positiveNumber.optional(),
    imageUrl: imageUrl.optional(),
    imagePosition: z.string().optional(),
    imageFit: z.string().optional(),
    imageSize: positiveNumber.optional(),
    imageOpacity: finiteNumber.optional(),
    imageRadius: finiteNumber.optional(),
    imageSource: z.string().optional(),
    imageAssetId: z.string().optional(),
    imageAssetSource: z.string().optional(),
    imageAssetName: z.string().optional(),
    imageSvgSource: z.string().optional(),
    imageSvgColors: z.record(z.string(), z.string()).optional(),
    freehandPoints: z.array(z.object({ x: finiteNumber, y: finiteNumber }).strict()).optional(),
    freehandStyle: z.enum(["solid", "dashed", "dotted"]).optional(),
    freehandHighlighter: z.boolean().optional(),
  })
  .passthrough();
export const diagramNodeSchema = z
  .object({
    id: z.string().min(1),
    type: z.enum(["shape", "freehand"]),
    position: z.object({ x: coordinateNumber, y: coordinateNumber }).strict(),
    parentId: z.string().optional(),
    extent: z.string().optional(),
    style: z.object({ width: positiveNumber, height: positiveNumber }).strict(),
    zIndex: finiteNumber.optional(),
    data: nodeDataSchema,
    handles: z.array(z.unknown()).optional(),
  })
  .strict();
const edgeDataSchema = z
  .object({
    route: z.enum(["straight", "orthogonal", "free"]).optional(),
    arrow: z.enum(["none", "single", "double"]).optional(),
    stroke: z.string().optional(),
    width: positiveNumber.optional(),
    dashed: z.boolean().optional(),
    dash: finiteNumber.optional(),
    gap: finiteNumber.optional(),
    label: z.string().optional(),
    labelAt: z.union([z.enum(["source", "mid", "target"]), finiteNumber]).optional(),
    labelDirection: z.string().optional(),
    labelHtml: z.boolean().optional(),
    labelFontFamily: z.string().optional(),
    labelFontSize: finiteNumber.optional(),
    labelFontWeight: finiteNumber.optional(),
  })
  .passthrough();
export const diagramEdgeSchema = z
  .object({
    id: z.string().min(1),
    source: z.string().min(1),
    target: z.string().min(1),
    type: z.literal("smart"),
    sourceHandle: z.enum(["top", "bottom", "left", "right"]).optional(),
    targetHandle: z.enum(["bottom-target", "left-target", "right-target"]).optional(),
    markerStart: markerSchema.optional(),
    markerEnd: markerSchema.optional(),
    data: edgeDataSchema,
  })
  .strict();
export const diagramSchema = z
  .object({ nodes: z.array(diagramNodeSchema).max(MAX_NODES), edges: z.array(diagramEdgeSchema).max(MAX_EDGES) })
  .strict();

export const sourceHandles = new Set(["top", "bottom", "left", "right"]);
export const targetHandles = new Set(["bottom-target", "left-target", "right-target"]);

export function loadDiagramContract(): string {
  return JSON.stringify(
    {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      ...z.toJSONSchema(diagramSchema),
      "x-archboard": {
        arrowDirection: "source-to-target",
        defaultTargetHandle: "top",
        sourceHandles: [...sourceHandles],
        targetHandles: [...targetHandles],
        storageFormat: {
          schemaVersion: 2,
          description:
            "Compact lossless storage format supported by encodeDiagram/decodeDiagram. Accepts legacy unversioned { nodes, edges } and versioned compact { schemaVersion: 2, colors?, styles?, edgeStyles?, assets?, nodes, edges, runtime? }.",
          precedence: [
            "versioned node/edge meta defaults",
            "versioned shape-kind defaults",
            "referenced styles/edgeStyles/assets",
            "element overrides (d)",
            "exact omit/ext restoration",
          ],
          tuples: { pos: "[x, y]", size: "[width, height]", labelOffset: "[x, y]" },
        },
      },
    },
    null,
    2,
  );
}

export function generatedDiagramSkill() {
  return `# Archboard Diagram JSON Skill\n\nGenerated from the renderer schema.\n\n\`\`\`json\n${loadDiagramContract()}\n\`\`\`\n`;
}
