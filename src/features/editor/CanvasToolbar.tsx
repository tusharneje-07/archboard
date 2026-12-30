import {
  ArrowRight,
  Circle,
  Diamond,
  Eraser,
  Frame,
  Hand,
  Highlighter,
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

import { ColorPicker } from "../../components/ui/ColorPicker";
import type { ShapeKind } from "../diagram/types";
import { SectionLabel } from "./InspectorField";
import { InspectorContent } from "./InspectorLayout";

export type PencilStrokeStyle = "solid" | "dashed" | "dotted";
export type PencilSettings = { color: string; thickness: number; style: PencilStrokeStyle; opacity?: number };
export type CanvasTool =
  | "select"
  | "hand"
  | "arrow"
  | "pencil"
  | "highlighter"
  | "eraser"
  | Exclude<ShapeKind, "rounded" | "freehand">;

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
  { tool: "highlighter", label: "Highlighter", shortcut: "M", icon: Highlighter },
  { tool: "eraser", label: "Eraser", shortcut: "E", icon: Eraser },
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
};

type PencilOptionsProps = {
  mode?: "pencil" | "highlighter";
  pencilSettings: PencilSettings;
  onPencilSettingsChange: (settings: PencilSettings) => void;
};

const pencilStrokeStyles: Array<{ style: PencilStrokeStyle; label: string }> = [
  { style: "solid", label: "Plain" },
  { style: "dashed", label: "Dashed" },
  { style: "dotted", label: "Dotted" },
];
const pencilColorPresets = [
  "#1F2528",
  "#176B7D",
  "#2563EB",
  "#16A34A",
  "#CA8A04",
  "#EA580C",
  "#DC2626",
  "#7C3AED",
] as const;
const highlighterColorPresets = [
  "#FFD700",
  "#A3E635",
  "#4ADE80",
  "#22D3EE",
  "#60A5FA",
  "#C084FC",
  "#F472B6",
  "#FB923C",
] as const;
const pencilThicknessPresets: ReadonlyArray<{ value: number; label: string; previewHeight: number }> = [
  { value: 2, label: "Thin", previewHeight: 2 },
  { value: 4, label: "Regular", previewHeight: 4 },
  { value: 6, label: "Medium", previewHeight: 6 },
  { value: 10, label: "Thick", previewHeight: 9 },
];
const highlighterThicknessPresets: ReadonlyArray<{ value: number; label: string; previewHeight: number }> = [
  { value: 12, label: "Thin", previewHeight: 4 },
  { value: 18, label: "Regular", previewHeight: 7 },
  { value: 24, label: "Medium", previewHeight: 10 },
  { value: 32, label: "Thick", previewHeight: 14 },
];

function nearestThicknessPreset(
  value: number,
  presets: ReadonlyArray<{ value: number; label: string; previewHeight: number }>,
): number {
  let closest = presets[0]?.value ?? value;
  let minDiff = Math.abs(value - closest);
  for (const preset of presets) {
    const diff = Math.abs(value - preset.value);
    if (diff < minDiff) {
      minDiff = diff;
      closest = preset.value;
    }
  }
  return closest;
}

export const CanvasToolbar = memo(function CanvasToolbar({ activeTool, onSelectTool }: CanvasToolbarProps) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  return (
    <>
      <div
        className={`absolute top-[auto] bottom-3.5 left-[50%] z-[24] flex max-w-[calc(100%_-_24px)] [transform:translateX(-50%)] [scrollbar-width:none] items-center gap-0.5 overflow-x-auto rounded-(--ui-radius) p-[6px_8px] text-(--text-primary) shadow-[0_8px_26px_rgb(30_57_64_/_12%),_0_1px_3px_rgb(30_57_64_/_6%)] [background:rgb(255_255_255_/_96%)] [border:1px_solid_var(--color-ui-teal-310)] motion-reduce:[transition-delay:0ms] motion-reduce:[transition-duration:0.01ms] max-[760px]:gap-px max-[760px]:p-ui-5 max-[700px]:right-[auto] max-[700px]:bottom-[max(12px,_env(safe-area-inset-bottom))] max-[700px]:left-[50%] max-[700px]:max-w-[calc(100%_-_24px)] max-[700px]:[transform:translateX(-50%)] max-[700px]:[flex-wrap:nowrap] max-[700px]:overflow-hidden max-[700px]:[transition:max-width_240ms_cubic-bezier(0.22,_1,_0.36,_1)] dark:border-(--border-subtle) dark:text-(--text-primary) dark:shadow-[0_9px_28px_rgb(0_0_0_/_32%)] dark:[background:rgb(31_42_46_/_96%)] max-[700px]:[&.is-collapsed]:left-2 max-[700px]:[&.is-collapsed]:h-12 max-[700px]:[&.is-collapsed]:min-h-12 max-[700px]:[&.is-collapsed]:w-12 max-[700px]:[&.is-collapsed]:min-w-12 max-[700px]:[&.is-collapsed]:[transform:none] max-[700px]:[&.is-collapsed]:gap-0 max-[700px]:[&.is-collapsed]:p-1 [&::-webkit-scrollbar]:hidden [.canvas-stage.exporting_&]:hidden canvas-tool-palette${isCollapsed ? " is-collapsed" : ""}`}
        role="toolbar"
        aria-label="Canvas tools"
      >
        <button
          type="button"
          className="hidden max-[700px]:inline-grid max-[700px]:h-9.5 max-[700px]:min-h-9.5 max-[700px]:w-9.5 max-[700px]:min-w-9.5 max-[700px]:[flex:0_0_38px] max-[700px]:place-items-center max-[700px]:rounded-[9px] max-[700px]:bg-transparent max-[700px]:text-ui-teal-840 max-[700px]:[box-shadow:none] max-[700px]:[border:0]"
          aria-label={isCollapsed ? "Expand canvas toolbar" : "Collapse canvas toolbar"}
          aria-expanded={!isCollapsed}
          onClick={() => setIsCollapsed((collapsed) => !collapsed)}
        >
          <Wrench size={18} />
        </button>
        <div
          className="flex min-w-0 items-center gap-0.5 motion-reduce:[transition-delay:0ms] motion-reduce:[transition-duration:0.01ms] max-[700px]:flex max-[700px]:max-w-[calc(100vw_-_78px)] max-[700px]:min-w-0 max-[700px]:[transform:translateX(0)] max-[700px]:[touch-action:pan-x] max-[700px]:[scrollbar-width:none] max-[700px]:items-center max-[700px]:gap-0.5 max-[700px]:overflow-x-auto max-[700px]:[overscroll-behavior-x:contain] max-[700px]:[opacity:1] max-[700px]:[transition:max-width_260ms_cubic-bezier(0.22,_1,_0.36,_1),_opacity_160ms_ease,_transform_260ms_cubic-bezier(0.22,_1,_0.36,_1)] max-[700px]:[&::-webkit-scrollbar]:hidden max-[700px]:[.canvas-tool-palette.is-collapsed_&]:pointer-events-none max-[700px]:[.canvas-tool-palette.is-collapsed_&]:max-w-0 max-[700px]:[.canvas-tool-palette.is-collapsed_&]:[transform:translateX(-10px)] max-[700px]:[.canvas-tool-palette.is-collapsed_&]:[opacity:0]"
          role="group"
          aria-label="Shape tools"
        >
          {canvasTools.map(({ tool, label, shortcut, icon: Icon, separatorBefore }) => (
            <div className="flex [flex:0_0_auto] items-center" key={tool}>
              {separatorBefore && (
                <span
                  className="m-[0_4px] h-[29px] w-[1px] [flex:0_0_1px] bg-[#e0e8ea] max-[760px]:[margin-inline:2px] dark:bg-[#43585e]"
                  aria-hidden="true"
                />
              )}
              <button
                type="button"
                className={`[&>kbd]:absolute [&>kbd]:right-0.5 [&>kbd]:bottom-[1px] [&>kbd]:min-w-[9px] [&>kbd]:bg-transparent [&>kbd]:text-center [&>kbd]:[font-family:inherit] [&>kbd]:text-ui-9 [&>kbd]:leading-[1] [&>kbd]:font-medium [&>kbd]:text-ui-slate-70 dark:[&>kbd]:text-[#9fb2b7] [&>svg]:[flex:0_0_auto] [.app-shell_.canvas-tool-palette_&]:relative [.app-shell_.canvas-tool-palette_&]:inline-flex [.app-shell_.canvas-tool-palette_&]:h-9.5 [.app-shell_.canvas-tool-palette_&]:w-9.5 [.app-shell_.canvas-tool-palette_&]:min-w-9.5 [.app-shell_.canvas-tool-palette_&]:[flex:0_0_38px] [.app-shell_.canvas-tool-palette_&]:items-center [.app-shell_.canvas-tool-palette_&]:justify-center [.app-shell_.canvas-tool-palette_&]:rounded-(--ui-radius) [.app-shell_.canvas-tool-palette_&]:bg-transparent [.app-shell_.canvas-tool-palette_&]:p-0 [.app-shell_.canvas-tool-palette_&]:text-[#283f48] [.app-shell_.canvas-tool-palette_&]:[border:1px_solid_transparent] max-[760px]:[.app-shell_.canvas-tool-palette_&]:h-8.5 max-[760px]:[.app-shell_.canvas-tool-palette_&]:w-8.5 max-[760px]:[.app-shell_.canvas-tool-palette_&]:min-w-8.5 max-[760px]:[.app-shell_.canvas-tool-palette_&]:[flex-basis:34px] dark:[.app-shell_.canvas-tool-palette_&]:text-[#d0dee1] [.app-shell_.canvas-tool-palette_&.active]:border-[#d6eaed] [.app-shell_.canvas-tool-palette_&.active]:bg-ui-teal-150 [.app-shell_.canvas-tool-palette_&.active]:text-ui-teal-880 dark:[.app-shell_.canvas-tool-palette_&.active]:border-ui-teal-810 dark:[.app-shell_.canvas-tool-palette_&.active]:bg-ui-teal-950 dark:[.app-shell_.canvas-tool-palette_&.active]:text-ui-teal-480 [.app-shell_.canvas-tool-palette_&.active>kbd]:text-ui-teal-880 dark:[.app-shell_.canvas-tool-palette_&.active>kbd]:text-ui-teal-480 [.app-shell_.canvas-tool-palette_&:not(:disabled):hover]:border-[#e1edef] [.app-shell_.canvas-tool-palette_&:not(:disabled):hover]:bg-[#f0f7f8] [.app-shell_.canvas-tool-palette_&:not(:disabled):hover]:text-[#155f72] dark:[.app-shell_.canvas-tool-palette_&:not(:disabled):hover]:border-[#405e65] dark:[.app-shell_.canvas-tool-palette_&:not(:disabled):hover]:bg-[#2b444b] dark:[.app-shell_.canvas-tool-palette_&:not(:disabled):hover]:text-ui-teal-410 canvas-tool-button${activeTool === tool ? " active" : ""}`}
                title={`${label} (${shortcut})`}
                aria-label={`${label}, shortcut ${shortcut}`}
                aria-pressed={activeTool === tool}
                onClick={() => onSelectTool(tool)}
              >
                <Icon size={19} strokeWidth={1.8} />
                <kbd>{shortcut}</kbd>
              </button>
            </div>
          ))}
        </div>
      </div>
    </>
  );
});

export const PencilOptionsPanel = memo(function PencilOptionsPanel({
  mode = "pencil",
  pencilSettings,
  onPencilSettingsChange,
}: PencilOptionsProps) {
  const isHighlighter = mode === "highlighter";
  const toolLabel = isHighlighter ? "Highlighter" : "Pencil";
  const toolLower = toolLabel.toLowerCase();
  const colorPresets = isHighlighter ? highlighterColorPresets : pencilColorPresets;
  const thicknessPresets = isHighlighter ? highlighterThicknessPresets : pencilThicknessPresets;
  const activeThickness = nearestThicknessPreset(pencilSettings.thickness, thicknessPresets);
  const currentOpacity = pencilSettings.opacity ?? (isHighlighter ? 36 : 100);
  return (
    <InspectorContent storageKey={isHighlighter ? "tool:highlighter" : "tool:pencil"}>
      <SectionLabel>Color</SectionLabel>
      <div className="grid gap-2.5" role="group" aria-label={`${toolLabel} color options`}>
        <ColorPicker
          aria-label={`${toolLabel} color`}
          showOpacity={isHighlighter}
          value={pencilSettings.color}
          opacity={currentOpacity}
          onChange={(color, opacity) => {
            const next: PencilSettings = { ...pencilSettings, color };
            if (isHighlighter) {
              next.opacity = opacity;
            }
            onPencilSettingsChange(next);
          }}
        />
        <div className="grid grid-cols-4 gap-2" role="group" aria-label={`Predefined ${toolLower} colors`}>
          {colorPresets.map((preset) => {
            const selected = pencilSettings.color.trim().toUpperCase() === preset;
            return (
              <button
                key={preset}
                type="button"
                className={`h-10 w-full rounded-(--ui-radius) border transition-transform hover:scale-[1.03] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--control-border-hover) ${selected ? "border-(--text-primary) ring-2 ring-(--control-border-hover) ring-offset-1 ring-offset-(--surface-panel)" : "border-(--border-subtle)"}`}
                style={{ backgroundColor: preset }}
                title={preset}
                aria-label={`Set ${toolLower} color to ${preset}`}
                aria-pressed={selected}
                onClick={() => onPencilSettingsChange({ ...pencilSettings, color: preset })}
              />
            );
          })}
        </div>
      </div>
      <SectionLabel>Stroke style</SectionLabel>
      <div className="grid gap-2.5" role="group" aria-label={`${toolLabel} stroke style options`}>
        <div className="grid grid-cols-3 gap-6" role="group" aria-label={`${toolLabel} stroke style`}>
          {pencilStrokeStyles.map(({ style, label }) => (
            <button
              key={style}
              type="button"
              className={`grid h-8 place-items-center rounded-[20px] border bg-(--surface-panel) text-(--text-secondary) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--control-border-hover) ${pencilSettings.style === style ? "border-ui-teal-400 bg-ui-teal-150 text-ui-teal-880 dark:border-ui-teal-810 dark:bg-ui-teal-950 dark:text-ui-teal-480" : "border-(--control-border)"}`}
              title={label}
              aria-label={label}
              aria-pressed={pencilSettings.style === style}
              onClick={() => onPencilSettingsChange({ ...pencilSettings, style })}
            >
              <span
                className={`block w-1/2 border-t-2 border-current ${style === "dashed" ? "border-dashed" : style === "dotted" ? "border-dotted" : "border-solid"}`}
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
      </div>
      <SectionLabel>Thickness</SectionLabel>
      <div className="grid gap-2.5" role="group" aria-label={`${toolLabel} thickness options`}>
        <div className="grid grid-cols-4 gap-2" role="group" aria-label={`${toolLabel} thickness`}>
          {thicknessPresets.map(({ value, label, previewHeight }) => {
            const selected = activeThickness === value;
            return (
              <button
                key={value}
                type="button"
                className={`grid h-8 place-items-center rounded-[20px] border bg-(--surface-panel) text-(--text-secondary) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--control-border-hover) ${selected ? "border-ui-teal-400 bg-ui-teal-150 text-ui-teal-880 dark:border-ui-teal-810 dark:bg-ui-teal-950 dark:text-ui-teal-480" : "border-(--control-border)"}`}
                title={`${label} (${value}px)`}
                aria-label={`${label} (${value}px)`}
                aria-pressed={selected}
                onClick={() => onPencilSettingsChange({ ...pencilSettings, thickness: value })}
              >
                <span
                  className="block w-1/2 rounded-full bg-current"
                  style={{ height: previewHeight }}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
      </div>
    </InspectorContent>
  );
});
