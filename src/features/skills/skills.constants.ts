export const SKILL_DOWNLOADS = [
  {
    version: "0.1v",
    status: "Stable",
    description: "Stable Archboard diagram generation skill.",
    href: "/skills/archboard-diagram-0.1v.md",
    filename: "archboard-diagram-0.1v.md",
  },
  {
    version: "0.2v",
    status: "Latest",
    description: "Latest Archboard diagram generation skill.",
    href: "/skills/archboard-diagram-0.2v.md",
    filename: "archboard-diagram-0.2v.md",
  },
] as const;

export type SkillDownload = (typeof SKILL_DOWNLOADS)[number];
