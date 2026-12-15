import { describe, expect, it } from "vite-plus/test";

import { collectDescendantNodeIds } from "../../../../src/features/diagram/editorModel";

describe("collectDescendantNodeIds", () => {
  it("includes nested children when exporting a frame", () => {
    const nodes = [
      { id: "frame" },
      { id: "service", parentId: "frame" },
      { id: "database", parentId: "service" },
      { id: "outside" },
    ];

    expect([...collectDescendantNodeIds(nodes, ["frame"])]).toEqual(["frame", "service", "database"]);
  });

  it("keeps a selected shape isolated from its parent and siblings", () => {
    const nodes = [{ id: "frame" }, { id: "service", parentId: "frame" }, { id: "sibling", parentId: "frame" }];

    expect([...collectDescendantNodeIds(nodes, ["service"])]).toEqual(["service"]);
  });
});
