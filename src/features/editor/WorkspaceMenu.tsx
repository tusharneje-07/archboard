import { Check, Copy, Download, Home, Image as ImageIcon, Menu, Pencil, Presentation, Upload, X } from "lucide-react";
import type { RefCallback } from "react";
import { useEffect, useRef, useState } from "react";

import { Button } from "../../components/ui/Button";
import { ColorPicker } from "../../components/ui/ColorPicker";
import { Segmented } from "../../components/ui/Segmented";
import { Text } from "../../components/ui/Text";
import { isDomNode, isElement } from "../../lib/dom";
import type { CanvasGridStyle } from "./canvasPreferences";

type MenuAction = {
  run: () => void;
  disabled?: boolean;
};

type RenameControls = {
  editing: boolean;
  value: string;
  inputRef: RefCallback<HTMLInputElement>;
  onChange: (value: string) => void;
  start: () => void;
  save: () => void;
  cancel: () => void;
};

type WorkspaceMenuProps = {
  projectName: string;
  rename: RenameControls;
  canvas: {
    gridStyle: CanvasGridStyle;
    onGridStyleChange: (style: CanvasGridStyle) => void;
    backgroundColor: string;
    onBackgroundColorChange: (color: string) => void;
  };
  actions: {
    home: MenuAction;
    importDiagram: MenuAction;
    copyImage: MenuAction;
    presentation: MenuAction;
    quickPng: MenuAction;
    exportShare: MenuAction;
  };
  copyImageState: { busy: boolean; copied: boolean };
  exportBusy: boolean;
};

export function WorkspaceMenu({
  projectName,
  rename,
  canvas,
  actions,
  copyImageState,
  exportBusy,
}: WorkspaceMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = "workspace-actions-menu";

  useEffect(() => {
    if (!open) {
      return;
    }

    const closeOnOutsidePointer = (event: PointerEvent) => {
      const isColorPopover =
        isDomNode(event.target) && isElement(event.target) && event.target.closest(".color-popover");
      if (isDomNode(event.target) && !rootRef.current?.contains(event.target) && !isColorPopover) {
        setOpen(false);
        if (rename.editing) {
          rename.cancel();
        }
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        if (rename.editing) {
          rename.cancel();
        }
      }
    };

    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open, rename]);

  const runAction = (action: MenuAction) => {
    setOpen(false);
    action.run();
  };

  return (
    <div className="workspace-menu-root" ref={rootRef}>
      <div className="workspace-menu-trigger-row">
        <button
          className="workspace-menu-trigger"
          type="button"
          aria-label={open ? "Close project menu" : "Open project menu"}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => setOpen((current) => !current)}
        >
          {open ? <X size={20} strokeWidth={1.8} /> : <Menu size={20} strokeWidth={1.8} />}
        </button>
        <Button
          className="workspace-project-title"
          type="button"
          aria-label={`Rename project ${projectName}`}
          title="Rename project"
          onClick={() => {
            setOpen(true);
            rename.start();
          }}
        >
          <span title={projectName}>{projectName}</span>
          <Pencil size={16} strokeWidth={1.8} />
        </Button>
      </div>
      {open && (
        <div
          className="workspace-menu-popover"
          id={menuId}
          role="dialog"
          aria-label="Project actions and canvas settings"
        >
          <div className="workspace-menu-heading">
            <span>Project</span>
            <strong title={projectName}>{projectName}</strong>
          </div>

          {rename.editing ? (
            <form
              className="workspace-menu-rename"
              onSubmit={(event) => {
                event.preventDefault();
                rename.save();
                setOpen(false);
              }}
            >
              <label htmlFor="workspace-project-name">Rename project</label>
              <Text
                className="workspace-menu-rename-input"
                ref={rename.inputRef}
                id="workspace-project-name"
                value={rename.value}
                onChange={(event) => rename.onChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    rename.cancel();
                    setOpen(false);
                  }
                }}
                aria-label="Project name"
              />
              <div className="workspace-menu-rename-actions">
                <button
                  type="button"
                  onClick={() => {
                    rename.cancel();
                    setOpen(false);
                  }}
                >
                  Cancel
                </button>
                <button type="submit">Save</button>
              </div>
            </form>
          ) : (
            <div className="workspace-menu-items">
              <button
                className="workspace-menu-item"
                type="button"
                disabled={actions.home.disabled}
                onClick={() => runAction(actions.home)}
              >
                <Home size={17} />
                <span>Home</span>
              </button>
              <button
                className="workspace-menu-item"
                type="button"
                disabled={actions.importDiagram.disabled}
                onClick={() => runAction(actions.importDiagram)}
              >
                <Upload size={17} />
                <span>Import diagram…</span>
              </button>

              <div className="workspace-menu-separator" />

              <button
                className="workspace-menu-item"
                type="button"
                disabled={copyImageState.busy || exportBusy || actions.copyImage.disabled}
                onClick={() => runAction(actions.copyImage)}
              >
                {copyImageState.copied ? <Check size={17} /> : <Copy size={17} />}
                <span>{copyImageState.copied ? "Image copied" : "Copy image"}</span>
              </button>
              <button
                className="workspace-menu-item"
                type="button"
                disabled={actions.presentation.disabled}
                onClick={() => runAction(actions.presentation)}
              >
                <Presentation size={17} />
                <span>Presentation</span>
              </button>
              <button
                className="workspace-menu-item"
                type="button"
                disabled={exportBusy || actions.quickPng.disabled}
                onClick={() => runAction(actions.quickPng)}
              >
                <ImageIcon size={17} />
                <span>Quick PNG</span>
              </button>
              <button
                className="workspace-menu-item workspace-menu-item-primary"
                type="button"
                disabled={exportBusy || actions.exportShare.disabled}
                onClick={() => runAction(actions.exportShare)}
              >
                <Download size={17} />
                <span>Export &amp; Share</span>
              </button>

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
          )}
        </div>
      )}
    </div>
  );
}
