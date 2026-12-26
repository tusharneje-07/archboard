import {
  ArrowRight,
  Circle,
  Diamond,
  Eraser,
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

import { ColorPicker } from "../../components/ui/ColorPicker";
import { Slider } from "../../components/ui/Slider";
import type { ShapeKind } from "../diagram/types";

export type PencilStrokeStyle = "solid" | "dashed" | "dotted";
export type PencilSettings = { color: string; thickness: number; style: PencilStrokeStyle };
export type CanvasTool = "select" | "hand" | "arrow" | "pencil" | "eraser" | Exclude<ShapeKind, "rounded" | "freehand">;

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
      {activeTool === "pencil" && (
        <div
          className="absolute top-[auto] bottom-16 left-[50%] z-[26] grid w-[min(300px,_calc(100%_-_24px))] [transform:translateX(-50%)] grid-cols-[52px_minmax(0,_1fr)] gap-[12px_14px] rounded-(--ui-radius) bg-(--surface-panel) p-3 text-(--text-primary) shadow-[0_8px_24px_rgb(30_57_64_/_16%)] [border:1px_solid_var(--border-subtle)] [.canvas-stage.exporting_&]:hidden"
          role="group"
          aria-label="Pencil options"
        >
          <div className="grid min-w-0 [align-content:start] gap-ui-7 text-ui-11 font-semibold text-(--text-secondary) [&_output]:text-ui-10 [&_output]:font-medium [&_output]:text-(--text-secondary) [&>span]:flex [&>span]:min-h-4 [&>span]:items-center [&>span]:justify-between [&>span]:gap-2">
            <span>Color</span>
            <ColorPicker
              aria-label="Pencil color"
              showOpacity={false}
              value={pencilSettings.color}
              onChange={(color) => onPencilSettingsChange({ ...pencilSettings, color })}
            />
          </div>
          <label className="grid min-w-0 [align-content:start] gap-ui-7 text-ui-11 font-semibold text-(--text-secondary) [&_output]:text-ui-10 [&_output]:font-medium [&_output]:text-(--text-secondary) [&>span]:flex [&>span]:min-h-4 [&>span]:items-center [&>span]:justify-between [&>span]:gap-2">
            <span>
              Thickness <output>{pencilSettings.thickness}px</output>
            </span>
            <Slider
              aria-label="Pencil thickness"
              min="1"
              max="12"
              step="0.5"
              value={pencilSettings.thickness}
              onChange={(event) => onPencilSettingsChange({ ...pencilSettings, thickness: Number(event.target.value) })}
            />
          </label>
          <div className="[grid-column:1_/_-1] flex min-w-0 [align-content:start] items-center justify-between gap-3 text-ui-11 font-semibold text-(--text-secondary) [&_output]:text-ui-10 [&_output]:font-medium [&_output]:text-(--text-secondary) [&>span]:flex [&>span]:min-h-4 [&>span]:items-center [&>span]:justify-between [&>span]:gap-2">
            <span>Stroke style</span>
            <div className="pencil-style-options flex items-center gap-2" role="group" aria-label="Pencil stroke style">
              {pencilStrokeStyles.map(({ style, label }) => (
                <button
                  key={style}

                  type="button"
                  className={`[.app-shell_.pencil-style-options_&]:grid [.app-shell_.pencil-style-options_&]:h-8.5 [.app-shell_.pencil-style-options_&]:w-9.5 [.app-shell_.pencil-style-options_&]:min-w-9.5 [.app-shell_.pencil-style-options_&]:place-items-center [.app-shell_.pencil-style-options_&]:rounded-(--ui-radius) [.app-shell_.pencil-style-options_&]:bg-(--surface-control) [.app-shell_.pencil-style-options_&]:p-0 [.app-shell_.pencil-style-options_&]:text-(--text-primary) [.app-shell_.pencil-style-options_&]:[border:1px_solid_transparent] [.app-shell_.pencil-style-options_&.active]:border-(--button-hover-border) [.app-shell_.pencil-style-options_&.active]:bg-(--button-hover-background) [.app-shell_.pencil-style-options_&.active]:text-(--button-hover-color) pencil-style-button${pencilSettings.style === style ? " active" : ""}`}
                  title={label}
                  aria-label={label}
                  aria-pressed={pencilSettings.style === style}
                  onClick={() => onPencilSettingsChange({ ...pencilSettings, style })}
                >
                  <span
                    className={`block w-5 [border-top:2px_solid_currentcolor] [&.dashed]:[border-top-style:dashed] [&.dotted]:[border-top-style:dotted] ${style}`}
                    aria-hidden="true"
                  />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
});
