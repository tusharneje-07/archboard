---
name: archboard-use-case-diagram
description: Create UML use case diagrams as valid Archboard JSON, with correct actor goals, system boundaries, relationships, layout, and renderer fields.
---

# Archboard Use Case Diagram Skill

**Version:** 0.0.1v

Use this skill when the requested result is a UML use case diagram in Archboard's import JSON format. This skill combines use case modeling rules with the Archboard JSON contract. Do not assume another skill is loaded.

## Output contract

When asked for an import file, return exactly one JSON object with exactly two top-level properties: `nodes` and `edges`. Return JSON only: no Markdown fence, comments, prose, trailing commas, or JavaScript. Every edge endpoint must reference an existing node ID.

```json
{"nodes": [], "edges": []}
```

First model the use case semantics, then map them to Archboard shapes and edges. **Never use emoji or decorative Unicode pictograms anywhere in the diagram.** This prohibition applies to actor icons, node labels, edge labels, notes, and any other visible text or image. Do not use emoji as a substitute for any UML symbol or role icon. Every actor must use the supplied `/skills/actor.svg` image. Before returning JSON, scan every visible string and every image node to confirm this rule. UML syntax such as `«include»` and `«extend»` is allowed; decorative emoji are not. The diagram is a behavioral overview: it communicates subject scope, external roles, goals, and relationships. It does not communicate execution order, UI steps, internal algorithms, or data structures. Put detailed flows in use case descriptions, not the picture.

## UML-to-Archboard mapping

| UML concept | Archboard representation | Required meaning |
| --- | --- | --- |
| Subject / system boundary | `container` node | Named system or subsystem boundary; contains use cases; actors remain outside |
| Actor | `image` node outside the boundary using `/skills/actor.svg` | External role, named as a singular noun; put the role name in the image node label so it remains readable |
| Use case | `ellipse` node inside the boundary | Complete actor or stakeholder goal named with a verb phrase |
| Actor association | `smart` edge, `arrow: "none"` | Solid, normally unlabeled participation connection; actor and use case only |
| `«include»` | `smart` edge, `arrow: "single"`, `dashed: true`, label `«include»` | Base use case is source; included use case is target; always-inserted behavior |
| `«extend»` | `smart` edge, `arrow: "single"`, `dashed: true`, label `«extend»` | Extension use case is source; base use case is target; add condition and extension point as concise separate text nodes if needed |
| Generalization | `smart` edge, `arrow: "single"`, `dashed: false` | Specialized child is source; general parent is target; label may be omitted; use a hollow triangle marker only if renderer marker options support it |
| Constraint / note | `text` node, optionally linked by a dashed `arrow: "none"` edge | Condition, extension point, or short clarification; do not use note text as a substitute for relationship direction |

Do not use a `diamond` for include/extend conditions. Do not use a directed arrow for actor associations. Do not connect actors to each other or use cases with ordinary associations. A use case can have no direct actor association when it is included or extending behavior.

### Relationship semantics

- **Association:** solid undirected participation link between an actor and a use case. The arrow setting is `none`.
- **Include:** base → included. The included behavior always occurs at a point in the base. Use it for required shared behavior, not to break a flow into steps. Include cycles are invalid.
- **Extend:** extension → base. The base must be meaningful without the extension. Identify the base's extension point and any condition. If there is no condition, the extension applies when its point is reached.
- **Generalization:** child → parent. Use only for a genuine “is a kind of” relationship. Actor children inherit parent associations.

## Model the diagram

1. State the exact subject scope and choose its name. Whether something is an actor depends on the chosen boundary.
2. Find external human, organizational, software, hardware, and time-trigger roles. Name roles, not people or machine instances.
3. For each actor, identify complete goals that produce observable value. Name each use case with a concise verb phrase (`Borrow Book`, `Check Balance`). Avoid UI actions (`Click Submit`), tiny steps (`Enter PIN`), and vague buckets (`Manage Everything`).
4. Place the named boundary first, use cases inside, and actors outside. Put primary actors to the left and supporting actors to the right when that reduces crossings; placement is a layout convention, not UML semantics.
5. Connect actors to participating goals with undirected associations. Add include, extend, and generalization only when their definitions apply. Verify every direction against the mapping table.
6. Show an extend condition and extension point with short text nodes near the edge/base. Keep prose brief and readable.
7. Add descriptions outside the diagram when a use case needs trigger, preconditions, main success path, alternatives, failure guarantees, or postconditions.

## Archboard JSON node contract

Every node must include `id`, `type: "shape"`, `position`, `style`, and `data`. IDs are unique stable strings. Positions are numeric canvas coordinates. `style.width` and `style.height` are positive pixel dimensions and must match `data.width` and `data.height`.

```json
{
  "id": "borrow-book",
  "type": "shape",
  "position": {"x": 320, "y": 180},
  "style": {"width": 180, "height": 76},
  "zIndex": 2,
  "data": {
    "kind": "ellipse",
    "label": "Borrow Book",
    "html": false,
    "fill": "#FFFFFF",
    "border": "#27576B",
    "textColor": "#173746",
    "borderWidth": 1.5,
    "borderStyle": "solid",
    "radius": 10,
    "fontFamily": "Arial",
    "fontSize": 14,
    "fontWeight": 500,
    "align": "center",
    "vertical": "center",
    "padding": 10,
    "width": 180,
    "height": 76
  }
}
```

Allowed node kinds: `rectangle`, `rounded`, `ellipse`, `diamond`, `text`, `image`, `container`. Use `container` for the system boundary, `ellipse` for use cases, `rounded` for actors, and `text` for compact notes. `text` nodes use `fill: "transparent"`, `border: "transparent"`, and `borderWidth: 0`. The boundary should use `layout: "free"` and `clipContent: false`.

Common `data` fields: `kind`, `label`, `html`, `fill`, `border`, `textColor`, `borderWidth`, `borderStyle`, `dashLength`, `dashGap`, `fillOpacity`, `borderOpacity`, `textOpacity`, `radius`, `fontFamily`, `fontSize`, `fontWeight`, `align`, `vertical`, `padding`, `paddingX`, `paddingY`, `width`, `height`, `layout`, `clipContent`, and `connectionPoints`. Use `html: false` unless safe formatting is required. Use `connectionPoints` only as `4`, `8`, `12`, or `16`; omit it for the default four.

For a child within a boundary Frame, list the Frame before its children, set each child's `parentId` to the Frame ID and `extent` to `"parent"`, and make child positions relative to the Frame. Use `zIndex: 0` for the Frame and `zIndex: 2` for children. Leave at least 24px left/right padding and 48px top space for its title. Keep actors outside and unparented.

## Archboard JSON edge contract

Every edge includes `id`, `source`, `target`, `type: "smart"`, and `data`. Source and target are node IDs. Optional `sourceHandle` and `targetHandle` must be valid generated IDs.

```json
{
  "id": "borrow-includes-authenticate",
  "source": "borrow-book",
  "target": "authenticate-member",
  "type": "smart",
  "sourceHandle": "right",
  "targetHandle": "left-target",
  "data": {
    "route": "straight",
    "arrow": "single",
    "stroke": "#27576B",
    "width": 1.5,
    "dashed": true,
    "dash": 6,
    "gap": 5,
    "label": "«include»",
    "labelDirection": "horizontal",
    "labelHtml": false
  },
  "markerEnd": {"type": "arrowclosed", "color": "#27576B"}
}
```

Allowed route values: `straight`, `orthogonal`, `free`. Allowed arrow values: `none`, `single`, `double`. Use `single` for include, extend, and generalization because each has a directed UML relationship; use `none` for actor associations and note connectors. Use `dashed: true` for include and extend, `false` for associations and generalization. Keep association lines solid. Edge labels should be only `«include»` and `«extend»` where applicable; no label is needed for associations. Conditions belong in nearby text, not in a long edge label.

`markerEnd` and `markerStart` are optional React Flow marker metadata. If used, keep them consistent with `data.arrow`: single has only `markerEnd`, double has both, none has neither. `data.arrow` is authoritative. Generalization needs a hollow triangle notation, which the standard single closed arrow marker may not render; represent generalization with a clearly labeled `«generalization»` line only if the hollow triangle cannot be drawn accurately. Never imply a UML hollow triangle using a filled arrowhead without clarification.

## Handles and routing

Interactive editor source IDs are `top`, `right`, `bottom`, `left` plus generated extras; target IDs append `-target`. The default target is the top point when `targetHandle` is omitted. Never write `targetHandle: "top"`. The MCP renderer supports only source IDs `top`, `right`, `bottom`, `left` and explicit target IDs `bottom-target`, `left-target`, `right-target`; omit `targetHandle` for top.

Choose handles from physical node placement only after semantic source and target are fixed:

- Source left of target: source `right`, target `left-target`.
- Source right of target: source `left`, target `right-target`.
- Source above target: source `bottom`, omit target handle.
- Source below target: source `top`, target `bottom-target`.

Use `straight` by default when the corridor is clear. Use `orthogonal` to avoid crossings or maintain a deliberate lane. Use `free` only for a real exceptional or feedback path; use case relationships are not flows, so do not use curved arrows for decoration. Keep at least 24px between unrelated shapes and connectors. Route association lines so they do not cross use case ellipses or labels. Place include/extend relations near the relevant use cases and do not route every edge through one shared corridor.

## Layout and visual rules

Use a wide system boundary with use cases arranged in a readable grid. Place primary actors in a left column, supporting actors in a right column. Put shared included use cases near the base use cases that reference them. Keep extending use cases near their base and put condition/extension point text alongside the extend relation. Place generalized child and parent elements close together, with child below or beside parent. Avoid using vertical order to suggest workflow sequence.

Use consistent visual treatment: boundary as a light container, use cases as white or lightly tinted ellipses, actors as the supplied stick-person SVG image with the actor role as a readable label, and notes as transparent text. Color may distinguish element types, but never make color the only indication of meaning. Labels should be short; size each shape so its text has room. Keep at least 32px between neighboring shapes and reserve open space for edge labels. Use the supplied actor SVG for every actor. Do not substitute emoji, Unicode person symbols, generic avatar icons, or product/technology icons; actors represent external roles. Never use emoji or decorative glyphs in any node or edge label, even if the user asks for a friendly or playful style. Keep labels plain text, using only standard words, numbers, and required UML notation.

## Worked mapping example

For `Library System`, with actor `Member`, use cases `Borrow Book`, `Authenticate Member`, `Return Book`, and `Pay Fine`:

- Create one `container` node `library-system`.
- Create `ellipse` nodes for all four use cases inside the boundary using Frame-relative coordinates.
- Create an `image` node `member` outside the boundary with `imageUrl: "/skills/actor.svg"`, `imageSource: "url"`, `imagePosition: "top"`, `imageFit: "contain"`, `imageSize: 55`, and `label: "Member"`.
- Add solid undirected association edges (`arrow: "none"`) from `member` to `borrow-book` and `return-book`.
- Add a dashed directed `«include»` edge with source `borrow-book` and target `authenticate-member`.
- Add a dashed directed `«extend»` edge with source `pay-fine` and target `return-book`; add nearby text `Condition: book is overdue` and `Extension point: assess overdue`.

Do not add a `Click Borrow` use case or imply that `Authenticate Member` happens before another use case by its position.

## Construction and validation workflow

1. Extract the subject, actor roles, goals, and valid UML relationships from the request. State assumptions internally and keep the diagram scope precise.
2. Create the boundary node, then actor, use case, and note nodes with deterministic unique IDs.
3. Set Frame parentage and relative positions; check that actors remain outside.
4. Add edges only after all node IDs and positions exist. For each edge, write its UML semantic direction first, then choose handles from geometry.
5. Check all include/extend/generalization directions and dashed/solid line semantics.
6. Validate the JSON syntax and contract: only `nodes` and `edges`; node kind allowed; required fields present; dimensions agree; IDs unique; Frame references valid; all edge endpoints resolve; handles supported; arrows and markers agree.
7. Check the diagram visually in the JSON layout: no actor/use case confusion, no crossing labels, enough boundary padding, and no implied sequence.
8. Audit every `data.label` and edge label: remove all emoji and decorative Unicode pictograms; verify every actor is an `image` node using `/skills/actor.svg` with its role name as the label. Reject and repair the JSON if this audit fails.
9. Return only the final JSON object when an import file was requested. If the user requested an explanation or a written model, provide that separately and do not wrap it into the import JSON.
