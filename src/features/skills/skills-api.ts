import { z } from "zod";

import { authenticatedProjectRequest } from "../projects/project-api";
import { skillVersionSchema } from "./skills.model";
import type { SkillDraft, SkillVersion } from "./skills.model";

export type GetSkillAccessToken = (options?: { forceRefresh?: boolean }) => Promise<string | null>;

const skillsResponseSchema = z.object({ ok: z.literal(true), skills: z.array(skillVersionSchema) });
const savedSkillResponseSchema = z.object({
  ok: z.literal(true),
  skill: skillVersionSchema,
  count: z.number(),
});
const mutationResponseSchema = z.object({ ok: z.literal(true) });
const PUBLIC_SKILLS_API_URL =
  import.meta.env.ENVIRONMENT === "dev" ? "https://archboard-iota.vercel.app/api/skills" : "/api/skills";

export async function getPublishedSkills(): Promise<Array<SkillVersion>> {
  const response = await fetch(PUBLIC_SKILLS_API_URL, { headers: { Accept: "application/json" } });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error("Published skills are temporarily unavailable.");
  }
  return skillsResponseSchema.parse(payload).skills;
}

export function getSavedSkills(getAccessToken: GetSkillAccessToken): Promise<Array<SkillVersion>> {
  return authenticatedProjectRequest(skillsResponseSchema, getAccessToken, "/api/skills?mine=true").then(
    (result) => result.skills,
  );
}

export function saveRemoteSkill(
  getAccessToken: GetSkillAccessToken,
  draft: SkillDraft,
): Promise<{ skill: SkillVersion; count: number }> {
  return authenticatedProjectRequest(savedSkillResponseSchema, getAccessToken, "/api/skills", {
    method: "POST",
    body: JSON.stringify({ action: "save", ...draft }),
  }).then(({ skill, count }) => ({ skill, count }));
}

export function updateRemotePublication(
  getAccessToken: GetSkillAccessToken,
  input: { skillId: string; version: string; action: "publish" | "unpublish" },
) {
  return authenticatedProjectRequest(mutationResponseSchema, getAccessToken, "/api/skills", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function deleteRemoteSkill(getAccessToken: GetSkillAccessToken, skillId: string, version: string) {
  const query = new URLSearchParams({ skillId, version });
  return authenticatedProjectRequest(mutationResponseSchema, getAccessToken, `/api/skills?${query.toString()}`, {
    method: "DELETE",
  });
}
