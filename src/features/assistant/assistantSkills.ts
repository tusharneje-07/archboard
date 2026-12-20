import { z } from "zod";

import { generatedDiagramSkill } from "../../lib/diagramContract";
import { SKILL_DOWNLOADS } from "../skills/skills.constants";

const selectionSchema = z.object({
  id: z.string(),
  name: z.string(),
  source: z.enum(["system", "mine"]),
  content: z.string().optional(),
});
export type ActiveAssistantSkill = z.infer<typeof selectionSchema>;

export const systemAssistantSkill = {
  id: `system:${SKILL_DOWNLOADS[0].version}`,
  name: "Diagram generation (Latest)",
  source: "system" as const,
  content: generatedDiagramSkill(),
};

export function resolveAssistantSkill(value: unknown) {
  const parsed = selectionSchema.safeParse(value);
  if (!parsed.success || parsed.data.source === "system" || !parsed.data.content?.trim()) {
    return systemAssistantSkill;
  }
  return parsed.data;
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
  return skill.source === "mine"
    ? `\n\nAdditional user-selected guidance (${skill.name}):\n${skill.content ?? ""}`
    : "";
}
