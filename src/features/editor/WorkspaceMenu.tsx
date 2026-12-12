import {
  Check,
  Copy,
  Download,
  Grid3X3,
  Home,
  Image as ImageIcon,
  Menu,
  Pencil,
  Presentation,
  Upload,
  X,
} from "lucide-react";
import type { RefCallback } from "react";
import { useEffect, useRef, useState } from "react";

import { Text } from "../../components/ui/Text";
import { isDomNode } from "../../lib/dom";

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
  grid: { enabled: boolean; toggle: () => void };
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

export function WorkspaceMenu({ projectName, rename, grid, actions, copyImageState, exportBusy }: WorkspaceMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = "workspace-actions-menu";

  useEffect(() => {
    if (!open) {
      return;
    }

    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (isDomNode(event.target) && !rootRef.current?.contains(event.target)) {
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
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => setOpen((current) => !current)}
        >
          {open ? <X size={20} strokeWidth={1.8} /> : <Menu size={20} strokeWidth={1.8} />}
        </button>
        <div className="workspace-project-title">
          <span title={projectName}>{projectName}</span>
          <button
            className="workspace-project-rename"
            type="button"
            aria-label={`Rename project ${projectName}`}
            title="Rename project"
            onClick={() => {
              setOpen(true);
              rename.start();
            }}
          >
            <Pencil size={16} strokeWidth={1.8} />
          </button>
        </div>
      </div>
      {open && (
        <div className="workspace-menu-popover" id={menuId} role="menu" aria-label="Project actions">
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
              <button className="workspace-menu-item" type="button" role="menuitem" onClick={rename.start}>
                <Pencil size={17} />
                <span>Rename</span>
              </button>
              <button
                className="workspace-menu-item"
                type="button"
                role="menuitem"
                disabled={actions.home.disabled}
                onClick={() => runAction(actions.home)}
              >
                <Home size={17} />
                <span>Home</span>
              </button>
              <button
                className="workspace-menu-item"
                type="button"
                role="menuitem"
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
                role="menuitem"
                disabled={copyImageState.busy || exportBusy || actions.copyImage.disabled}
                onClick={() => runAction(actions.copyImage)}
              >
                {copyImageState.copied ? <Check size={17} /> : <Copy size={17} />}
                <span>{copyImageState.copied ? "Image copied" : "Copy image"}</span>
              </button>
              <button
                className="workspace-menu-item"
                type="button"
                role="menuitem"
                disabled={actions.presentation.disabled}
                onClick={() => runAction(actions.presentation)}
              >
                <Presentation size={17} />
                <span>Presentation</span>
              </button>
              <button
                className="workspace-menu-item"
                type="button"
                role="menuitem"
                disabled={exportBusy || actions.quickPng.disabled}
                onClick={() => runAction(actions.quickPng)}
              >
                <ImageIcon size={17} />
                <span>Quick PNG</span>
              </button>
              <button
                className="workspace-menu-item workspace-menu-item-primary"
                type="button"
                role="menuitem"
                disabled={exportBusy || actions.exportShare.disabled}
                onClick={() => runAction(actions.exportShare)}
              >
                <Download size={17} />
                <span>Export &amp; Share</span>
              </button>

              <div className="workspace-menu-separator" />

              <button
                className="workspace-menu-item workspace-menu-grid"
                type="button"
                role="menuitemcheckbox"
                aria-checked={grid.enabled}
                onClick={grid.toggle}
              >
                <Grid3X3 size={17} />
                <span>Dot grid</span>
                <span className="workspace-menu-switch" aria-hidden="true">
                  <span />
                </span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
