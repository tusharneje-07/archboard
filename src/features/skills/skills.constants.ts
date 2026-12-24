export const SKILL_DOWNLOADS = [
  {
    version: "0.1v",
    status: "Stable",
    description: "Stable Archboard diagram generation skill.",
    href: "/skills/archboard-diagram-0.1v.md",
    filename: "archboard-diagram-0.1v.md",
    section: "core",
  },
  {
    version: "0.2v",
    status: "Latest",
    description: "Latest Archboard diagram generation skill.",
    href: "/skills/archboard-diagram-0.2v.md",
    filename: "archboard-diagram-0.2v.md",
    section: "core",
  },
  {
    version: "0.0.1v",
    status: "Specialized",
    description: "Guidance for modeling actor goals, subject boundaries, UML relationships, and use case descriptions.",
    href: "/skills/use-case-diagram-0.0.1v.md",
    filename: "use-case-diagram-0.0.1v.md",
    section: "specialized",
  },
] as const;

export type SkillDownload = (typeof SKILL_DOWNLOADS)[number];
