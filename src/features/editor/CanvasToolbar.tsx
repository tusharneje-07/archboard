import {
  ArrowRight,
  Circle,
  Diamond,
  Frame,
  Hand,
  Image as ImageIcon,
  Minus,
  MousePointer2,
  Pencil,
  Square,
  Type,
  Wrench,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { memo, useState } from "react";

import { Button } from "../../components/ui/Button";
import { ColorPicker } from "../../components/ui/ColorPicker";
import type { ShapeKind } from "../diagram/types";

export type PencilStrokeStyle = "solid" | "dashed" | "dotted";
export type PencilSettings = { color: string; thickness: number; style: PencilStrokeStyle };
export type CanvasTool = "select" | "hand" | "arrow" | "pencil" | Exclude<ShapeKind, "rounded" | "freehand">;

type CanvasToolDefinition = {
  tool: CanvasTool;
  label: string;
  shortcut: string;
  icon: LucideIcon;
  separatorBefore?: boolean;
};

const canvasTools: Array<CanvasToolDefinition> = [
  { tool: "hand", label: "Hand", shortcut: "H", icon: Hand },
  { tool: "select", label: "Select", shortcut: "V", icon: MousePointer2, separatorBefore: true },
  { tool: "rectangle", label: "Rectangle", shortcut: "R", icon: Square },
  { tool: "diamond", label: "Diamond", shortcut: "D", icon: Diamond },
  { tool: "ellipse", label: "Ellipse", shortcut: "O", icon: Circle },
  {
    tool: "arrow",
    label: "Arrow",
    shortcut: "A",
    icon: ArrowRight,
    separatorBefore: true,
  },
  { tool: "line", label: "Line", shortcut: "L", icon: Minus },
  { tool: "pencil", label: "Pencil", shortcut: "P", icon: Pencil },
  { tool: "text", label: "Text", shortcut: "T", icon: Type, separatorBefore: true },
  { tool: "image", label: "Image", shortcut: "I", icon: ImageIcon },
  { tool: "container", label: "Frame", shortcut: "F", icon: Frame },
];

const shortcuts = new Map<string, CanvasTool>();
for (const tool of canvasTools) {
  shortcuts.set(tool.shortcut.toLowerCase(), tool.tool);
}

export const canvasToolShortcuts: ReadonlyMap<string, CanvasTool> = shortcuts;

type CanvasToolbarProps = {
  activeTool: CanvasTool;
  onSelectTool: (tool: CanvasTool) => void;
  pencilSettings: PencilSettings;
  onPencilSettingsChange: (settings: PencilSettings) => void;
};

const pencilStrokeStyles: Array<{ style: PencilStrokeStyle; label: string }> = [
  { style: "solid", label: "Plain" },
  { style: "dashed", label: "Dashed" },
  { style: "dotted", label: "Dotted" },
];

export const CanvasToolbar = memo(function CanvasToolbar({
  activeTool,
  onSelectTool,
  pencilSettings,
  onPencilSettingsChange,
}: CanvasToolbarProps) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  return (
    <>
      <div
        className={`canvas-tool-palette${isCollapsed ? " is-collapsed" : ""}`}
        role="toolbar"
        aria-label="Canvas tools"
      >
        <Button
          variant="bare"
          type="button"
          className="canvas-tool-collapse"
          aria-label={isCollapsed ? "Expand canvas toolbar" : "Collapse canvas toolbar"}
          aria-expanded={!isCollapsed}
          onClick={() => setIsCollapsed((collapsed) => !collapsed)}
        >
          <Wrench size={18} />
        </Button>
        <div className="canvas-tool-scroll" role="group" aria-label="Shape tools">
          {canvasTools.map(({ tool, label, shortcut, icon: Icon, separatorBefore }) => (
            <div className="canvas-tool-slot" key={tool}>
              {separatorBefore && <span className="canvas-tool-divider" aria-hidden="true" />}
              <Button
                variant="bare"
                type="button"
                className={`canvas-tool-button${activeTool === tool ? " active" : ""}`}
                title={`${label} (${shortcut})`}
                aria-label={`${label}, shortcut ${shortcut}`}
                aria-pressed={activeTool === tool}
                onClick={() => onSelectTool(tool)}
              >
                <Icon size={19} strokeWidth={1.8} />
                <kbd>{shortcut}</kbd>
              </Button>
            </div>
          ))}
        </div>
      </div>
      {activeTool === "pencil" && (
        <div className="pencil-tool-popover" role="group" aria-label="Pencil options">
          <div className="pencil-setting pencil-color-setting">
            <span>Color</span>
            <ColorPicker
              aria-label="Pencil color"
              showOpacity={false}
              value={pencilSettings.color}
              onChange={(color) => onPencilSettingsChange({ ...pencilSettings, color })}
            />
          </div>
          <label className="pencil-setting pencil-thickness-setting">
            <span>
              Thickness <output>{pencilSettings.thickness}px</output>
            </span>
            <input
              aria-label="Pencil thickness"
              type="range"
              min="1"
              max="12"
              step="0.5"
              value={pencilSettings.thickness}
              onChange={(event) =>
                onPencilSettingsChange({ ...pencilSettings, thickness: Number(event.currentTarget.value) })
              }
            />
          </label>
          <div className="pencil-setting pencil-style-setting">
            <span>Stroke style</span>
            <div className="pencil-style-options" role="group" aria-label="Pencil stroke style">
              {pencilStrokeStyles.map(({ style, label }) => (
                <Button
                  key={style}
                  variant="bare"
                  type="button"
                  className={`pencil-style-button${pencilSettings.style === style ? " active" : ""}`}
                  title={label}
                  aria-label={label}
                  aria-pressed={pencilSettings.style === style}
                  onClick={() => onPencilSettingsChange({ ...pencilSettings, style })}
                >
                  <span className={`pencil-stroke-sample ${style}`} aria-hidden="true" />
                </Button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
});
