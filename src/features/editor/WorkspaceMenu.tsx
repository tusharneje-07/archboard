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

import { Button } from "../../components/ui/Button";
import { ColorPicker } from "../../components/ui/ColorPicker";
import { Segmented } from "../../components/ui/Segmented";
import { Text } from "../../components/ui/Text";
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
  isTrial: boolean;
  rename: RenameControls;
  canvas: {
    gridStyle: CanvasGridStyle;
    onGridStyleChange: (style: CanvasGridStyle) => void;
    backgroundColor: string;
    onBackgroundColorChange: (color: string) => void;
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
    <button className="workspace-menu-item" type="button" disabled={disabled} onClick={() => runAction(action)}>
      <Icon size={17} />
      <span>{label}</span>
    </button>
  );

  return (
    <div className="workspace-menu-root" ref={rootRef}>
      <div className="workspace-menu-trigger-row">
        <div className="workspace-menu-left-controls">
          <button
            className="workspace-menu-trigger workspace-menu-trigger-left"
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
            <Text
              className="workspace-project-title-input"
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
            <Button
              className="workspace-project-title"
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
            </Button>
          )}
          {!isTrial && <ProjectSyncIndicator status={syncStatus} />}
          {openMenu === "project" && (
            <div
              className="workspace-menu-popover workspace-menu-popover-project"
              id="workspace-project-menu"
              role="dialog"
              aria-label="Home, import, and canvas settings"
            >
              <div className="workspace-menu-heading">
                <span>Project</span>
                <strong title={projectName}>{projectName}</strong>
              </div>
              <div className="workspace-menu-items">
                {!isTrial && actionItem(House, "Home", actions.home)}
                <div className="workspace-menu-assistant-mobile">
                  {actionItem(Sparkles, "Assistant", actions.assistant)}
                </div>
                {isTrial && (
                  <div className="workspace-menu-sign-in-mobile">
                    {actionItem(LogIn, "Sign in or sign up", actions.signIn)}
                  </div>
                )}
                {actionItem(Download, "Download Skill", actions.downloadSkill)}
                {actionItem(Upload, "Import diagram…", actions.importDiagram)}
                <div className="workspace-menu-separator" />
                <div className="workspace-menu-canvas-settings">
                  <div className="workspace-menu-canvas-setting">
                    <span className="workspace-menu-setting-label">Grid style</span>
                    <Segmented label="Canvas grid style" className="segmented workspace-grid-segmented flex">
                      <Button
                        variant="bare"
                        type="button"
                        className={canvas.gridStyle === "plain" ? "active" : ""}
                        aria-pressed={canvas.gridStyle === "plain"}
                        onClick={() => canvas.onGridStyleChange("plain")}
                      >
                        Plain
                      </Button>
                      <Button
                        variant="bare"
                        type="button"
                        className={canvas.gridStyle === "dots" ? "active" : ""}
                        aria-pressed={canvas.gridStyle === "dots"}
                        onClick={() => canvas.onGridStyleChange("dots")}
                      >
                        Dots
                      </Button>
                      <Button
                        variant="bare"
                        type="button"
                        className={canvas.gridStyle === "squares" ? "active" : ""}
                        aria-pressed={canvas.gridStyle === "squares"}
                        onClick={() => canvas.onGridStyleChange("squares")}
                      >
                        Squares
                      </Button>
                    </Segmented>
                  </div>
                  <div className="workspace-menu-canvas-setting">
                    <span className="workspace-menu-setting-label">Canvas background</span>
                    <ColorPicker
                      aria-label="Canvas background color"
                      value={canvas.backgroundColor}
                      showValue
                      showOpacity={false}
                      onChange={canvas.onBackgroundColorChange}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
        <div className="workspace-menu-right-control">
          <button
            className="workspace-menu-trigger workspace-menu-trigger-right"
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
              className="workspace-menu-popover workspace-menu-popover-export"
              id="workspace-export-menu"
              role="dialog"
              aria-label="Copy, export, presentation, and sharing"
            >
              <div className="workspace-menu-heading">
                <span>Share and export</span>
              </div>
              <div className="workspace-menu-items">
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
                <div className="workspace-menu-separator" />
                {actionItem(ImageIcon, "Quick PNG", actions.quickPng, exportBusy || actions.quickPng.disabled === true)}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
