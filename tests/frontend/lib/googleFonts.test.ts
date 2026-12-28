import { expect, it, vi } from "vite-plus/test";

import type { GoogleFont } from "../../../src/lib/googleFonts";
import {
  filterGoogleFonts,
  googleFontsStylesheetUrl,
  loadGoogleFontStylesheets,
  visibleGoogleFonts,
} from "../../../src/lib/googleFonts";

const fonts: Array<GoogleFont> = [
  {
    family: "Inter",
    category: "sans-serif",
    variants: ["400"],
    subsets: ["latin"],
    popularity: 1,
    axes: [],
  },
  {
    family: "Inknut Antiqua",
    category: "serif",
    variants: ["400"],
    subsets: ["latin"],
    popularity: 2,
    axes: [],
  },
  {
    family: "Roboto Mono",
    category: "monospace",
    variants: ["400"],
    subsets: ["latin"],
    popularity: 3,
    axes: [],
  },
];

it("filters Google Fonts by family name and category", () => {
  expect(filterGoogleFonts(fonts, "ink").map((font) => font.family)).toEqual(["Inknut Antiqua"]);
  expect(filterGoogleFonts(fonts, "", "monospace").map((font) => font.family)).toEqual(["Roboto Mono"]);
});

it("bounds visible font results without limiting search matches", () => {
  const manyFonts = Array.from({ length: 100 }, (_, index) => ({
    family: `Font ${index}`,
    category: "sans-serif",
    variants: ["400"],
    subsets: ["latin"],
    popularity: index,
    axes: [],
  }));
  expect(filterGoogleFonts(manyFonts, "Font").length).toBe(100);
  expect(visibleGoogleFonts(manyFonts, "Font")).toHaveLength(80);
});

it("builds a Google Fonts CSS URL for family previews", () => {
  const url = googleFontsStylesheetUrl(["Open Sans", "Roboto"]);
  expect(url).toContain("family=Open+Sans");
  expect(url).toContain("family=Roboto");
  expect(url).toContain("display=swap");
});

it("requests each remote family once across overlapping preview and selection batches", () => {
  const links: Array<{ href: string; onerror: () => void }> = [];
  vi.stubGlobal("document", {
    createElement: () => ({ dataset: {}, remove: vi.fn() }),
    head: { append: (link: (typeof links)[number]) => links.push(link) },
  });
  try {
    loadGoogleFontStylesheets(["Arial", "Google Sans", "DM Mono", "Manrope"]);
    loadGoogleFontStylesheets(["Roboto", "Open Sans"]);
    loadGoogleFontStylesheets(["Roboto"]);
    loadGoogleFontStylesheets(["Open Sans", "Lato"]);
    expect(links.map(({ href }) => new URL(href).searchParams.getAll("family"))).toEqual([
      ["Roboto", "Open Sans"],
      ["Lato"],
    ]);
    links[1]?.onerror();
    loadGoogleFontStylesheets(["Lato"]);
    expect(links).toHaveLength(3);
  } finally {
    vi.unstubAllGlobals();
  }
});
