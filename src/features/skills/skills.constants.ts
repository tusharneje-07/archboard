export const SKILL_DOWNLOADS = [
  {
    version: "0.0.2v",
    status: "Latest",
    description: "Diagram JSON Schema generated from the renderer contract.",
    href: "/skills/archboard-diagram-0.0.2v.md",
    filename: "archboard-diagram-0.0.2v.md",
  },
] as const;

export type SkillDownload = (typeof SKILL_DOWNLOADS)[number];
