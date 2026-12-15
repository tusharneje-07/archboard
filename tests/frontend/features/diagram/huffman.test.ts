import { expect, it } from "vite-plus/test";

import { huffmanCompress, huffmanDecompress } from "../../../../src/features/diagram/huffman";

it("round-trips legacy diagram JSON through Huffman compression", () => {
  const text = JSON.stringify({
    nodes: [
      { id: "client", data: { label: "Client café" } },
      { id: "api", data: { label: "API server" } },
    ],
    edges: [{ id: "client-api", source: "client", target: "api" }],
  });

  expect(huffmanDecompress(huffmanCompress(text))).toBe(text);
});
