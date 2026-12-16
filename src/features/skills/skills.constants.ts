export const SKILL_DOWNLOADS = [
  {
    version: "0.0.2v",
    status: "Latest",
    description: "Current diagram guidance with service icons, direct image URLs, and image annotations.",
    href: "/skills/archboard-diagram-0.0.2v.md",
    filename: "archboard-diagram-0.0.2v.md",
  },
  {
    version: "0.0.1v",
    status: "Stable",
    description: "The original Archboard diagram JSON contract and generation guidance.",
    href: "/skills/archboard-diagram-0.0.1v.md",
    filename: "archboard-diagram-0.0.1v.md",
  },
] as const;

export type SkillDownload = (typeof SKILL_DOWNLOADS)[number];
