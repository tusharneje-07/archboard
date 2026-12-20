import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import {
  customSkillContext,
  readActiveSkill,
  resolveAssistantSkill,
  systemAssistantSkill,
} from "../../../../src/features/assistant/assistantSkills";

const custom = {
  id: "mine:billing:1",
  name: "Billing",
  source: "mine" as const,
  content: "Keep payment boundaries explicit.",
};

afterEach(() => vi.unstubAllGlobals());

describe("project assistant skills", () => {
  it("migrates old built-in selections to the current generated contract without fetching the removed file", () => {
    const migrated = resolveAssistantSkill({
      id: "system:0.0.1v",
      name: "Stable",
      source: "system",
      href: "/skills/archboard-diagram-0.0.1v.md",
    });
    expect(migrated).toBe(systemAssistantSkill);
    expect(migrated.content).toContain('"$schema"');
    expect(migrated.id).toBe("system:0.0.2v");
    expect(customSkillContext(migrated)).toBe("");
  });

  it("keeps custom guidance separate from the built-in schema and preserves custom selections", () => {
    const selection = resolveAssistantSkill(custom);
    expect(selection).toEqual(custom);
    expect(customSkillContext(selection)).toContain(custom.content);
    expect(customSkillContext(selection)).not.toContain('"$schema"');
    expect(customSkillContext(systemAssistantSkill)).toBe("");
  });

  it.each([null, {}, { ...custom, content: 42 }, { ...custom, content: "" }])(
    "falls back safely for invalid stored data %j",
    (value) => {
      expect(resolveAssistantSkill(value)).toBe(systemAssistantSkill);
    },
  );

  it("reads the selection for each project independently and tolerates blocked or corrupt storage", () => {
    const storage = new Map([["archboard-assistant-skill:billing", JSON.stringify(custom)]]);
    vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null });
    expect(readActiveSkill("billing")).toEqual(custom);
    expect(readActiveSkill("other")).toBe(systemAssistantSkill);
    storage.set("archboard-assistant-skill:billing", "broken json");
    expect(readActiveSkill("billing")).toBe(systemAssistantSkill);
    vi.stubGlobal("localStorage", {
      getItem() {
        throw new Error("blocked");
      },
    });
    expect(readActiveSkill("billing")).toBe(systemAssistantSkill);
  });
});
