import { Schema, Option } from "effect";

import { SKILL_DOWNLOADS } from "../skills/skills.constants";

const selectionSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  source: Schema.Literals(["system", "mine"]),
  content: Schema.optional(Schema.String),
});
export type ActiveAssistantSkill = typeof selectionSchema.Type;

export const systemAssistantSkill = {
  id: `system:${SKILL_DOWNLOADS[1].version}`,
  name:
    SKILL_DOWNLOADS[1].section === "specialized" ? "Use case diagrams (Specialized)" : "Diagram generation (Latest)",
  source: "system" as const,
  content: "",
};

export function systemSkillForVersion(version: string) {
  const download = SKILL_DOWNLOADS.find((skill) => skill.version === version) ?? SKILL_DOWNLOADS[1];
  return {
    id: `system:${download.version}`,
    name:
      download.section === "specialized"
        ? "Use case diagrams (Specialized)"
        : `Diagram generation (${download.status})`,
    source: "system" as const,
    href: download.href,
  };
}

export function resolveAssistantSkill(value: unknown) {
  const parsed = Schema.decodeUnknownOption(selectionSchema)(value);
  if (Option.isNone(parsed)) {
    return systemAssistantSkill;
  }
  if (parsed.value.source === "system") {
    return { ...systemSkillForVersion(parsed.value.id.split(":")[1] ?? ""), content: parsed.value.content ?? "" };
  }
  if (!parsed.value.content?.trim()) {
    return systemAssistantSkill;
  }
  return parsed.value;
}

export function readActiveSkill(projectId: string) {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(`archboard-assistant-skill:${projectId}`) ?? "null");
    return resolveAssistantSkill(value);
  } catch {
    return systemAssistantSkill;
  }
}

export function customSkillContext(skill: ActiveAssistantSkill) {
  const content = skill.content?.trim();
  return content ? `\n\nInstructions from the selected skill (${skill.name}):\n${content}` : "";
}
