import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  getShapeStylePreset,
  pickShapeStylePreset,
  readKeepShapePropertiesPreference,
  readShapeStylePresets,
  recordShapeStylePreset,
  writeKeepShapePropertiesPreference,
} from "../../../src/features/editor/shapePreferences";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe("shapePreferences", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults keep shape properties to true and persists toggles", () => {
    expect(readKeepShapePropertiesPreference()).toBe(true);

    writeKeepShapePropertiesPreference(false);
    expect(readKeepShapePropertiesPreference()).toBe(false);

    writeKeepShapePropertiesPreference(true);
    expect(readKeepShapePropertiesPreference()).toBe(true);
  });

  it("stores last style settings separately per shape kind", () => {
    recordShapeStylePreset("rectangle", { fill: "#112233", border: "#445566", sloppiness: 2 });
    recordShapeStylePreset("ellipse", { fill: "#FFEEDD", borderWidth: 3, fontSize: 20 });

    expect(getShapeStylePreset("rectangle")).toEqual({ fill: "#112233", border: "#445566", sloppiness: 2 });
    expect(getShapeStylePreset("ellipse")).toEqual({ fill: "#FFEEDD", borderWidth: 3, fontSize: 20 });
    expect(getShapeStylePreset("diamond")).toBeUndefined();
  });

  it("excludes instance-specific content and geometry fields", () => {
    expect(
      pickShapeStylePreset({
        kind: "image",
        label: "Hero photo",
        width: 400,
        height: 240,
        imageUrl: "https://example.com/photo.png",
        imageFit: "cover",
        sloppiness: 1,
        freehandPoints: [{ x: 0, y: 0 }],
        lineAngle: 45,
      }),
    ).toEqual({
      imageFit: "cover",
      sloppiness: 1,
    });
  });

  it("clears removed style keys and merges subsequent updates", () => {
    recordShapeStylePreset("rounded", { fill: "#AABBCC", dashLength: 10, dashGap: 6 });
    recordShapeStylePreset("rounded", { border: "#123456" }, ["dashLength"]);

    expect(getShapeStylePreset("rounded")).toEqual({
      fill: "#AABBCC",
      dashGap: 6,
      border: "#123456",
    });
  });

  it("does not read or record presets when keep shape properties is disabled", () => {
    recordShapeStylePreset("rectangle", { fill: "#112233" });
    writeKeepShapePropertiesPreference(false);

    expect(getShapeStylePreset("rectangle")).toBeUndefined();
    recordShapeStylePreset("rectangle", { fill: "#998877" });

    writeKeepShapePropertiesPreference(true);
    expect(getShapeStylePreset("rectangle")).toEqual({ fill: "#112233" });
  });

  it("handles malformed stored JSON safely", () => {
    localStorage.setItem("archboard-shape-style-presets", "{not-json");
    expect(readShapeStylePresets()).toEqual({});
  });
});
