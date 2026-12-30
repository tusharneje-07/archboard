import {
  Check,
  Copy,
  Download,
  Ellipsis,
  House,
  Image as ImageIcon,
  LogIn,
  Menu,
  Pencil,
  Presentation,
  Sparkles,
  Share2,
  Upload,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { RefCallback } from "react";
import { useEffect, useRef, useState } from "react";

import type { ProjectSyncStatus } from "@/features/projects/projectSyncRetry";

import { Checkbox } from "../../components/ui/Checkbox";
import { ColorPicker } from "../../components/ui/ColorPicker";
import { Segmented } from "../../components/ui/Segmented";
import { isDomNode, isElement } from "../../lib/dom";
import type { CanvasGridStyle } from "./canvasPreferences";
import { ProjectSyncIndicator } from "./ProjectSyncIndicator";

type MenuAction = {
  run: () => void;
  disabled?: boolean;
};

type RenameControls = {
  editing: boolean;
  value: string;
  maxLength: number;
  inputRef: RefCallback<HTMLInputElement>;
  onChange: (value: string) => void;
  start: () => void;
  save: () => void;
  cancel: () => void;
};

type WorkspaceMenuProps = {
  projectName: string;
  syncStatus: ProjectSyncStatus;
  localDatabase: boolean;
  isTrial: boolean;
  rename: RenameControls;
  canvas: {
    gridStyle: CanvasGridStyle;
    onGridStyleChange: (style: CanvasGridStyle) => void;
    backgroundColor: string;
    onBackgroundColorChange: (color: string) => void;
    keepShapeProperties: boolean;
    onKeepShapePropertiesChange: (enabled: boolean) => void;
  };
  actions: {
    home: MenuAction;
    assistant: MenuAction;
    signIn: MenuAction;
    downloadSkill: MenuAction;
    importDiagram: MenuAction;
    copyImage: MenuAction;
    presentation: MenuAction;
    quickPng: MenuAction;
    exportShare: MenuAction;
    share: MenuAction;
  };
  copyImageState: { busy: boolean; copied: boolean };
  exportBusy: boolean;
};

export function WorkspaceMenu({
  projectName,
  syncStatus,
  localDatabase,
  isTrial,
  rename,
  canvas,
  actions,
  copyImageState,
  exportBusy,
}: WorkspaceMenuProps) {
  const [openMenu, setOpenMenu] = useState<"project" | "export" | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (openMenu === null) {
      return;
    }

    const closeOnOutsidePointer = (event: PointerEvent) => {
      const isColorPopover =
        isDomNode(event.target) && isElement(event.target) && event.target.closest(".color-popover");
      if (isDomNode(event.target) && !rootRef.current?.contains(event.target) && !isColorPopover) {
        setOpenMenu(null);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpenMenu(null);
      }
    };

    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [openMenu]);

  const runAction = (action: MenuAction) => {
    setOpenMenu(null);
    action.run();
  };

  const actionItem = (Icon: LucideIcon, label: string, action: MenuAction, disabled = action.disabled ?? false) => (
    <button
      className="[.app-shell_&]:flex [.app-shell_&]:min-h-[39px] [.app-shell_&]:w-full [.app-shell_&]:items-center [.app-shell_&]:gap-ui-11 [.app-shell_&]:rounded-(--ui-radius) [.app-shell_&]:bg-transparent [.app-shell_&]:p-[0_10px] [.app-shell_&]:text-left [.app-shell_&]:text-ui-13 [.app-shell_&]:font-medium [.app-shell_&]:text-[#354f58] [.app-shell_&]:[border:1px_solid_transparent] dark:[.app-shell_&]:text-(--text-primary) [.app-shell_&:disabled]:text-[#a4b0b3] [.app-shell_&:disabled]:[opacity:0.6] [.app-shell_&:not(:disabled):hover]:border-[#deecee] [.app-shell_&:not(:disabled):hover]:bg-ui-teal-120 [.app-shell_&:not(:disabled):hover]:text-[#125f73] dark:[.app-shell_&:not(:disabled):hover]:border-[#3c5d64] dark:[.app-shell_&:not(:disabled):hover]:bg-[#2a454c] dark:[.app-shell_&:not(:disabled):hover]:text-ui-teal-410 [.app-shell_&:not(:disabled):hover>svg]:text-ui-teal-840 [.app-shell_&>svg]:[flex:0_0_17px] [.app-shell_&>svg]:text-[#6c838a] dark:[.app-shell_&>svg]:text-[#a8c0c5]"
      type="button"
      disabled={disabled}
      onClick={() => runAction(action)}
    >
      <Icon size={17} />
      <span>{label}</span>
    </button>
  );

  return (
    <div className="relative z-[1] max-[700px]:w-full" ref={rootRef}>
      <div className="flex items-center gap-2.5 max-[700px]:min-h-10 max-[700px]:w-full max-[700px]:justify-between max-[700px]:gap-2">
        <div className="workspace-menu-left-controls flex min-w-0 items-center gap-2.5 max-[700px]:[flex:1_1_auto] max-[700px]:gap-2">
          <button
            className="max-[700px]:[flex:0_0_40px] [.app-shell_&]:inline-flex [.app-shell_&]:h-9.5 [.app-shell_&]:w-9.5 [.app-shell_&]:min-w-9.5 [.app-shell_&]:items-center [.app-shell_&]:justify-center [.app-shell_&]:rounded-(--ui-radius)! [.app-shell_&]:bg-ui-teal-150 [.app-shell_&]:p-0 [.app-shell_&]:text-ui-teal-840 [.app-shell_&]:[box-shadow:none] [.app-shell_&]:[border:1px_solid_var(--color-ui-teal-300)] dark:[.app-shell_&]:border-ui-teal-800 dark:[.app-shell_&]:bg-ui-teal-950 dark:[.app-shell_&]:text-ui-teal-480 [.app-shell_&:not(:disabled):hover]:border-ui-teal-530 [.app-shell_&:not(:disabled):hover]:bg-ui-teal-230 [.app-shell_&:not(:disabled):hover]:text-ui-teal-930 dark:[.app-shell_&:not(:disabled):hover]:border-ui-teal-660 dark:[.app-shell_&:not(:disabled):hover]:bg-ui-teal-890 dark:[.app-shell_&:not(:disabled):hover]:text-ui-teal-280 dark:[.app-shell_&[aria-expanded='true']]:border-ui-teal-660 dark:[.app-shell_&[aria-expanded='true']]:bg-ui-teal-890 dark:[.app-shell_&[aria-expanded='true']]:text-ui-teal-280"
            type="button"
            aria-label={openMenu === "project" ? "Close project menu" : "Open project menu"}
            aria-haspopup="dialog"
            aria-expanded={openMenu === "project"}
            aria-controls="workspace-project-menu"
            onClick={() => setOpenMenu((current) => (current === "project" ? null : "project"))}
          >
            {openMenu === "project" ? <X size={20} strokeWidth={1.8} /> : <Menu size={20} strokeWidth={1.8} />}
          </button>
          {rename.editing ? (
            <input
              className="[.app-shell_&]:min-h-10 [.app-shell_&]:w-[min(520px,_calc(100vw_-_124px))] [.app-shell_&]:min-w-0 [.app-shell_&]:rounded-(--ui-radius) [.app-shell_&]:bg-ui-teal-150 [.app-shell_&]:p-[0_13px] [.app-shell_&]:text-ui-15 [.app-shell_&]:[font-weight:650] [.app-shell_&]:text-ui-teal-840 [.app-shell_&]:shadow-[0_0_0_2px_rgb(28_141_165_/_12%)] [.app-shell_&]:[border:1px_solid_#a8d5dc] dark:[.app-shell_&]:border-ui-teal-660 dark:[.app-shell_&]:bg-ui-teal-950 dark:[.app-shell_&]:text-ui-teal-410 max-[700px]:[.workspace-menu-left-controls_&]:w-[min(100%,_calc(100vw_-_132px))] max-[700px]:[.workspace-menu-left-controls_&]:max-w-[calc(100vw_-_132px)]"
              ref={rename.inputRef}
              value={rename.value}
              onChange={(event) => rename.onChange(event.target.value)}
              onBlur={rename.save}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  rename.save();
                }
                if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  rename.cancel();
                }
              }}
              aria-label="Project name"
              autoComplete="off"
              maxLength={rename.maxLength}
            />
          ) : (
            <button
              className="flex max-w-[min(520px,_calc(100vw_-_72px))] min-w-0 items-center gap-3 rounded-(--ui-radius) border border-(--border-subtle) bg-(--surface-panel) px-ui-11 py-ui-7 text-xs leading-normal font-semibold text-(--text-primary) hover:border-(--control-border-hover) hover:bg-(--surface-hover) [&>span]:max-w-[min(460px,_calc(100vw_-_124px))] [&>span]:overflow-hidden [&>span]:text-ui-15 [&>span]:[font-weight:650] [&>span]:text-ellipsis [&>span]:whitespace-nowrap [&>span]:text-inherit max-[700px]:[.workspace-menu-left-controls_&]:max-w-[calc(100vw_-_132px)] max-[700px]:[.workspace-menu-left-controls_&>span]:max-w-[calc(100vw_-_176px)]"
              type="button"
              aria-label={`Rename project ${projectName}`}
              title="Rename project"
              onClick={() => {
                setOpenMenu(null);
                rename.start();
              }}
            >
              <span title={projectName}>{projectName}</span>
              <Pencil size={16} strokeWidth={1.8} />
            </button>
          )}
          {!isTrial && <ProjectSyncIndicator status={syncStatus} localDatabase={localDatabase} />}
          {openMenu === "project" && (
            <div
              className="workspace-menu-popover-project absolute top-[calc(100%_+_8px)] left-0 z-[100] max-h-[calc(100vh_-_76px)] w-71.5 overflow-auto rounded-(--ui-radius) bg-white p-2 text-ui-blue-180 shadow-[0_14px_36px_rgb(24_47_54_/_18%),_0_2px_7px_rgb(24_47_54_/_8%)] [border:1px_solid_var(--color-ui-teal-270)] max-[700px]:right-[auto] max-[700px]:left-0 max-[700px]:max-h-[calc(100dvh_-_76px)] max-[700px]:w-[min(286px,_calc(100vw_-_24px))] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) dark:shadow-[0_16px_40px_rgb(0_0_0_/_35%)]"
              id="workspace-project-menu"
              role="dialog"
              aria-label="Home, import, and canvas settings"
            >
              <div className="grid min-w-0 gap-ui-3 p-[8px_11px_10px] [border-bottom:1px_solid_var(--color-ui-slate-30)] dark:border-(--border-subtle) [&>span]:text-ui-10 [&>span]:font-bold [&>span]:tracking-[0.09em] [&>span]:text-ui-slate-120 [&>span]:uppercase dark:[&>span]:text-(--text-secondary) [&>strong]:overflow-hidden [&>strong]:text-ui-13 [&>strong]:font-bold [&>strong]:text-ellipsis [&>strong]:whitespace-nowrap [&>strong]:text-ui-teal-940 dark:[&>strong]:text-(--text-primary) max-[700px]:[.workspace-menu-popover-project_&]:hidden">
                <span>Project</span>
                <strong title={projectName}>{projectName}</strong>
              </div>
              <div className="grid gap-0.5 pt-1.5">
                {!isTrial && actionItem(House, "Home", actions.home)}
                <div className="hidden max-[700px]:block">{actionItem(Sparkles, "Assistant", actions.assistant)}</div>
                {isTrial && (
                  <div className="max-[700px]:block">{actionItem(LogIn, "Sign in or sign up", actions.signIn)}</div>
                )}
                {actionItem(Download, "Download Skill", actions.downloadSkill)}
                {actionItem(Upload, "Import diagram…", actions.importDiagram)}
                <div className="m-[5px_7px] h-[1px] bg-ui-blue-60 dark:bg-(--border-subtle)" />
                <div className="grid gap-3 p-[8px_8px_4px]">
                  <div className="grid min-w-0 gap-1.5">
                    <span className="text-ui-10 font-bold tracking-[0.08em] text-(--text-secondary) uppercase">
                      Grid style
                    </span>
                    <Segmented size="compact" label="Canvas grid style">
                      <button
                        type="button"
                        className={canvas.gridStyle === "plain" ? "active" : ""}
                        aria-pressed={canvas.gridStyle === "plain"}
                        onClick={() => canvas.onGridStyleChange("plain")}
                      >
                        Plain
                      </button>
                      <button
                        type="button"
                        className={canvas.gridStyle === "dots" ? "active" : ""}
                        aria-pressed={canvas.gridStyle === "dots"}
                        onClick={() => canvas.onGridStyleChange("dots")}
                      >
                        Dots
                      </button>
                      <button
                        type="button"
                        className={canvas.gridStyle === "squares" ? "active" : ""}
                        aria-pressed={canvas.gridStyle === "squares"}
                        onClick={() => canvas.onGridStyleChange("squares")}
                      >
                        Squares
                      </button>
                    </Segmented>
                  </div>
                  <div className="grid min-w-0 gap-1.5">
                    <span className="text-ui-10 font-bold tracking-[0.08em] text-(--text-secondary) uppercase">
                      Canvas background
                    </span>
                    <ColorPicker
                      aria-label="Canvas background color"
                      value={canvas.backgroundColor}
                      showValue
                      showOpacity={false}
                      onChange={canvas.onBackgroundColorChange}
                    />
                  </div>
                  <label className="flex cursor-pointer items-center justify-between gap-2 pt-0.5 select-none">
                    <span className="grid min-w-0 gap-0.5">
                      <span className="text-ui-12 font-medium text-(--text-primary)">Keep shape properties</span>
                      <span className="text-ui-10 leading-[1.3] text-(--text-secondary)">
                        Reuse each shape&apos;s last style for new ones
                      </span>
                    </span>
                    <Checkbox
                      checked={canvas.keepShapeProperties}
                      aria-label="Keep shape properties"
                      onChange={canvas.onKeepShapePropertiesChange}
                    />
                  </label>
                </div>
              </div>
            </div>
          )}
        </div>
        <div className="relative max-[700px]:[flex:0_0_auto]">
          <button
            className="hidden! max-[700px]:inline-flex! max-[700px]:[flex:0_0_40px] [.app-shell_&]:inline-flex [.app-shell_&]:h-9.5 [.app-shell_&]:w-9.5 [.app-shell_&]:min-w-9.5 [.app-shell_&]:items-center [.app-shell_&]:justify-center [.app-shell_&]:rounded-(--ui-radius)! [.app-shell_&]:bg-ui-teal-150 [.app-shell_&]:p-0 [.app-shell_&]:text-ui-teal-840 [.app-shell_&]:[box-shadow:none] [.app-shell_&]:[border:1px_solid_var(--color-ui-teal-300)] dark:[.app-shell_&]:border-ui-teal-800 dark:[.app-shell_&]:bg-ui-teal-950 dark:[.app-shell_&]:text-ui-teal-480 [.app-shell_&:not(:disabled):hover]:border-ui-teal-530 [.app-shell_&:not(:disabled):hover]:bg-ui-teal-230 [.app-shell_&:not(:disabled):hover]:text-ui-teal-930 dark:[.app-shell_&:not(:disabled):hover]:border-ui-teal-660 dark:[.app-shell_&:not(:disabled):hover]:bg-ui-teal-890 dark:[.app-shell_&:not(:disabled):hover]:text-ui-teal-280 dark:[.app-shell_&[aria-expanded='true']]:border-ui-teal-660 dark:[.app-shell_&[aria-expanded='true']]:bg-ui-teal-890 dark:[.app-shell_&[aria-expanded='true']]:text-ui-teal-280"
            type="button"
            aria-label={openMenu === "export" ? "Close export menu" : "Open export menu"}
            aria-haspopup="dialog"
            aria-expanded={openMenu === "export"}
            aria-controls="workspace-export-menu"
            onClick={() => setOpenMenu((current) => (current === "export" ? null : "export"))}
          >
            {openMenu === "export" ? <X size={20} strokeWidth={1.8} /> : <Ellipsis size={20} strokeWidth={2} />}
          </button>
          {openMenu === "export" && (
            <div
              className="absolute top-[calc(100%_+_8px)] left-0 z-[100] max-h-[calc(100vh_-_76px)] w-71.5 overflow-auto rounded-(--ui-radius) bg-white p-2 text-ui-blue-180 shadow-[0_14px_36px_rgb(24_47_54_/_18%),_0_2px_7px_rgb(24_47_54_/_8%)] [border:1px_solid_var(--color-ui-teal-270)] max-[700px]:right-0 max-[700px]:left-[auto] max-[700px]:max-h-[calc(100dvh_-_76px)] max-[700px]:w-[min(286px,_calc(100vw_-_24px))] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) dark:shadow-[0_16px_40px_rgb(0_0_0_/_35%)]"
              id="workspace-export-menu"
              role="dialog"
              aria-label="Copy, export, presentation, and sharing"
            >
              <div className="grid min-w-0 gap-ui-3 p-[8px_11px_10px] [border-bottom:1px_solid_var(--color-ui-slate-30)] dark:border-(--border-subtle) [&>span]:text-ui-10 [&>span]:font-bold [&>span]:tracking-[0.09em] [&>span]:text-ui-slate-120 [&>span]:uppercase dark:[&>span]:text-(--text-secondary) [&>strong]:overflow-hidden [&>strong]:text-ui-13 [&>strong]:font-bold [&>strong]:text-ellipsis [&>strong]:whitespace-nowrap [&>strong]:text-ui-teal-940 dark:[&>strong]:text-(--text-primary) max-[700px]:[.workspace-menu-popover-project_&]:hidden">
                <span>Share and export</span>
              </div>
              <div className="grid gap-0.5 pt-1.5">
                {actionItem(
                  copyImageState.copied ? Check : Copy,
                  copyImageState.copied ? "Image copied" : "Copy image",
                  actions.copyImage,
                  copyImageState.busy || exportBusy || actions.copyImage.disabled === true,
                )}
                {actionItem(Presentation, "Present", actions.presentation)}
                {actionItem(
                  Download,
                  "Export",
                  actions.exportShare,
                  exportBusy || actions.exportShare.disabled === true,
                )}
                {actionItem(Share2, "Share", actions.share, exportBusy || actions.share.disabled === true)}
                <div className="m-[5px_7px] h-[1px] bg-ui-blue-60 dark:bg-(--border-subtle)" />
                {actionItem(ImageIcon, "Quick PNG", actions.quickPng, exportBusy || actions.quickPng.disabled === true)}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
