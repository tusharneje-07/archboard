import { describe, expect, it } from "vite-plus/test";

import { renderedPaint } from "../../../../src/features/themes/renderedColors";

describe("renderedPaint", () => {
  it("adapts low-contrast solid colors without changing the source string", () => {
    const source = "#050505";
    const rendered = renderedPaint(source, "#171d20", 1.35);

    expect(rendered).not.toBe(source);
    expect(source).toBe("#050505");
  });

  it("adapts gradient stops independently for the current background", () => {
    const source = "linear-gradient(90deg, #000000 0%, #ffffff 100%)";
    const rendered = renderedPaint(source, "#171d20", 1.35);

    expect(rendered).toContain("linear-gradient(90deg,");
    expect(rendered).not.toContain("#000000");
    expect(rendered).toContain("#ffffff");
    expect(source).toBe("linear-gradient(90deg, #000000 0%, #ffffff 100%)");
  });
});
