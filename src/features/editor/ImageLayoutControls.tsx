import { Expand, Move, Shrink } from "lucide-react";

import { Segmented } from "../../components/ui/Segmented";
import type { NodeData } from "../diagram/types";

type ImagePosition = NonNullable<NodeData["imagePosition"]>;
type ImageFit = NonNullable<NodeData["imageFit"]>;

const positionOptions = [
  { value: "left", label: "Left", x: 4, y: 8 },
  { value: "center", label: "Center", x: 8, y: 8 },
  { value: "right", label: "Right", x: 12, y: 8 },
  { value: "top", label: "Top", x: 8, y: 4 },
  { value: "bottom", label: "Bottom", x: 8, y: 12 },
] as const;

const fitOptions = [
  { value: "contain", label: "Contain", description: "Show the whole image", Icon: Shrink },
  { value: "cover", label: "Cover", description: "Fill the area and crop the image", Icon: Expand },
  { value: "fill", label: "Stretch", description: "Stretch the image to fill the area", Icon: Move },
] as const;

export function ImagePositionControl({
  value,
  onChange,
}: {
  value: ImagePosition;
  onChange: (value: ImagePosition) => void;
}) {
  return (
    <Segmented size="icon" label="Image position">
      {positionOptions.map(({ value: position, label, x, y }) => (
        <button
          key={position}
          type="button"
          className={value === position ? "active" : ""}
          aria-label={label}
          aria-pressed={value === position}
          title={label}
          onClick={() => onChange(position)}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="2" y="2" width="20" height="20" rx="2" stroke="currentColor" strokeWidth="1.5" />
            <rect x={x} y={y} width="8" height="8" rx="1" fill="currentColor" />
          </svg>
        </button>
      ))}
    </Segmented>
  );
}

export function ImageFitControl({ value, onChange }: { value: ImageFit; onChange: (value: ImageFit) => void }) {
  return (
    <Segmented size="icon" label="Image fit">
      {fitOptions.map(({ value: fit, label, description, Icon }) => (
        <button
          key={fit}
          type="button"
          className={value === fit ? "active" : ""}
          aria-label={label}
          aria-pressed={value === fit}
          title={`${label}: ${description}`}
          onClick={() => onChange(fit)}
        >
          <Icon size={16} aria-hidden="true" />
        </button>
      ))}
    </Segmented>
  );
}
