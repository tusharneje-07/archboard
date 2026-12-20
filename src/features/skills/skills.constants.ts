export const SKILL_DOWNLOADS = [
  {
    version: "0.0.2v",
    status: "Latest",
    description: "Current diagram guidance with service icons, direct image URLs, and image annotations.",
    href: "/skills/archboard-diagram-0.0.2v.md",
    filename: "archboard-diagram-0.0.2v.md",
  },
] as const;

export type SkillDownload = (typeof SKILL_DOWNLOADS)[number];
