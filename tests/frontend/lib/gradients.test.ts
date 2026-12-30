import { describe, expect, it } from "vite-plus/test";

import { makeGradient, parseGradient, spaceGradientColors } from "../../../src/lib/gradients";

describe("linear gradients", () => {
  it("keeps existing two-color gradients editable", () => {
    const source = "linear-gradient(90deg, #E8F4FF 0%, #4285A5 100%)";
    const gradient = parseGradient(source);
    expect(gradient).toEqual({
      angle: 90,
      stops: [
        { color: "#E8F4FF", position: 0 },
        { color: "#4285A5", position: 100 },
      ],
    });
    if (gradient) {
      expect(makeGradient(gradient)).toBe(source);
    }
  });

  it("preserves every color and position when reopening a multi-color gradient", () => {
    const source = "linear-gradient(135deg, #FF0000 0%, #00FF00 25%, #0000FF 100%)";
    const gradient = parseGradient(source);
    expect(gradient?.stops).toHaveLength(3);
    if (gradient) {
      expect(makeGradient(gradient)).toBe(source);
    }
  });

  it("spaces added or remaining colors evenly between the endpoints", () => {
    const stops = spaceGradientColors(["#FF0000", "#00FF00", "#0000FF", "#FFFFFF"]);
    expect(stops.map((stop) => stop.position)).toEqual([0, 33.33, 66.67, 100]);
    expect(parseGradient(makeGradient({ angle: 90, stops }))?.stops).toEqual(stops);
  });

  it("leaves solid colors and unsupported gradients out of gradient mode", () => {
    for (const source of [
      "transparent",
      "#FFFFFF",
      "linear-gradient(90deg, #FFFFFF 0%)",
      "linear-gradient(90deg, #FFFFFF 50%, #000000 20%)",
      "linear-gradient(90deg, #FFFFFF 0%, #000000 120%)",
    ]) {
      expect(parseGradient(source)).toBeNull();
    }
  });
});
