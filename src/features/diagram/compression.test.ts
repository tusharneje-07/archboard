import { expect, it } from "vitest";
import { deflateCompress, deflateDecompress } from "./compression";

it("round-trips Unicode diagram text through deflate", () => {
  const text = "Café → 東京 → 🚀\nCombining accent: e\u0301";
  const compressed = deflateCompress(text);

  expect(compressed.codec).toBe("deflate");
  expect(compressed.originalSize).toBe(new TextEncoder().encode(text).length);
  expect(deflateDecompress(compressed)).toBe(text);
});
