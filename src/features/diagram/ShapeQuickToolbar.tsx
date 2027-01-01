import {
  Circle,
  Copy,
  Diamond,
  Frame,
  Image as ImageIcon,
  ImagePlus,
  Palette,
  Shapes,
  Square,
  Trash2,
  Type,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { isDomNode } from "../../lib/dom";
import { themes } from "./editorModel";
import { SLOPPINESS_OPTIONS, supportsSloppiness } from "./sloppiness";
import type { Sloppiness } from "./sloppiness";
import type { NodeData, ShapeKind, Theme } from "./types";

export function SloppinessIcon({ value }: { value: Sloppiness }) {
  if (value === 0) {
    return (
      <svg width="20" height="14" viewBox="0 0 20 14" fill="none" aria-hidden="true">
        <path
          d="M2.5 9.5C5.5 5 8 4.5 10 7.5C12 10.5 14.5 9.5 17.5 6"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (value === 1) {
    return (
      <svg width="20" height="14" viewBox="0 0 20 14" fill="none" aria-hidden="true">
        <path
          d="M2.5 9.5C5.5 4.8 8 4.2 10 7.5C12 10.6 14.5 9.6 17.5 5.8"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <path
          d="M3 8.2C6 3.8 8.3 5 10.4 8.2C12.3 11.2 14.8 9.2 17.2 6.8"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeOpacity="0.82"
        />
      </svg>
    );
  }
  return (
    <svg width="20" height="14" viewBox="0 0 20 14" fill="none" aria-hidden="true">
      <path
        d="M2 10C5 3.6 8 3.2 10.2 7.2C12.4 11.2 15 10.2 18 4.8"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        d="M2.8 7.8C5.8 2.8 8.6 5.4 10.8 8.8C12.8 11.8 15.2 8.4 17.6 6.4"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeOpacity="0.85"
      />
      <path
        d="M3.4 9.2C6.2 5.4 7.8 4.2 9.8 6.8C11.8 9.8 14.4 10.8 17 5.2"
        stroke="currentColor"
        strokeWidth="1"
        strokeLinecap="round"
        strokeOpacity="0.65"
      />
    </svg>
  );
}

const FONT_SIZE_PRESETS: ReadonlyArray<{ label: "S" | "M" | "L" | "XL"; size: number }> = [
  { label: "S", size: 12 },
  { label: "M", size: 16 },
  { label: "L", size: 20 },
  { label: "XL", size: 28 },
];

const SHAPE_SWITCH_OPTIONS: ReadonlyArray<{ kind: ShapeKind; label: string }> = [
  { kind: "rectangle", label: "Rectangle" },
  { kind: "rounded", label: "Rounded" },
  { kind: "ellipse", label: "Circle" },
  { kind: "diamond", label: "Diamond" },
  { kind: "container", label: "Container" },
  { kind: "text", label: "Text" },
  { kind: "image", label: "Image" },
];

function ShapeKindIcon({ kind }: { kind: ShapeKind }) {
  if (kind === "rounded") {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="2" y="3" width="12" height="10" rx="3.2" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    );
  }
  if (kind === "ellipse") {
    return <Circle size={14} strokeWidth={1.8} />;
  }
  if (kind === "diamond") {
    return <Diamond size={14} strokeWidth={1.8} />;
  }
  if (kind === "container") {
    return <Frame size={14} strokeWidth={1.8} />;
  }
  if (kind === "text") {
    return <Type size={14} strokeWidth={1.8} />;
  }
  if (kind === "image") {
    return <ImageIcon size={14} strokeWidth={1.8} />;
  }
  return <Square size={14} strokeWidth={1.8} />;
}

function nearestFontSizePreset(size: number): number {
  let closest = FONT_SIZE_PRESETS[0]?.size ?? 16;
  let minDiff = Math.abs(size - closest);
  for (const preset of FONT_SIZE_PRESETS) {
    const diff = Math.abs(size - preset.size);
    if (diff < minDiff) {
      minDiff = diff;
      closest = preset.size;
    }
  }
  return closest;
}

type OpenMenu = "shape" | "theme" | "font" | null;

function stopEventPropagation(event: { stopPropagation: () => void }) {
  event.stopPropagation();
}

function iconButtonClass(active: boolean) {
  return `grid size-7 place-items-center rounded-(--ui-radius) border bg-(--surface-panel) text-(--text-secondary) hover:border-(--control-border-hover) hover:text-(--text-primary) ${active ? "border-ui-teal-540 bg-ui-teal-150 text-ui-teal-880 dark:border-ui-teal-810 dark:bg-ui-teal-950 dark:text-ui-teal-480" : "border-(--border-subtle)"}`;
}

export function SloppinessQuickControl({
  value,
  onChange,
}: {
  value: Sloppiness;
  onChange: (value: Sloppiness) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (isDomNode(event.target) && !rootRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="relative"
      onPointerDown={stopEventPropagation}
      onMouseDown={stopEventPropagation}
      onClick={stopEventPropagation}
      onDoubleClick={stopEventPropagation}
    >
      <button
        type="button"
        title="Sloppiness"
        aria-label="Sloppiness"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={iconButtonClass(open)}
      >
        <SloppinessIcon value={value} />
      </button>
      {open && (
        <div
          className="absolute bottom-[calc(100%+6px)] left-0 z-40 flex items-center gap-1 rounded-(--ui-radius) border border-(--border-subtle) bg-(--surface-panel) p-1"
          role="group"
          aria-label="Sloppiness presets"
        >
          {SLOPPINESS_OPTIONS.map(({ value: option, label }) => {
            const active = value === option;
            return (
              <button
                key={option}
                type="button"
                aria-label={label}
                aria-pressed={active}
                title={label}
                onClick={() => {
                  onChange(option);
                  setOpen(false);
                }}
                className={`grid size-8 place-items-center rounded-[7px] border ${active ? "border-ui-teal-540 bg-ui-teal-150 text-ui-teal-880 dark:border-ui-teal-810 dark:bg-ui-teal-950 dark:text-ui-teal-480" : "border-(--control-border) bg-(--surface-control) text-(--text-secondary) hover:text-(--text-primary)"}`}
              >
                <SloppinessIcon value={option} />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ShapeQuickToolbar({
  data,
  onApplyTheme,
  onChangeShape,
  onChangeImage,
  onUpdate,
}: {
  data: NodeData;
  onApplyTheme: (theme: Theme) => void;
  onChangeShape: (kind: ShapeKind) => void;
  onChangeImage?: (file: File) => void;
  onUpdate: (patch: Partial<NodeData>) => void;
}) {
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const activeFontSize = nearestFontSizePreset(data.fontSize);
  const canStyle = supportsSloppiness(data.kind);

  useEffect(() => {
    if (!openMenu) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (isDomNode(event.target) && !rootRef.current?.contains(event.target)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenMenu(null);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenu]);

  return (
    <div
      ref={rootRef}
      className="nodrag nopan nowheel absolute bottom-[calc(100%+10px)] left-0 z-30 flex items-center gap-1 [.canvas-stage.exporting_&]:hidden"
      onPointerDown={stopEventPropagation}
      onMouseDown={stopEventPropagation}
      onClick={stopEventPropagation}
      onDoubleClick={stopEventPropagation}
      role="toolbar"
      aria-label="Quick shape styles"
    >
      <div className="relative">
        <button
          type="button"
          title="Change shape"
          aria-label="Change shape"
          aria-expanded={openMenu === "shape"}
          onClick={() => setOpenMenu(openMenu === "shape" ? null : "shape")}
          className={iconButtonClass(openMenu === "shape")}
        >
          <Shapes size={14} strokeWidth={1.8} />
        </button>
        {openMenu === "shape" && (
          <div
            className="absolute bottom-[calc(100%+6px)] left-0 z-40 flex items-center gap-1 rounded-(--ui-radius) border border-(--border-subtle) bg-(--surface-panel) p-1"
            role="group"
            aria-label="Select shape type"
          >
            {SHAPE_SWITCH_OPTIONS.map(({ kind, label }) => {
              const active = data.kind === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={active}
                  onClick={() => {
                    onChangeShape(kind);
                    setOpenMenu(null);
                  }}
                  className={`grid size-8 place-items-center rounded-[7px] border ${active ? "border-ui-teal-540 bg-ui-teal-150 text-ui-teal-880 dark:border-ui-teal-810 dark:bg-ui-teal-950 dark:text-ui-teal-480" : "border-(--control-border) bg-(--surface-control) text-(--text-secondary) hover:text-(--text-primary)"}`}
                >
                  <ShapeKindIcon kind={kind} />
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="relative">
        <button
          type="button"
          title="Quick theme"
          aria-label="Quick theme"
          aria-expanded={openMenu === "theme"}
          onClick={() => setOpenMenu(openMenu === "theme" ? null : "theme")}
          className={iconButtonClass(openMenu === "theme")}
        >
          <Palette size={14} strokeWidth={1.8} />
        </button>
        {openMenu === "theme" && (
          <div
            className="absolute bottom-[calc(100%+6px)] left-0 z-40 grid max-h-60 w-52 grid-cols-2 gap-1 overflow-y-auto rounded-(--ui-radius) border border-(--border-subtle) bg-(--surface-panel) p-1.5"
            role="menu"
            aria-label="Select theme"
          >
            {themes.map((theme) => (
              <button
                key={theme.name}
                type="button"
                role="menuitem"
                onClick={() => {
                  onApplyTheme(theme);
                  setOpenMenu(null);
                }}
                className="flex items-center gap-1.5 rounded-[7px] px-1.5 py-1 text-left text-ui-10 font-normal text-(--text-secondary) hover:bg-(--surface-hover) hover:text-(--text-primary)"
              >
                <span
                  className="size-4 flex-none rounded-[4px] border-2"
                  style={{
                    background: theme.fill === "transparent" ? undefined : theme.fill,
                    borderColor: theme.border,
                  }}
                  aria-hidden="true"
                />
                <span className="min-w-0 truncate">{theme.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="relative">
        <button
          type="button"
          title="Font size"
          aria-label="Font size"
          aria-expanded={openMenu === "font"}
          onClick={() => setOpenMenu(openMenu === "font" ? null : "font")}
          className={iconButtonClass(openMenu === "font")}
        >
          <Type size={14} strokeWidth={1.8} />
        </button>
        {openMenu === "font" && (
          <div
            className="absolute bottom-[calc(100%+6px)] left-0 z-40 flex items-center gap-1 rounded-(--ui-radius) border border-(--border-subtle) bg-(--surface-panel) p-1"
            role="group"
            aria-label="Font size presets"
          >
            {FONT_SIZE_PRESETS.map(({ label, size }) => {
              const active = activeFontSize === size;
              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={active}
                  title={`${label} (${size}px)`}
                  onClick={() => {
                    onUpdate({ fontSize: size });
                    setOpenMenu(null);
                  }}
                  className={`h-7 min-w-8 rounded-[7px] border px-2 text-ui-11 font-semibold ${active ? "border-ui-teal-540 bg-ui-teal-150 text-ui-teal-880 dark:border-ui-teal-810 dark:bg-ui-teal-950 dark:text-ui-teal-480" : "border-(--control-border) bg-(--surface-control) text-(--text-secondary) hover:text-(--text-primary)"}`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {canStyle && (
        <SloppinessQuickControl
          value={data.sloppiness ?? 0}
          onChange={(sloppiness) => {
            onUpdate({ sloppiness });
            setOpenMenu(null);
          }}
        />
      )}

      {data.kind === "image" && onChangeImage && (
        <>
          <button
            type="button"
            title="Change image"
            aria-label="Change image"
            onClick={() => imageInputRef.current?.click()}
            className={iconButtonClass(false)}
          >
            <ImagePlus size={14} strokeWidth={1.8} />
          </button>
          <input
            ref={imageInputRef}
            type="file"
            accept="image/svg+xml,image/png,image/jpeg,image/webp"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                onChangeImage(file);
              }
              event.currentTarget.value = "";
            }}
          />
        </>
      )}
    </div>
  );
}

export function ShapeBottomActions({ onDuplicate, onDelete }: { onDuplicate: () => void; onDelete: () => void }) {
  return (
    <div
      className="nodrag nopan nowheel absolute top-[calc(100%+10px)] left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 [.canvas-stage.exporting_&]:hidden"
      onPointerDown={stopEventPropagation}
      onMouseDown={stopEventPropagation}
      onClick={stopEventPropagation}
      onDoubleClick={stopEventPropagation}
      role="toolbar"
      aria-label="Shape actions"
    >
      <button
        type="button"
        title="Duplicate shape"
        aria-label="Duplicate shape"
        onClick={onDuplicate}
        className="grid size-7 place-items-center rounded-(--ui-radius) border border-(--border-subtle) bg-(--surface-panel) text-(--text-secondary) hover:border-(--control-border-hover) hover:text-(--text-primary)"
      >
        <Copy size={14} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        title="Delete shape"
        aria-label="Delete shape"
        onClick={onDelete}
        className="grid size-7 place-items-center rounded-(--ui-radius) border border-(--border-subtle) bg-(--surface-panel) text-(--text-secondary) hover:border-ui-rose-60 hover:text-ui-rose-130 dark:hover:border-ui-rose-60 dark:hover:text-ui-rose-60"
      >
        <Trash2 size={14} strokeWidth={1.8} />
      </button>
    </div>
  );
}
