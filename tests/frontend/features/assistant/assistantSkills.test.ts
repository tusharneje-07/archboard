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
  it("resolves built-in selections to their public skill versions", () => {
    const stable = resolveAssistantSkill({
      id: "system:0.1v",
      name: "Diagram generation (Stable)",
      source: "system",
    });
    expect(stable.id).toBe("system:0.1v");
    expect(stable.name).toBe("Diagram generation (Stable)");
    expect(stable.content).toBe("");

    const latest = resolveAssistantSkill({
      id: "system:0.2v",
      name: "Diagram generation (Latest)",
      source: "system",
    });
    expect(latest.id).toBe("system:0.2v");
    expect(latest.name).toBe("Diagram generation (Latest)");
    expect(customSkillContext(latest)).toBe("");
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
