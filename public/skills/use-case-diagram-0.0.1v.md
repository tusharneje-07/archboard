# Use Case Diagram Skill

Version: 0.0.1v

Use this skill to analyze, create, improve, or explain UML use case diagrams. Treat the diagram as a concise view of system scope and actor goals, supported by written use case descriptions where behavior needs detail.

## Purpose and limits

A use case diagram shows the subject, external roles, goals the subject supports, and relationships among them. It is a behavioral UML diagram. It does not show execution order, internal algorithms, data structures, UI clicks, or non-functional targets. Do not encode these as diagram elements; use a description or a suitable complementary diagram instead.

A use case model includes the diagram and the written descriptions. A scenario is one particular path through a use case, including success or failure.

## Core elements

- **Subject:** Draw a named system boundary. Put use cases inside and actors outside. Choose a precise scope first; changing the subject can change which participants count as actors.
- **Actor:** A role outside the subject, played by a person, organization, external system, device, or time trigger. Name the role with a singular noun, not a person's name or a specific machine instance. Distinguish primary goal-seeking actors from supporting actors when useful; left/right placement is a readability convention.
- **Use case:** An ellipse named with a concise verb phrase describing a complete, valuable actor goal, such as `Place Order` or `Withdraw Cash`. Include meaningful variations and failure outcomes in its description. Avoid tiny UI actions (`Click Submit`), vague buckets (`Manage Everything`), and implementation operations.
- **Extension point:** A named place in a base use case where optional extending behavior may be inserted. Keep names unique within that use case.
- **Note:** Use a folded-corner note and dashed connector for conditions or explanatory remarks when needed.

## Relationships and arrow directions

| Relationship | Notation and meaning | Direction |
| --- | --- | --- |
| Association | Solid line; actor participates in a use case | Connect actor to use case. Arrowhead is optional and only indicates navigability/initiator convention. |
| «include» | Dashed dependency; base always inserts the included behavior at a location | Base use case → included use case |
| «extend» | Dashed dependency; conditional or optional behavior augments a complete base at an extension point | Extension use case → base use case |
| Generalization | Solid line with hollow triangle; specialized role/use case inherits from the general one | Child → parent |

Use `«include»` when shared required behavior is factored out, commonly behavior used by two or more use cases. Do not use it simply to split a use case into steps. Include cycles are invalid.

Use `«extend»` when the base is meaningful on its own and added behavior applies under a condition. The condition is optional; if omitted, the extension applies when its extension point is reached. Show the extension point on the base and make the condition clear, often with a note.

Use generalization only for a genuine “is a kind of” relationship. A child actor inherits the parent actor's associations. Do not use generalization to mean sequence or reuse.

## Build a diagram

1. State the subject and its boundary in one sentence.
2. Identify external roles: who wants outcomes, supports the subject, or exchanges information with it?
3. For each actor, list goals that deliver observable value. Merge duplicates and remove implementation steps.
4. Name each use case as a short verb phrase and place it inside the subject boundary.
5. Connect participating actors with associations. Do not connect actors to each other or connect use cases with plain associations.
6. Add include, extend, or generalization only where their precise semantics apply. Check every arrow direction and label.
7. Add extension points and conditions for extensions. Keep detailed flow out of the picture.
8. Write descriptions for important use cases, then review the diagram for scope, omissions, and readability.

## Use case description template

For each important use case, record:

- **Name and goal**
- **Primary actor** and supporting actors
- **Trigger**
- **Preconditions**
- **Success guarantee / postconditions**
- **Main success scenario:** numbered actor/system exchanges
- **Extensions:** condition and the step or extension point where each branches
- **Failure guarantees:** what remains true after failure
- **Special requirements:** relevant quality constraints, kept out of the diagram itself

Write observable behavior, not UI choreography or presumed implementation. Keep the main scenario focused and describe alternatives as explicit extensions or branches.

## Worked example: library borrowing

Subject: `Library System`. Actors: `Member` and `Payment Service` (if the subject delegates payment externally). Use cases: `Borrow Book`, `Return Book`, `Authenticate`, and `Pay Fine`.

- Associate `Member` with `Borrow Book` and `Return Book`.
- `Borrow Book` «include» `Authenticate` when authentication is a required shared behavior.
- `Pay Fine` «extend» `Return Book` at extension point `assess overdue`, with condition `[book is overdue]`.
- If `Payment Service` participates in `Pay Fine`, associate it with that use case.

Do not place `Enter PIN` or `Click Borrow` as goal use cases. Describe those interactions in the relevant use case specification if needed.

## Quality review

Before delivering a diagram, verify:

- The subject boundary is explicit and named.
- Actors are external roles, named consistently, and all relevant external systems/devices are considered.
- Each use case expresses a meaningful actor or stakeholder goal and uses a verb phrase.
- Associations represent participation; no actor-to-actor or use-case-to-use-case associations appear.
- «include» always points base → included and represents required inserted behavior.
- «extend» points extension → base, has a meaningful standalone base, and identifies its extension point and condition when applicable.
- Generalization points child → parent and means specialization.
- The diagram does not imply sequence, internal design, or detailed workflow.
- The diagram remains readable; descriptions hold detailed steps, variations, and failure behavior.

## Common errors to catch

- Treating a person or named machine as an actor instead of naming its role.
- Putting an actor inside the subject boundary or leaving the boundary unnamed.
- Naming use cases as nouns, screens, buttons, or internal operations.
- Reversing «include» or «extend» arrows.
- Using «extend» where the base cannot stand alone, or «include» for conditional behavior.
- Omitting an extension point or unclear condition.
- Creating include cycles or using generalization as a flow arrow.
- Assuming visual placement communicates order.
- Expecting the diagram alone to specify all requirements.

## Explain the model

When explaining a diagram, identify the subject and its scope first, then actors and goals, then relationships with their direction and semantics. Separate what the picture states from assumptions and details that need a use case description. If the request is ambiguous, state the smallest reasonable scope assumption and flag decisions that could alter the actor boundary or goals.

# Archboard JSON generation contract

This specialized skill is self-contained. The following Archboard Diagram JSON Skill 0.2v contract defines the valid import structure, node and edge fields, renderer constraints, and validation requirements for the output. Apply its JSON rules to every generated diagram. The use case modeling instructions above determine the UML meaning; they take precedence over generic architecture examples and layout choices in the contract below.

---
name: archboard-diagram
description: Generate valid Archboard architecture diagrams with clear layouts, useful service icons, image annotations, and the Archboard JSON contract.
---

# Archboard Diagram JSON Skill

**Version:** 0.0.2v (Latest)

Use this skill when generating an architecture diagram that will be imported into Archboard.

## Output Contract

The final import file must be exactly one JSON object with exactly two top-level properties:

```json
{
  "nodes": [],
  "edges": []
}
```

Return valid JSON only when the user asks for an import file. Do not add Markdown, comments, explanations, trailing commas, or JavaScript expressions around the JSON. Every edge reference must resolve to an existing node ID.

## Generation Rules

Generate the diagram in this order: nodes, positions and sizes, then edges. Never invent an edge before both endpoint nodes and their physical relationship are known.

- Use a left-to-right layout for flows or a top-to-bottom layout for hierarchies.
- Use `arrow: "single"` for normal flow. The arrow always points from `source` to `target`.
- Use `route: "orthogonal"` for a hierarchy or process flow. Use `route: "straight"` only when the direct corridor is clear.
- Use `route: "free"` only for a genuine feedback, retry, error, or return loop. Never use free curves for ordinary parent-to-child edges.
- For a node above a child, use `sourceHandle: "bottom"` and omit `targetHandle`. The default target is the child's top target handle.
- For a node left of a child, use `sourceHandle: "right"` and `targetHandle: "left-target"`.
- For a node right of a child, use `sourceHandle: "left"` and `targetHandle: "right-target"`.
- For a node below a child, use `sourceHandle: "top"` and `targetHandle: "bottom-target"`.
- Do not use `sourceHandle: "left"` or `sourceHandle: "right"` for a vertical parent-to-child connection unless the user explicitly requests a side connection.
- Do not use `targetHandle: "top"`; use `top-target` when explicitly selecting the cardinal top point, or omit `targetHandle` to use the default top target. In the interactive editor, explicit target IDs are generated connection-point IDs with a `-target` suffix, such as `top-target`, `right-target`, `bottom-target`, `left-target`, `top-0-target`, `e1-target`, and `d3-target`. The MCP renderer is a separate fixed four-sided contract: its explicit target IDs remain `bottom-target`, `left-target`, and `right-target`, and its top target must omit `targetHandle`.
- Do not reverse `source` and `target` to make an arrow look right. Fix the semantic direction first, then choose handles.
- Do not use `double` for ordinary request/response flows. Use two clearly directed `single` edges if the directions need separate labels.

### Hierarchy Pattern

For one parent with several children below it, place the parent above the children and use one orthogonal edge per child. Every edge must use the same source and target handle policy:

```json
{
  "id": "parent-to-child",
  "source": "parent",
  "target": "child",
  "type": "smart",
  "sourceHandle": "bottom",
  "data": {
    "route": "orthogonal",
    "arrow": "single",
    "stroke": "#202020",
    "width": 1.5,
    "dashed": false,
    "dash": 6,
    "gap": 5,
    "label": "",
    "labelDirection": "horizontal",
    "labelHtml": false
  },
  "markerEnd": { "type": "arrowclosed", "color": "#202020" }
}
```

Do not replace this pattern with curved edges, side handles, or reversed edges merely because the child is horizontally offset. The route may use elbows, but the semantic source remains the parent and the target remains the child.

## Node Schema

Every node uses this base structure:

```json
{
  "id": "api-gateway",
  "type": "shape",
  "position": { "x": 360, "y": 180 },
  "style": { "width": 190, "height": 76 },
  "zIndex": 2,
  "data": {
    "kind": "rounded",
    "label": "API Gateway",
    "html": false,
    "fill": "#DDF4FF",
    "border": "#5B9DBB",
    "textColor": "#173746",
    "borderWidth": 1,
    "borderStyle": "solid",
    "radius": 10,
    "fontFamily": "Arial",
    "fontSize": 14,
    "fontWeight": 600,
    "align": "center",
    "vertical": "center",
    "padding": 12,
    "width": 190,
    "height": 76
  }
}
```

### Required node properties

- `id`: unique stable string. Use deterministic IDs such as `web-api`, `postgres`, and `web-frame`.
- `type`: always `shape`.
- `position`: `{ "x": number, "y": number }`.
- `style.width` and `style.height`: the rendered dimensions in pixels.
- `data.kind`: one of `rectangle`, `rounded`, `ellipse`, `diamond`, `text`, `image`, or `container`.
- `data.label`: visible text. Use `\n` for plain-text line breaks.
- `data.html`: `false` for normal text; use `true` only for intentionally formatted, safe HTML.
- `data.fill`, `data.border`, and `data.textColor`: hex colors or `transparent`.
- `data.borderWidth`: normally `0` through `5`.
- `data.borderStyle`: `solid` or `dashed`.
- `data.radius`: corner radius in pixels.
- `data.fontFamily`, `data.fontSize`, and `data.fontWeight`.
- `data.align`: `left`, `center`, or `right`.
- `data.vertical`: `top`, `center`, or `bottom`.
- `data.padding`: inner padding in pixels.
- `data.width` and `data.height`: keep these equal to `style.width` and `style.height`.

### Optional style properties

- `fillOpacity`, `borderOpacity`, and `textOpacity`: numbers from `0` to `100`.
- `dashLength` and `dashGap`: numbers used for custom dashed container borders.
- `paddingX` and `paddingY`: optional axis-specific padding.
- `clipContent`: boolean; useful for Frames.
- `layout`: `free`, `grid`, `horizontal`, or `vertical`; used by Frames.

### Node kinds

- `rectangle`: standard rectangular component.
- `rounded`: component with rounded corners.
- `ellipse`: circular or oval component.
- `diamond`: decision or transformation component.
- `diamond` nodes must always be square: keep `style.width === style.height` and `data.width === data.height`. With the default four-point layout, `top`, `right`, `bottom`, and `left` are the four vertices; larger layouts add points at equal-perimeter intervals along the diamond edges. Do not attach a connector away from the generated perimeter points.
- `text`: standalone annotation. Use `fill: "transparent"`, `border: "transparent"`, and `borderWidth: 0`.
- `image`: image with optional text and configurable image placement.
- `container`: Frame or system boundary. Frames must be listed before their children.

### Configurable connection points

Non-line, non-text shapes support exactly `4`, `8`, `12`, or `16` connection points per shape. The default is `4`. This setting is stored as `data.connectionPoints` and applies to `rectangle`, `rounded`, `ellipse`, `diamond`, `image`, and `container`; `line` and `text` shapes do not expose connection points.

- Rectangle-like shapes (`rectangle`, `rounded`, `image`, and `container`) distribute points with equal spacing per side.
- Ellipses distribute points at equal-angle intervals around the perimeter.
- Diamonds distribute points at equal-perimeter intervals around the four edges. Keep diamonds square.
- Every point has both a source handle and a target handle. A source handle uses the point ID; its target counterpart uses the same ID with `-target` appended.
- The cardinal source IDs remain `top`, `right`, `bottom`, and `left`, with cardinal target IDs `top-target`, `right-target`, `bottom-target`, and `left-target`. Additional IDs are shape/count-dependent; examples include `top-0`, `top-1`, `e1`, and `d3`, with corresponding target IDs `top-0-target`, `top-1-target`, `e1-target`, and `d3-target`.
- Omitting `targetHandle` still selects the default top target. Use `top-target` when an explicit cardinal top target ID is needed.
- When the connection-point count changes, remap every attached source or target edge to the nearest point in the new layout. Do not leave an old point ID attached to the edge.

### Image node properties

Image nodes use the normal node schema plus these properties:

```json
{
  "kind": "image",
  "label": "Central Database",
  "imageUrl": "https://example.com/database.svg",
  "imagePosition": "left",
  "imageFit": "contain",
  "imageSize": 42,
  "imageOpacity": 100,
  "imageRadius": 4,
  "imageSource": "url",
  "imageAssetId": "database-logo",
  "imageAssetSource": "simple-icons",
  "imageAssetName": "Database"
}
```

- `imageUrl`: remote URL, data URL, or stored asset URL.
- `imagePosition`: `left`, `right`, `top`, `bottom`, or `center`.
- `imageFit`: `contain`, `cover`, or `fill`.
- `imageSize`: image allocation percentage, normally `15` to `75`.
- `imageOpacity`: `0` to `100`.
- `imageRadius`: image corner radius in pixels.
- `imageSource`: `url`, `upload`, or `store`.
- `imageAssetId`, `imageAssetSource`, and `imageAssetName`: optional stable metadata for stored assets.

When an image has no label, use `imagePosition: "center"` to center it in the node. For a logo with text beside it, use `left` or `right`. For a logo above or below text, use `top` or `bottom`.

### Image and icon policy

- Use distinct, relevant icons for recognizable products, platforms, databases, and services when a reliable image URL is available. These visuals help readers identify technologies at a glance.
- Agents may use a direct HTTPS URL to an SVG or PNG image, including a linked SVG icon. Put the direct image asset URL in `imageUrl`; use a known icon provider such as Simple Icons when it has the matching technology.
- Choose an icon that matches the component. Do not reuse one generic icon across unrelated components.
- Keep a clear text label on every image node so the diagram stays understandable if the image cannot load. Use a normal shape for concepts without a meaningful, reliable icon.
- Do not guess asset URLs. If the source or file URL is uncertain, use a labeled shape instead.
- Match image placement and size to the text. Use `left` or `right` for an icon beside a label, `top` or `bottom` for an icon above or below it, and `center` for a standalone image.

An **image annotation** is an image paired with text in one node. Archboard's image shape supports this directly: set `kind: "image"`, put the annotation in `label`, set `imageUrl` to the direct SVG or PNG URL, and choose `imagePosition` to place the image relative to the text. Keep the image modest in size so the text remains readable.

Example image annotation with an icon and label:

```json
{
  "kind": "image",
  "label": "React web client",
  "imageUrl": "https://cdn.simpleicons.org/react/61DAFB",
  "imagePosition": "left",
  "imageFit": "contain",
  "imageSize": 30,
  "imageOpacity": 100,
  "imageRadius": 4,
  "imageSource": "url",
  "imageAssetSource": "simple-icons",
  "imageAssetName": "React"
}
```

```json
{
  "kind": "image",
  "label": "PostgreSQL",
  "imageUrl": "https://cdn.simpleicons.org/postgresql/4169E1",
  "imagePosition": "center",
  "imageFit": "contain",
  "imageSize": 55,
  "imageOpacity": 100,
  "imageRadius": 4,
  "imageSource": "url",
  "imageAssetSource": "simple-icons",
  "imageAssetName": "PostgreSQL"
}
```

`imageUrl` can point directly to an SVG, PNG, or other browser-renderable image. Keep the text label present even when using `imagePosition: "center"`; image annotations should make a diagram easier to scan without hiding the component name.

## Frames and Hierarchy

Use `kind: "container"` for Frames and system boundaries.

```json
{
  "id": "application-frame",
  "type": "shape",
  "position": { "x": 320, "y": 80 },
  "style": { "width": 520, "height": 320 },
  "zIndex": 0,
  "data": {
    "kind": "container",
    "label": "Web Application",
    "html": false,
    "fill": "#F8FAFC",
    "border": "#597080",
    "textColor": "#173746",
    "borderWidth": 1,
    "borderStyle": "solid",
    "dashLength": 8,
    "dashGap": 5,
    "radius": 10,
    "fontFamily": "Arial",
    "fontSize": 14,
    "fontWeight": 600,
    "align": "left",
    "vertical": "top",
    "padding": 24,
    "width": 520,
    "height": 320,
    "layout": "free",
    "clipContent": false
  }
}
```

For a child inside a Frame:

- Put the Frame before the child in `nodes`.
- Set the child `parentId` to the Frame ID.
- Set the child `extent` to `parent`.
- Make the child `position` relative to the Frame, not the canvas.
- Use `zIndex: 0` for Frames and `zIndex: 2` for children.
- Leave at least `24px` horizontal padding and `48px` top space for a Frame title.
- Do not connect an edge to a nonexistent or renamed child ID.

## Edge Schema

Every connector should use this structure:

```json
{
  "id": "client-to-api",
  "source": "client",
  "target": "api-gateway",
  "type": "smart",
  "sourceHandle": "right",
  "targetHandle": "left-target",
  "data": {
    "route": "orthogonal",
    "arrow": "single",
    "stroke": "#27576B",
    "width": 1.5,
    "dashed": false,
    "dash": 6,
    "gap": 5,
    "label": "HTTPS",
    "labelDirection": "horizontal",
    "labelHtml": false
  }
}
```

### Edge fields

- `id`: unique stable string, normally `source-to-target`.
- `source`: ID of the node where the connection starts.
- `target`: ID of the node where the connection ends.
- `type`: always `smart`.
- `sourceHandle`: source-side handle ID.
- `targetHandle`: target-side handle ID.
- `data.route`: `straight`, `orthogonal`, or `free`.
- `data.arrow`: `none`, `single`, or `double`.
- `data.stroke`: hex stroke color.
- `data.width`: stroke width, normally `1` to `3`.
- `data.dashed`: boolean.
- `data.dash` and `data.gap`: dash and gap lengths when dashed.
- `data.label`: optional plain-text connector label. Use `\n` for multiline labels.
- `data.labelAt`: optional label position: `"source"`, `"mid"`, `"target"`, or a number from `0` to `1`.
- `data.labelDirection`: `horizontal`, `along`, or `vertical`.
- `data.labelHtml`: `false` unless safe formatting is intentionally required.

## Typography and Google Fonts

Archboard's typography picker includes the complete Google Fonts catalog plus built-in fonts. Agents may choose any Google Fonts family by its exact family name; do not restrict diagrams to the legacy built-in list.

- Use `data.fontFamily` for node, Frame, image, text, and line-node typography.
- Use `data.labelFontFamily` for connector-label typography.
- Use numeric `fontWeight` and `labelFontWeight` values that the chosen family supports, normally `400`, `500`, `600`, `700`, or `800`.
- Preserve the family name exactly as Google Fonts publishes it, including spaces and capitalization, for example `"Instrument Serif"`, `"Space Grotesk"`, `"IBM Plex Mono"`, or `"Noto Sans Display"`.
- Keep the serialized value as the family name only. Do not add a CSS fallback stack such as `", sans-serif"` to diagram JSON.
- The editor searches all Google Fonts locally after loading its catalog, previews families in the picker, and loads selected Google Fonts on demand. A diagram remains valid offline because the family name is preserved and the browser can use a fallback font until the web font is available.

Example typography:

```json
{
  "fontFamily": "Space Grotesk",
  "fontSize": 16,
  "fontWeight": 600
}
```

For connector labels, add the optional fields inside `data`:

```json
{
  "label": "HTTPS",
  "labelFontFamily": "IBM Plex Mono",
  "labelFontSize": 11,
  "labelFontWeight": 500
}
```

### React Flow marker properties

`markerEnd` and `markerStart` are optional serialized React Flow marker objects. Include them when you want the imported edge to carry explicit marker metadata in addition to `data.arrow`:

```json
{
  "markerEnd": { "type": "arrowclosed", "color": "#27576B" }
}
```

Use this mapping:

- `arrow: "none"`: omit both `markerStart` and `markerEnd`.
- `arrow: "single"`: omit `markerStart`; set `markerEnd` to a closed arrow marker.
- `arrow: "double"`: set both `markerStart` and `markerEnd` to closed arrow markers.

The application also renders arrow overlays from `data.arrow`, so `data.arrow` is authoritative. Keep marker metadata consistent with it. A target marker is always at the end of the semantic `source -> target` direction; it is not determined by whether the target is visually left, right, above, or below the source.

## Connector Handles and Arrow Direction

This section is mandatory. Arrow direction is determined by `source -> target`, not by the visual left/right position alone.

### Interactive editor handles

The interactive custom node exposes the generated connection points for the node's `data.connectionPoints` value:

| Cardinal point | Source handle ID | Target handle ID |
| --- | --- | --- |
| Top | `top` | `top-target` |
| Right | `right` | `right-target` |
| Bottom | `bottom` | `bottom-target` |
| Left | `left` | `left-target` |

Additional source IDs are generated by the shape geometry, such as `top-0`, `top-1`, `e1`, and `d3`; each has a target ID formed by appending `-target`. The top target handle also has the explicit ID `top-target`, but a missing `targetHandle` remains the default top target. Do not write `targetHandle: "top"`.

### MCP renderer contract

The MCP artifact renderer intentionally remains fixed to four-sided handles. It does not implement `data.connectionPoints` or extra point IDs. For MCP-rendered diagrams, use source handles `top`, `bottom`, `left`, and `right`; use explicit target handles `bottom-target`, `left-target`, and `right-target`; and omit `targetHandle` for the top target. Do not send `top-target` or generated extra IDs to the MCP renderer.

### Correct directional templates

Client on the left, API on the right. The arrow points into the API:

```json
{
  "id": "client-to-api",
  "source": "client",
  "target": "api",
  "type": "smart",
  "sourceHandle": "right",
  "targetHandle": "left-target",
  "data": { "route": "orthogonal", "arrow": "single", "stroke": "#27576B", "width": 1.5, "dashed": false, "dash": 6, "gap": 5, "label": "Request", "labelDirection": "horizontal", "labelHtml": false }
}
```

API on the right sends a response back to the client. Reverse both node direction and handles:

```json
{
  "id": "api-to-client",
  "source": "api",
  "target": "client",
  "type": "smart",
  "sourceHandle": "left",
  "targetHandle": "right-target",
  "data": { "route": "orthogonal", "arrow": "single", "stroke": "#597080", "width": 1.5, "dashed": true, "dash": 6, "gap": 5, "label": "Response", "labelDirection": "horizontal", "labelHtml": false }
}
```

Top node sends down to a database below. The target is the database's top side, so omit `targetHandle`:

```json
{
  "id": "service-to-db",
  "source": "service",
  "target": "database",
  "type": "smart",
  "sourceHandle": "bottom",
  "data": { "route": "orthogonal", "arrow": "single", "stroke": "#27576B", "width": 1.5, "dashed": false, "dash": 6, "gap": 5, "label": "SQL", "labelDirection": "horizontal", "labelHtml": false }
}
```

Database below sends up to the service above:

```json
{
  "id": "db-to-service",
  "source": "database",
  "target": "service",
  "type": "smart",
  "sourceHandle": "top",
  "targetHandle": "bottom-target",
  "data": { "route": "straight", "arrow": "single", "stroke": "#27576B", "width": 1.5, "dashed": false, "dash": 6, "gap": 5, "label": "Results", "labelDirection": "horizontal", "labelHtml": false }
}
```

### Arrow modes

- `none`: no arrowhead.
- `single`: arrowhead at the target end only. Use this for normal flow.
- `double`: arrowheads at both source and target ends. Use this for bidirectional exchange, or use two separate edges when the two directions need different labels.

Never use `arrow: "single"` with reversed `source` and `target` just to make a visual arrow point a certain way. Make the semantic flow correct first, then choose handles from the physical geometry.

### Route modes

- `straight`: the default for a short, direct relationship between two nearby nodes. Use it when the line does not pass through another node or label. It is the least cluttered route and should be preferred whenever it is clear.
- `orthogonal`: a horizontal/vertical routed line with elbows. Use it only when a direct line would cross a node, when the diagram has a clear grid, or when a long process flow needs to stay aligned to rows and columns. Do not use it automatically for every edge. Too many orthogonal edges create parallel elbows and visual clutter.
- `free`: a curved Bezier relationship. Use it for feedback loops, return paths, exceptional paths, or relationships that must arc around the primary flow. Use it instead of adding several orthogonal bends around a dense cluster.

### Arrow route selection and anti-clutter rules

Choose the route after placing the nodes, not before. The physical route must support the semantic relationship and must not be used to compensate for poor node placement.

1. Place the primary flow in one direction, normally left-to-right for request flows or top-to-bottom for pipelines.
2. Use `straight` for a one-to-one connection when the open corridor between the nodes is clear.
3. Use `orthogonal` only for a connection that needs to leave one side and approach another side while avoiding a shape. Reserve it for the main lanes of a grid.
4. Use `free` for feedback, retry, error, response, or cross-cutting paths that would otherwise cross the primary lanes.
5. Do not create an orthogonal edge solely because it looks more architectural. Each elbow consumes space and creates another opportunity to cross a label or shape.
6. Do not route several unrelated edges through the same tiny corridor. Move nodes apart and give each lane room.
7. Keep parallel flows in separate horizontal or vertical lanes. Align their source and target handles consistently.
8. Keep a minimum visual clearance of `24px` between an edge route and any unrelated node. Use more space for a label or a dashed feedback route.
9. Prefer one edge for one semantic relationship. Do not split one relationship into multiple decorative segments.
10. Do not add duplicate edges in opposite directions unless the system genuinely has two independently meaningful flows.
11. If two nodes have a bidirectional relationship, use `double` only when both directions share the same meaning. Use two labeled single edges when request and response need separate labels or routes.
12. If a route would cross a node, first try moving the node or changing the source/target side. Only then change from `straight` to `orthogonal` or `free`.

Use these layout patterns:

- Linear pipeline: stack nodes vertically or arrange them horizontally; use `straight` or simple `orthogonal` edges in the same lane.
- Hub and spokes: place the hub centrally, give each spoke its own side or lane, and use `straight` edges where possible. Do not send all spokes through one elbow.
- Feedback loop: use one `free` edge around the outside of the flow, with a short label placed in the open outer area.
- External dependency: place the external system in a separate column and use one horizontal `straight` or `orthogonal` lane per dependency.
- Dense service graph: split the graph into Frames or subdiagrams instead of drawing every low-level relationship on one canvas.

The following is intentionally discouraged because it creates clutter:

```json
{
  "data": { "route": "orthogonal", "arrow": "single", "label": "Every tiny internal step" }
}
```

Do not label every edge by default. Label only a protocol, data type, important state transition, or user-visible meaning. An unlabeled edge is better than a label that makes the graph unreadable.

## Label Sizing and Collision Avoidance

Every connector label is a physical object with width and height. Treat it as a rectangle that must fit in the open space around its edge. Never place a label by semantic midpoint alone without checking the surrounding nodes.

Archboard renders edge labels with a compact monospace style, `3px` vertical padding, `6px` horizontal padding, a border, and a maximum width of approximately `220px`. Estimate label width before placing it:

- One short line of 10 to 24 characters usually needs about `90px` to `160px`.
- A line near the `220px` limit must be split with `\n` or shortened.
- Each additional line increases label height by roughly one text line plus vertical padding.
- `labelDirection: "horizontal"` is safest for short labels.
- Use `labelDirection: "along"` only when the edge has enough length and the rotated text will not collide with a node.
- Use `labelDirection: "vertical"` only for a deliberately vertical lane with generous clearance.

Before finalizing each labeled edge:

1. Estimate the label rectangle from its character count and line count.
2. Find the edge's label position: midpoint for `straight`, central lane for `orthogonal`, or the open middle of the curve for `free`.
3. Check that the label rectangle does not intersect the source node, target node, any unrelated node, a Frame title, another label, or another edge's arrowhead.
4. Keep at least `12px` between a label rectangle and a node border. Use `24px` when the edge is diagonal, dashed, or part of a dense cluster.
5. If the label collides, shorten it, split it with `\n`, move the nodes, change the edge side, or choose another route. Never leave it overlapping a shape.
6. If there is no safe label position, remove the label or convert the explanation into a separate `text` node placed in open space.

Good labels are short and specific:

```json
{
  "data": {
    "route": "straight",
    "arrow": "single",
    "label": "HTTPS\nJSON",
    "labelDirection": "horizontal",
    "labelHtml": false
  }
}
```

Bad labels are long sentences that force a wide box over nearby nodes:

```json
{
  "data": {
    "route": "orthogonal",
    "arrow": "single",
    "label": "This service sends the complete request payload to the gateway and waits for the response before continuing",
    "labelDirection": "horizontal",
    "labelHtml": false
  }
}
```

Use node dimensions that match the text. For ordinary components, start around `170px` to `220px` wide and `76px` to `110px` high. Increase dimensions for multiline labels rather than allowing text to touch borders. Keep at least `32px` between neighboring node rectangles before adding an edge label. For a label between two nodes, reserve the label width plus `24px` clearance as empty corridor space.

## Diagram Construction Rules

1. Identify users, clients, entry points, UI, APIs, workers, queues, databases, external services, and deployment boundaries.
2. Create Frames for major boundaries such as Browser, Web Application, Services, Data, External Systems, and Infrastructure.
3. Place the highest-level flow left-to-right or top-to-bottom.
4. Choose source and target from semantic direction, then choose handles from physical node placement.
5. Use `orthogonal` routes for primary flows and keep them from crossing labels or Frame titles.
6. Use stable deterministic IDs and never duplicate an ID.
7. Keep every edge source and target in the node ID set.
8. Keep nodes inside Frame bounds and use relative child positions.
9. Use short technical labels. Put explanations in connector labels or text nodes.
10. Use `transparent` fill and `borderWidth: 0` for annotation text.
11. Use `html: true` only for safe formatting. Archboard sanitizes displayed HTML, but generators should still avoid scripts, event handlers, and unsafe URLs.
12. Use the pastel palette for ordinary components and darker colors for gateways, infrastructure, or critical services.

## Project-to-Diagram Workflow

1. Extract the system actors and runtime components from the project description.
2. Group components into Frames and decide each Frame's dimensions before placing children.
3. Assign deterministic IDs to every node.
4. Place nodes with enough whitespace for labels and connectors.
5. Add edges only after all node IDs and positions are known.
6. For each edge, write down the semantic direction in plain language, for example `browser -> api`.
7. Select the source side and target side independently using the handle table above.
8. Select `straight`, `orthogonal`, or `free` only after checking the open corridor and possible collisions.
9. Select `single`, `double`, or `none` based on the meaning of the relationship.
10. Add labels only for information that improves comprehension; estimate each label's rectangle and check collisions.
11. Add distinct, relevant icons for recognizable technologies when reliable public SVG or PNG URLs are available; use image annotations with readable labels. Use normal shapes when no suitable asset exists.
12. Validate JSON syntax, IDs, parent relationships, handles, route choice, label clearance, and arrow direction.
13. Return only the final `{ "nodes": [], "edges": [] }` JSON object.

## Final Arrow Audit

Before returning JSON, inspect every edge individually. Write the semantic sentence first, for example `intellectual-property -> commercialization`. Then verify:

1. `source` is the node where the flow starts and `target` is the node where the arrowhead ends.
2. If the source is above the target, use `sourceHandle: "bottom"` and omit `targetHandle`.
3. If the source is left of the target, use `sourceHandle: "right"` and `targetHandle: "left-target"`.
4. If the source is right of the target, use `sourceHandle: "left"` and `targetHandle: "right-target"`.
5. If the source is below the target, use `sourceHandle: "top"` and `targetHandle: "bottom-target"`.
6. A normal hierarchy edge uses `route: "orthogonal"`, never `route: "free"`.
7. A normal flow edge uses `arrow: "single"`; never reverse the edge to change the visual direction.
8. `markerEnd` is optional metadata, but if present it must agree with `data.arrow`.

Reject and repair the JSON if any ordinary parent-to-child edge is curved, uses a side handle despite a vertical relationship, has reversed `source` and `target`, or has an arrowhead at the wrong endpoint.

## Preflight Checklist

- Top-level object contains only `nodes` and `edges`.
- Every node has a unique `id`, `type: "shape"`, `position`, `style`, and complete `data`.
- Every `data.kind` is allowed.
- Every `parentId` points to a `container` node.
- Every child has `extent: "parent"` and a Frame-relative position.
- Every edge has `id`, `source`, `target`, `type: "smart"`, and valid `data`.
- Every `source` and `target` exists in `nodes`.
- Every applicable node has `data.connectionPoints` set to exactly `4`, `8`, `12`, or `16`; if omitted, it means `4`. Line and text nodes do not use this setting.
- In the interactive editor, every `sourceHandle` is a point ID generated for the source node's kind and count: a cardinal ID (`top`, `right`, `bottom`, or `left`) or an extra ID such as `top-0`, `e1`, or `d3`.
- In the interactive editor, every explicit `targetHandle` is the corresponding generated point ID with `-target` appended, including `top-target`, `right-target`, `bottom-target`, `left-target`, and extra IDs such as `e1-target` or `d3-target`.
- A missing `targetHandle` selects the default top target; do not write `targetHandle: "top"`.
- For the MCP renderer only, use its fixed source IDs `top`, `bottom`, `left`, and `right`, its explicit target IDs `bottom-target`, `left-target`, and `right-target`, and omit the top `targetHandle`.
- `arrow: "single"` points from source to target; `arrow: "double"` is reserved for bidirectional exchange.
- Marker metadata agrees with `data.arrow`: single has only `markerEnd`, double has both markers, and none has neither.
- Routes and labels match the intended diagram flow.
- Straight edges are used when the corridor is clear; orthogonal elbows are not used by default.
- Every orthogonal edge has a reason: avoiding a shape, following a deliberate grid lane, or preserving a clear flow.
- Every labeled edge has enough empty space for the estimated label rectangle.
- No label overlaps a node, Frame title, other label, or arrowhead.
- Long labels are shortened or split with `\n`; explanatory prose is moved to a text node.
- Image nodes use a relevant direct asset URL where available and retain readable text labels as image annotations.
- JSON has no comments, trailing commas, undefined values, or duplicate IDs.
