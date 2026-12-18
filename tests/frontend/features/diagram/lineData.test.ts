import { describe, expect, it } from "vite-plus/test";

import { baseData } from "../../../../src/features/diagram/editorModel";
import { lineConnectorData, lineNodePatch } from "../../../../src/features/diagram/lineData";

describe("line connector inspector mapping", () => {
  it("preserves zero, false, and empty labels and omits unspecified fields", () => {
    expect(lineNodePatch({ width: 0, dashed: false, label: "", labelHtml: false, labelRadius: 0 })).toEqual({
      lineWidth: 0,
      lineDashed: false,
      label: "",
      lineLabelHtml: false,
      lineLabelRadius: 0,
    });
    expect(lineNodePatch({})).toEqual({});
  });
  it("preserves line styles and font settings when converting to connector controls", () => {
    const node = { ...baseData("line"), fontFamily: "DM Mono", fontSize: 18, fontWeight: 400, lineLabelHtml: false };
    delete node.lineLabelDirection;
    const connector = lineConnectorData(node);
    expect(connector).toMatchObject({
      labelFontFamily: "DM Mono",
      labelFontSize: 18,
      labelFontWeight: 400,
      labelHtml: false,
    });
    expect(connector).not.toHaveProperty("labelDirection");
    expect(lineNodePatch(connector)).toMatchObject({
      lineLabelFontFamily: "DM Mono",
      lineLabelFontSize: 18,
      lineLabelFontWeight: 400,
      lineLabelHtml: false,
    });
  });
});
