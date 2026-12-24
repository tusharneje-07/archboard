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
