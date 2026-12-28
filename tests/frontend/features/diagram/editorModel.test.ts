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

describe("descendant closure membership", () => {
  it("finds descendants in reverse input order and retains multiple selections", () => {
    const nodes = [
      { id: "grandchild", parentId: "child" },
      { id: "child", parentId: "root" },
      { id: "sibling", parentId: "root" },
      { id: "root" },
      { id: "outside" },
    ];
    expect(collectDescendantNodeIds(nodes, ["root", "outside"])).toEqual(
      new Set(["root", "outside", "child", "sibling", "grandchild"]),
    );
  });

  it("terminates for self-links, duplicate IDs and reachable cycles", () => {
    const nodes = [
      { id: "a", parentId: "b" },
      { id: "b", parentId: "a" },
      { id: "a", parentId: "a" },
      { id: "c", parentId: "b" },
      { id: "outside", parentId: "outside" },
    ];
    expect(collectDescendantNodeIds(nodes, ["a", "a"])).toEqual(new Set(["a", "b", "c"]));
    expect(collectDescendantNodeIds(nodes, [])).toEqual(new Set());
  });

  it("retains unknown selected IDs and includes their children, ignoring empty parent IDs", () => {
    const nodes = [
      { id: "child", parentId: "missing" },
      { id: "root", parentId: "" },
    ];
    expect(collectDescendantNodeIds(nodes, ["missing", ""])).toEqual(new Set(["missing", "", "child"]));
  });
});
