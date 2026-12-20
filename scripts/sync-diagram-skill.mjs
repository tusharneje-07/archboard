import { copyFile, mkdir } from "node:fs/promises";

await mkdir("public/skills", { recursive: true });
await Promise.all([
  copyFile("SKILL.md", "public/SKILL.md"),
  copyFile("SKILL.md", "public/skills/archboard-diagram-0.0.2v.md"),
]);
