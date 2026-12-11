import {
  Box,
  Circle,
  Diamond,
  Frame,
  Hexagon,
  Image as ImageIcon,
  Minus,
  PanelRight,
  RectangleHorizontal,
  Square,
  Type,
} from "lucide-react";

import type { ShapeKind } from "./types";

export const shapeOptions: Array<[ShapeKind, string, typeof Square]> = [
  ["rectangle", "Rectangle", Square],
  ["rounded", "Rounded rectangle", Box],
  ["ellipse", "Ellipse", Circle],
  ["diamond", "Diamond", Hexagon],
  ["text", "Text", Type],
  ["image", "Image", ImageIcon],
  ["container", "Frame", PanelRight],
  ["line", "Line", Minus],
];

export const layerShapeIcons: Record<ShapeKind, typeof Square> = {
  rectangle: Square,
  rounded: RectangleHorizontal,
  ellipse: Circle,
  diamond: Diamond,
  text: Type,
  image: ImageIcon,
  container: Frame,
  line: Minus,
};
