import { mkdir, writeFile } from "node:fs/promises";

import { generatedDiagramSkill } from "../src/lib/diagramContract.ts";

await mkdir("public/skills", { recursive: true });
const content = generatedDiagramSkill();
await Promise.all([
  writeFile("public/SKILL.md", content),
  writeFile("public/skills/archboard-diagram-0.0.2v.md", content),
]);
