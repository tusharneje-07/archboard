import { Segmented } from "../../components/ui/Segmented";
import type { NodeData } from "../diagram/types";

type BorderStyle = NodeData["borderStyle"];

export function BorderStyleControl({
  value,
  onChange,
}: {
  value: BorderStyle;
  onChange: (value: BorderStyle) => void;
}) {
  return (
    <Segmented size="icon" label="Border style">
      {(["solid", "dashed"] as const).map((borderStyle) => (
        <button
          key={borderStyle}
          type="button"
          className={value === borderStyle ? "active" : ""}
          aria-label={borderStyle === "solid" ? "Solid" : "Dashed"}
          aria-pressed={value === borderStyle}
          title={borderStyle === "solid" ? "Solid" : "Dashed"}
          onClick={() => onChange(borderStyle)}
        >
          <svg width="24" height="16" viewBox="0 0 24 16" fill="none" aria-hidden="true">
            <path
              d="M2 8h20"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray={borderStyle === "dashed" ? "4 4" : undefined}
            />
          </svg>
        </button>
      ))}
    </Segmented>
  );
}
