import { metadata as awsMetadata } from "@aws-icons/svg";

import type { NodeData } from "../diagram/types";

export type StoreTab = "All" | "Logos" | "AWS" | "GCP" | "UML" | "3D" | "Emoji";
export type IconCategory = "AWS" | "GCP" | "UML" | "Logos" | "3D" | "Emoji";
export type StoreIcon = {
  id: string;
  name: string;
  category: IconCategory;
  aliases: Array<string>;
  source: NonNullable<NodeData["imageAssetSource"]>;
  url: string;
};
export const iconCategories: Array<StoreTab> = ["All", "Logos", "AWS", "GCP", "UML", "3D", "Emoji"];

const awsIcons: Array<StoreIcon> = awsMetadata.icons.flatMap((icon) =>
  icon.styles.map((style) => ({
    id: `aws:${style}:${icon.slug}`,
    name: icon.name,
    category: "AWS" as const,
    aliases: [icon.slug],
    source: "aws" as const,
    url: `https://cdn.jsdelivr.net/npm/@aws-icons/svg@4.1.1/icons/${style}/${icon.slug}.svg`,
  })),
);

const umlNames = [
  "actor",
  "artifact",
  "class",
  "collaboration",
  "component",
  "datatype",
  "enumeration",
  "interface",
  "interaction",
  "node",
  "package",
  "signal",
];
const umlIcons: Array<StoreIcon> = umlNames.map((name) => ({
  id: `uml:${name}`,
  name: name.charAt(0).toUpperCase() + name.slice(1),
  category: "UML",
  aliases: [`uml ${name}`, "diagram notation"],
  source: "uml",
  url: `https://meta.linked.archi/uml/icons/glyphs/${name}.svg`,
}));

const shapeOnlyUmlNames = ["Activity", "State Machine", "Use Case"];
const shapeOnlyUmlIcons: Array<StoreIcon> = shapeOnlyUmlNames.map((name) => {
  const shape =
    name === "Use Case"
      ? '<ellipse cx="40" cy="24" rx="34" ry="18"/>'
      : name === "Activity"
        ? '<rect x="8" y="6" width="64" height="36" rx="12"/>'
        : '<rect x="8" y="6" width="64" height="36" rx="3"/><path d="M14 35h52"/>';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="48" viewBox="0 0 80 48" fill="none" stroke="#263238" stroke-width="2"><title>${name} UML notation</title>${shape}</svg>`;
  return {
    id: `uml:${name.toLowerCase().replaceAll(" ", "-")}`,
    name,
    category: "UML",
    aliases: [`uml ${name.toLowerCase()}`, "diagram notation"],
    source: "uml",
    url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
  };
});

export const iconManifest: Array<StoreIcon> = [...awsIcons, ...umlIcons, ...shapeOnlyUmlIcons];
