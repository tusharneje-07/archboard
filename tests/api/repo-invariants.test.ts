import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { ARCHBOARD_VERSION } from "../../src/version";

const root = resolve(import.meta.dirname, "../..");

describe("repository invariants", () => {
  it("keeps ARCHBOARD_VERSION in beta_YYYY.MM.DD.vNN format", () => {
    expect(ARCHBOARD_VERSION).toMatch(/^beta_\d{4}\.\d{2}\.\d{2}\.v\d{2}$/);
  });

  it("keeps src/vite-env.d.ts free of import/export statements", () => {
    const content = readFileSync(resolve(root, "src/vite-env.d.ts"), "utf8");
    expect(content).not.toMatch(/^\s*(import|export)\b/m);
  });

  it("keeps public/SKILL.md in sync with SKILL.md", () => {
    const rootSkill = readFileSync(resolve(root, "SKILL.md"), "utf8").replace(/^---\n[\s\S]*?\n---\n+/, "");
    const publicSkill = readFileSync(resolve(root, "public/SKILL.md"), "utf8");
    expect(publicSkill).toBe(rootSkill);
  });
});
