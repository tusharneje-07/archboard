import { ChevronDown, Pipette } from "lucide-react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { isDomNode } from "../../lib/dom";
import { Select } from "./Select";
import { Text } from "./Text";

export type ColorPickerProps = {
  value: string;
  opacity?: number;
  onChange: (color: string, opacity: number) => void;
  showValue?: boolean;
  showOpacity?: boolean;
  disabled?: boolean;
  size?: "default" | "compact";
  "aria-label"?: string;
  "aria-labelledby"?: string;
};

function hexToHsv(value: string | undefined) {
  const hex = (value || "#FFFFFF").replace("#", "").padEnd(6, "0");
  const r = Number.parseInt(hex.slice(0, 2), 16) / 255;
  const g = Number.parseInt(hex.slice(2, 4), 16) / 255;
  const b = Number.parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let h = 0;
  if (delta) {
    h = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (b - g) / delta + 4;
  }
  return { h: (h * 60 + 360) % 360, s: max ? (delta / max) * 100 : 0, v: max * 100 };
}

type Hsv = ReturnType<typeof hexToHsv>;

type DraftState = { baseValue: string; baseOpacity: number; hsv: Hsv; alpha: number };

function hsvToHex(h: number, s: number, v: number) {
  const c = (v / 100) * (s / 100);
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v / 100 - c;
  const [r, g, b] =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x];
  return `#${[r, g, b]
    .map((channel) =>
      Math.round((channel + m) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")
    .toUpperCase()}`;
}

function rgba(hex: string | undefined, opacity = 100) {
  if (hex === "transparent") {
    return "transparent";
  }
  const clean = (hex || "#000000").replace("#", "").padEnd(6, "0");
  return `rgba(${Number.parseInt(clean.slice(0, 2), 16)}, ${Number.parseInt(clean.slice(2, 4), 16)}, ${Number.parseInt(clean.slice(4, 6), 16)}, ${Math.max(0, Math.min(100, opacity)) / 100})`;
}

export function ColorPicker({
  value,
  opacity = 100,
  onChange,
  size = "default",
  showValue = size !== "compact",
  showOpacity = true,
  disabled = false,
  "aria-label": ariaLabel,
  "aria-labelledby": labelledBy,
}: ColorPickerProps) {
  const [open, setOpen] = useState(false);
  const [popoverPosition, setPopoverPosition] = useState({ left: 12, top: 12 });
  const [draftState, setDraftState] = useState<DraftState | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const externalHsv = useMemo(() => hexToHsv(value === "transparent" ? "#FFFFFF" : value), [value]);
  const activeDraft =
    draftState !== null && draftState.baseValue === value && draftState.baseOpacity === opacity ? draftState : null;
  const hsv = activeDraft ? activeDraft.hsv : externalHsv;
  const alpha = activeDraft ? activeDraft.alpha : opacity;
  useEffect(() => {
    if (!open) {
      return;
    }
    const close = (event: MouseEvent) => {
      if (
        !isDomNode(event.target) ||
        (!root.current?.contains(event.target) && !popover.current?.contains(event.target))
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const update = (next: Partial<Hsv>, nextAlpha = alpha) => {
    const nextHsv = { ...hsv, ...next };
    const nextHex = hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v);
    setDraftState({ baseValue: nextHex, baseOpacity: nextAlpha, hsv: nextHsv, alpha: nextAlpha });
    onChange(nextHex, nextAlpha);
  };
  const sampleColor = async () => {
    // The DOM library does not include the optional EyeDropper API yet.
    const EyeDropperApi = (window as Window & { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } })
      .EyeDropper;
    if (!EyeDropperApi) {
      return;
    }
    try {
      const result = await new EyeDropperApi().open();
      const nextColor = result.sRGBHex.toUpperCase();
      setDraftState({ baseValue: nextColor, baseOpacity: alpha, hsv: hexToHsv(nextColor), alpha });
      onChange(nextColor, alpha);
    } catch {
      // Sampling is cancelled when the browser rejects the picker promise.
    }
  };
  const setFromPointer = (event: ReactPointerEvent<HTMLDivElement>, mode: "sv" | "hue" | "alpha") => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    if (mode === "sv") {
      update({
        s: ratio * 100,
        v: 100 - Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) * 100,
      });
    } else if (mode === "hue") {
      update({ h: ratio * 360 });
    } else {
      update({}, ratio * 100);
    }
  };
  const togglePicker = () => {
    if (!open && root.current) {
      const rect = root.current.getBoundingClientRect();
      const width = 264;
      const height = showOpacity ? 330 : 286;
      setPopoverPosition({
        left: Math.max(12, Math.min(window.innerWidth - width - 12, rect.right - width)),
        top: rect.bottom + 8 + height > window.innerHeight ? Math.max(12, rect.top - height - 8) : rect.bottom + 8,
      });
    }
    setOpen(!open);
  };
  return (
    <div className="color-picker relative min-w-0" ref={root}>
      <button
        className={`color-swatch${showValue ? " flex min-h-11 min-w-0 items-center gap-2 text-(--control-text) [&>svg]:flex-none [&>svg]:text-(--text-secondary)" : ""} ${showValue ? "px-2 py-ui-5" : size === "compact" ? "h-[26px] p-0.5" : "h-8 p-ui-3"} w-full cursor-pointer rounded-(--ui-radius) [background:var(--surface-control)] [border:1px_solid_var(--control-border)]`}
        type="button"
        aria-label={ariaLabel ?? "Open color picker"}
        aria-labelledby={labelledBy}
        disabled={disabled}
        onClick={togglePicker}
      >
        <span
          className={`block rounded-(--ui-radius) border border-(--control-border) ${showValue ? "size-8 flex-none" : "size-full"}`}
          style={{ background: rgba(value, opacity) }}
        />
        {showValue && <span className="min-w-0 flex-1 truncate text-left text-ui-10">{value.toUpperCase()}</span>}
        {showValue && <ChevronDown size={16} aria-hidden="true" />}
      </button>
      {open &&
        createPortal(
          <div
            className="color-popover fixed [z-index:1000] [width:264px] [border-radius:var(--ui-radius)] p-3 [color:var(--control-popover-text)] [box-shadow:0_16px_34px_rgb(0_0_0_/_28%)] [background:var(--control-popover-background)] [border:1px_solid_var(--control-popover-border)] dark:border-(--border-subtle)! dark:bg-(--surface-panel)! dark:text-(--text-primary)! light:border-(--border-subtle)! light:bg-(--surface-panel)! light:text-(--text-primary)!"
            ref={popover}
            style={{ left: popoverPosition.left, top: popoverPosition.top }}
          >
            <div
              className="color-surface relative [height:188px] [cursor:crosshair] overflow-hidden [border-radius:var(--ui-radius)]"
              style={{
                background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))`,
              }}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                setFromPointer(event, "sv");
              }}
              onPointerMove={(event) => {
                if (event.buttons) {
                  setFromPointer(event, "sv");
                }
              }}
            >
              <PickerHandle left={hsv.s} top={100 - hsv.v} />
            </div>
            <div className="[margin:12px_5px_10px] flex items-center gap-2.5">
              <button
                className="grid size-[22px] flex-none place-items-center rounded-(--ui-radius) p-0 text-(--control-text) hover:bg-(--surface-hover) hover:text-(--button-hover-color) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--control-border-hover)"
                type="button"
                title="Pick a color from the screen"
                aria-label="Pick a color from the screen"
                onClick={() => void sampleColor()}
              >
                <Pipette size={16} />
              </button>
              <div
                className="color-hue relative [height:18px] flex-1 [cursor:ew-resize] [border-radius:var(--ui-radius)] [background:linear-gradient(_to_right,_#ff0000_0%,_#ffff00_17%,_#00ff00_33%,_#00ffff_50%,_#0000ff_67%,_#ff00ff_83%,_#ff0000_100%_)]"
                onPointerDown={(event) => {
                  event.currentTarget.setPointerCapture(event.pointerId);
                  setFromPointer(event, "hue");
                }}
                onPointerMove={(event) => {
                  if (event.buttons) {
                    setFromPointer(event, "hue");
                  }
                }}
              >
                <PickerHandle left={hsv.h / 3.6} />
              </div>
            </div>
            {showOpacity && (
              <div
                className="color-alpha relative [margin:0_5px_13px] [height:18px] [cursor:ew-resize] overflow-hidden [border-radius:var(--ui-radius)] bg-ui-slate-290 [background-image:linear-gradient(45deg,_#555_25%,_transparent_25%),_linear-gradient(-45deg,_#555_25%,_transparent_25%),_linear-gradient(45deg,_transparent_75%,_#555_75%),_linear-gradient(-45deg,_transparent_75%,_#555_75%)] [background-size:10px_10px] [background-position:0_0,_0_5px,_5px_-5px,_-5px_0px] [&>span]:absolute [&>span]:inset-0"
                onPointerDown={(event) => {
                  event.currentTarget.setPointerCapture(event.pointerId);
                  setFromPointer(event, "alpha");
                }}
                onPointerMove={(event) => {
                  if (event.buttons) {
                    setFromPointer(event, "alpha");
                  }
                }}
              >
                <span style={{ background: rgba(hsvToHex(hsv.h, hsv.s, hsv.v), alpha) }} />
                <PickerHandle left={alpha} />
              </div>
            )}
            <div
              className={`grid items-center gap-ui-5 [&_input]:h-8 [&_input]:px-2 [&_input]:py-0 [&_input]:[font:var(--text-ui-11)_'Google_Sans',_monospace] [&_span]:text-ui-11 [&_span]:text-(--text-secondary)${showOpacity ? " [grid-template-columns:68px_1fr_54px_12px]" : " grid-cols-[68px_minmax(0,1fr)]"}`}
            >
              <Select aria-label="Color format" defaultValue="hex">
                <option value="hex">Hex</option>
              </Select>
              <Text
                aria-label="Hex color"
                value={hsvToHex(hsv.h, hsv.s, hsv.v)}
                onChange={(event) => {
                  const next = event.target.value.startsWith("#") ? event.target.value : `#${event.target.value}`;
                  if (/^#[0-9a-f]{6}$/i.test(next)) {
                    const nextHex = next.toUpperCase();
                    setDraftState({ baseValue: nextHex, baseOpacity: alpha, hsv: hexToHsv(nextHex), alpha });
                    onChange(nextHex, alpha);
                  }
                }}
              />
              {showOpacity && (
                <>
                  <Text
                    aria-label="Opacity"
                    type="number"
                    min="0"
                    max="100"
                    value={Math.round(alpha)}
                    onChange={(event) => update({}, Math.max(0, Math.min(100, +event.target.value)))}
                  />
                  <span>%</span>
                </>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

function PickerHandle({ left, top = 50 }: { left: number; top?: number }) {
  return (
    <i
      className="pointer-events-none absolute z-1 size-3.5 -translate-1/2 rounded-full border-[3px] border-white shadow-[0_1px_3px_rgb(0_0_0_/_65%)]"
      style={{ left: left + "%", top: top + "%" }}
    />
  );
}
