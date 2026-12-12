import type { Edge, Node } from "@xyflow/react";
import DOMPurify from "dompurify";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  ChevronDown,
  ChevronRight,
  Grid3X3,
  Group,
  Maximize2,
  Pipette,
  Upload,
  Waypoints,
  X,
} from "lucide-react";
import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactNode, PointerEvent as ReactPointerEvent } from "react";
import { cloneElement, isValidElement, lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from "react";
import { z } from "zod";

import { Button } from "../../components/ui/Button";
import { Checkbox } from "../../components/ui/Checkbox";
import { Segmented } from "../../components/ui/Segmented";
import { Select } from "../../components/ui/Select";
import { Slider } from "../../components/ui/Slider";
import { Text } from "../../components/ui/Text";
import { Textarea } from "../../components/ui/Textarea";
import { isDomNode } from "../../lib/dom";
import { isError } from "../../lib/validation";
import { layerShapeIcons } from "../diagram/diagramShapes";
import {
  connectionPointCount,
  connectionPointOptions,
  isOption,
  themes,
  useInitialFocus,
} from "../diagram/editorModel";
import type { EdgeData, NodeData, Theme } from "../diagram/types";
import { useRenderedTheme } from "../themes/renderedColors";
import { FontPicker } from "./FontPicker";
import type { StoreIcon } from "./iconStore";
import { iconCategories, iconManifest, inferIconCategory } from "./iconStore";

const cleanLabel = (value?: string) =>
  (value ?? "")
    .replaceAll(/<[^>]+>/g, "")
    .replaceAll(/\s+/g, " ")
    .trim();

const MonacoEditor = lazy(() => import("@monaco-editor/react"));

export function Field({ label, children }: { label: string; children: ReactNode }) {
  const labelId = useId();
  const control = isValidElement<{ "aria-labelledby"?: string }>(children)
    ? cloneElement(children, { "aria-labelledby": labelId })
    : children;
  return (
    <div className="field grid [min-width:0] gap-1.5 [font-size:10px] [color:#788e95]">
      <span id={labelId}>{label}</span>
      {control}
    </div>
  );
}

type FontWeightOption = { label: string; value: number };

function TypographyPicker({
  fontFamily,
  onFontFamilyChange,
  size,
  onSizeChange,
  sizeLabel = "Size",
  sizeMin,
  sizeMax,
  weight,
  weightOptions,
  onWeightChange,
}: {
  fontFamily: string;
  onFontFamilyChange: (value: string) => void;
  size: number;
  onSizeChange: (value: number) => void;
  sizeLabel?: string;
  sizeMin?: number;
  sizeMax?: number;
  weight: number;
  weightOptions: ReadonlyArray<FontWeightOption>;
  onWeightChange: (value: number) => void;
}) {
  return (
    <div className="toolcraft-font-picker grid [min-width:0] gap-3.5">
      <Field label="Font family">
        <FontPicker value={fontFamily} onChange={onFontFamilyChange} />
      </Field>
      <div className="two-col grid [min-width:0] [grid-template-columns:1fr_1fr] [gap:9px]">
        <Field label={sizeLabel}>
          <Text
            type="number"
            {...(sizeMin === undefined ? {} : { min: sizeMin })}
            {...(sizeMax === undefined ? {} : { max: sizeMax })}
            value={size}
            onChange={(event) => onSizeChange(+event.target.value)}
          />
        </Field>
        <Field label="Weight">
          <Select value={weight} onChange={(event) => onWeightChange(+event.target.value)}>
            {weightOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </div>
  );
}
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
    h = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  }
  return { h: (h * 60 + 360) % 360, s: max ? (delta / max) * 100 : 0, v: max * 100 };
}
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
  showValue = false,
  "aria-labelledby": labelledBy,
}: {
  value: string;
  opacity?: number;
  onChange: (color: string, opacity: number) => void;
  showValue?: boolean;
  "aria-labelledby"?: string;
}) {
  const [open, setOpen] = useState(false);
  const [popoverPosition, setPopoverPosition] = useState({ left: 12, top: 12 });
  const [hsv, setHsv] = useState(() => hexToHsv(value === "transparent" ? "#FFFFFF" : value));
  const [alpha, setAlpha] = useState(opacity);
  const root = useRef<HTMLDivElement>(null);
  const [previousColor, setPreviousColor] = useState({ value, opacity });
  if (previousColor.value !== value || previousColor.opacity !== opacity) {
    setPreviousColor({ value, opacity });
    setHsv(hexToHsv(value === "transparent" ? "#FFFFFF" : value));
    setAlpha(opacity);
  }
  useEffect(() => {
    if (!open) {
      return;
    }
    const close = (event: MouseEvent) => {
      if (!isDomNode(event.target) || !root.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const update = (next: Partial<typeof hsv>, nextAlpha = alpha) => {
    const nextHsv = { ...hsv, ...next };
    setHsv(nextHsv);
    setAlpha(nextAlpha);
    onChange(hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v), nextAlpha);
  };
  const sampleColor = async () => {
    const EyeDropperApi = (window as Window & { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } })
      .EyeDropper;
    if (!EyeDropperApi) {
      return;
    }
    try {
      const result = await new EyeDropperApi().open();
      const nextColor = result.sRGBHex.toUpperCase();
      setHsv(hexToHsv(nextColor));
      onChange(nextColor, alpha);
    } catch {
      // Sampling is cancelled when the browser rejects the picker promise.
    }
  };
  const setFromPointer = (event: ReactPointerEvent<HTMLDivElement>, mode: "sv" | "hue" | "alpha") => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    if (mode === "sv") {
      update({ s: ratio * 100, v: 100 - Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) * 100 });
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
      const height = 330;
      setPopoverPosition({
        left: Math.max(12, Math.min(window.innerWidth - width - 12, rect.right - width)),
        top: rect.bottom + 8 + height > window.innerHeight ? Math.max(12, rect.top - height - 8) : rect.bottom + 8,
      });
    }
    setOpen(!open);
  };
  return (
    <div className="color-picker relative" ref={root}>
      <Button
        variant="bare"
        className={`color-swatch${showValue ? " color-swatch-with-value" : ""} [height:32px] [width:100%] cursor-pointer [border-radius:3px] [padding:3px] [background:#fbfdfd] [border:1px_solid_#d5e1e3]`}
        type="button"
        aria-label="Open color picker"
        aria-labelledby={labelledBy}
        onClick={togglePicker}
      >
        <span className="color-swatch-color" style={{ background: rgba(value, opacity) }} />
        {showValue && <span className="color-swatch-value">{value.toUpperCase()}</span>}
        {showValue && <ChevronDown size={16} aria-hidden="true" />}
      </Button>
      {open && (
        <div
          className="color-popover fixed [z-index:1000] [width:264px] [border-radius:var(--control-radius)] p-3 [color:var(--control-popover-text)] [box-shadow:0_16px_34px_rgb(0_0_0_/_28%)] [background:var(--control-popover-background)] [border:1px_solid_var(--control-popover-border)]"
          style={{ left: popoverPosition.left, top: popoverPosition.top }}
        >
          <div
            className="color-surface relative [height:188px] [cursor:crosshair] overflow-hidden [border-radius:5px]"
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
            <span
              className="color-picker-handle [pointer-events:none] absolute [z-index:1] [height:14px] [width:14px] [transform:translate(-50%,_-50%)] [border-radius:50%] [box-shadow:0_1px_3px_rgb(0_0_0_/_65%)] [border:3px_solid_#fff]"
              style={{ left: `${hsv.s}%`, top: `${100 - hsv.v}%` }}
            />
          </div>
          <div className="color-control-row [margin:12px_5px_10px] flex items-center gap-2.5">
            <Button
              variant="bare"
              className="color-eyedropper grid [height:22px] [width:22px] [flex:0_0_auto] [place-items:center] rounded [padding:0] [color:#e7e7e7] hover:[color:#fff] hover:[background:#454545] focus-visible:[outline:2px_solid_#76c8d4] focus-visible:[outline-offset:2px]"
              type="button"
              title="Pick a color from the screen"
              aria-label="Pick a color from the screen"
              onClick={() => void sampleColor()}
            >
              <Pipette size={16} />
            </Button>
            <div
              className="color-hue relative [height:18px] flex-1 [cursor:ew-resize] [border-radius:10px] [background:linear-gradient(_to_right,_#ff0000_0%,_#ffff00_17%,_#00ff00_33%,_#00ffff_50%,_#0000ff_67%,_#ff00ff_83%,_#ff0000_100%_)]"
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
              <span
                className="color-picker-handle [pointer-events:none] absolute [z-index:1] [height:14px] [width:14px] [transform:translate(-50%,_-50%)] [border-radius:50%] [box-shadow:0_1px_3px_rgb(0_0_0_/_65%)] [border:3px_solid_#fff]"
                style={{ left: `${hsv.h / 3.6}%` }}
              />
            </div>
          </div>
          <div
            className="color-alpha relative [margin:0_5px_13px] [height:18px] [cursor:ew-resize] overflow-hidden [border-radius:10px] [background-color:#4a4a4a] [background-image:linear-gradient(45deg,_#555_25%,_transparent_25%),_linear-gradient(-45deg,_#555_25%,_transparent_25%),_linear-gradient(45deg,_transparent_75%,_#555_75%),_linear-gradient(-45deg,_transparent_75%,_#555_75%)] [background-size:10px_10px] [background-position:0_0,_0_5px,_5px_-5px,_-5px_0px]"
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
            <i
              className="color-picker-handle [pointer-events:none] absolute [z-index:1] [height:14px] [width:14px] [transform:translate(-50%,_-50%)] [border-radius:50%] [box-shadow:0_1px_3px_rgb(0_0_0_/_65%)] [border:3px_solid_#fff]"
              style={{ left: `${alpha}%` }}
            />
          </div>
          <div className="color-value-row grid [grid-template-columns:68px_1fr_54px_12px] items-center [gap:5px]">
            <Select aria-label="Color format" defaultValue="hex">
              <option value="hex">Hex</option>
            </Select>
            <Text
              aria-label="Hex color"
              value={hsvToHex(hsv.h, hsv.s, hsv.v)}
              onChange={(event) => {
                const next = event.target.value.startsWith("#") ? event.target.value : `#${event.target.value}`;
                if (/^#[0-9a-f]{6}$/i.test(next)) {
                  setHsv(hexToHsv(next));
                  onChange(next.toUpperCase(), alpha);
                }
              }}
            />
            <Text
              aria-label="Opacity"
              type="number"
              min="0"
              max="100"
              value={Math.round(alpha)}
              onChange={(event) => update({}, Math.max(0, Math.min(100, +event.target.value)))}
            />
            <span>%</span>
          </div>
        </div>
      )}
    </div>
  );
}
const gradientPattern = /^linear-gradient\((\d+(?:\.\d+)?)deg,\s*(#[\da-f]{6})\s+0%,\s*(#[\da-f]{6})\s+100%\)$/i;

function gradientValues(value: string): { angle: number; end: string; start: string } | null {
  const match = gradientPattern.exec(value);
  if (!match) {
    return null;
  }
  const [, angle, start, end] = match;
  if (!angle || !start || !end) {
    return null;
  }
  return { angle: Number(angle), end, start };
}

function makeGradient(angle: number, start: string, end: string): string {
  return `linear-gradient(${angle}deg, ${start.toUpperCase()} 0%, ${end.toUpperCase()} 100%)`;
}

export function ColorGradientPicker({
  value,
  opacity = 100,
  onChange,
}: {
  value: string;
  opacity?: number;
  onChange: (color: string, opacity: number) => void;
}) {
  const gradient = gradientValues(value);
  const [angle, setAngle] = useState(gradient?.angle ?? 90);
  const [end, setEnd] = useState(gradient?.end ?? "#4285A5");
  const angleControlId = useId();
  const angleValue = gradient?.angle ?? angle;
  const start = gradient?.start ?? (value === "transparent" ? "#FFFFFF" : value);
  const endColor = gradient?.end ?? end;
  const isGradient = gradient !== null;

  const updateGradient = (nextAngle: number, nextStart: string, nextEnd: string) => {
    setAngle(nextAngle);
    setEnd(nextEnd);
    onChange(makeGradient(nextAngle, nextStart, nextEnd), opacity);
  };

  return (
    <div className="color-gradient-picker grid gap-2">
      <Segmented
        label="Color or gradient"
        className="segmented flex overflow-hidden [border-radius:var(--control-radius)] [border:1px_solid_#d5e1e3]"
      >
        <Button
          variant="bare"
          type="button"
          className={`color-gradient-choice${!isGradient ? " active" : ""}`}
          aria-pressed={!isGradient}
          onClick={() => onChange(start, opacity)}
        >
          Color
        </Button>
        <Button
          variant="bare"
          type="button"
          className={`color-gradient-choice${isGradient ? " active" : ""}`}
          aria-pressed={isGradient}
          onClick={() => updateGradient(angleValue, start, endColor)}
        >
          Gradient
        </Button>
      </Segmented>
      {isGradient ? (
        <>
          <div
            className="color-gradient-preview"
            style={{ background: makeGradient(gradient.angle, gradient.start, gradient.end) }}
            aria-hidden="true"
          />
          <div className="color-gradient-stops grid [grid-template-columns:repeat(2,_minmax(0,_1fr))] gap-2">
            <Field label="Start color">
              <ColorPicker
                value={gradient.start}
                showValue
                onChange={(color) => updateGradient(gradient.angle, color, gradient.end)}
              />
            </Field>
            <Field label="End color">
              <ColorPicker
                value={gradient.end}
                showValue
                onChange={(color) => updateGradient(gradient.angle, gradient.start, color)}
              />
            </Field>
          </div>
          <div className="color-gradient-angle">
            <label htmlFor={angleControlId}>Angle</label>
            <Slider
              id={angleControlId}
              min="0"
              max="360"
              step="1"
              value={gradient.angle}
              onChange={(event) => updateGradient(Number(event.target.value), gradient.start, gradient.end)}
            />
            <div className="color-gradient-angle-value">
              <Text
                aria-label="Gradient angle"
                type="number"
                min="0"
                max="360"
                value={gradient.angle}
                onChange={(event) =>
                  updateGradient(Math.max(0, Math.min(360, Number(event.target.value))), gradient.start, gradient.end)
                }
              />
              <span aria-hidden="true">°</span>
            </div>
          </div>
        </>
      ) : (
        <ColorPicker value={value} opacity={opacity} onChange={onChange} />
      )}
    </div>
  );
}
type ImageAssetKey = "imageAssetId" | "imageAssetName" | "imageAssetSource";
const imageAssetKeys: ReadonlyArray<ImageAssetKey> = ["imageAssetId", "imageAssetName", "imageAssetSource"];
export type NodeUpdate = (
  patch: Partial<NodeData> & { style?: CSSProperties },
  clear?: ReadonlyArray<ImageAssetKey>,
) => void;
function ExpandedContentModal({
  value,
  html,
  onChange,
  onClose,
  onApply,
}: {
  value: string;
  html: boolean;
  onChange: (value: string) => void;
  onClose: () => void;
  onApply: () => void;
}) {
  const renderedTheme = useRenderedTheme();
  const titleId = useId();
  const backdropRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);
  useEffect(() => {
    const backdrop = backdropRef.current;
    if (!backdrop) {
      return;
    }
    const handleMouseDown = (event: MouseEvent) => {
      if (event.target === backdrop) {
        onClose();
      }
    };
    backdrop.addEventListener("mousedown", handleMouseDown);
    return () => backdrop.removeEventListener("mousedown", handleMouseDown);
  }, [onClose]);
  useEffect(() => {
    if (!html) {
      textareaRef.current?.focus();
    }
  }, [html]);
  return (
    <div
      ref={backdropRef}
      className="code-fullscreen-backdrop fixed [inset:0] [z-index:300] grid [place-items:center] p-6 [background:rgb(18_39_46_/_48%)]"
    >
      <section
        className="code-fullscreen content-expand-modal flex [height:min(760px,_88vh)] [height:min(860px,_94vh)] [min-height:0] [width:min(1180px,_100%)] flex-col overflow-hidden rounded-lg [box-shadow:0_24px_80px_rgb(15_48_58_/_28%)] [background:#fff] [border:1px_solid_#d7e3e5]"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="content-expand-head flex items-start justify-between gap-4 [padding:18px_22px_14px] [border-bottom:1px_solid_#dce7e8]">
          <div>
            <span className="eyebrow">Expanded editor</span>
            <h2 id={titleId}>{html ? "HTML source" : "Text content"}</h2>
          </div>
          <Button
            variant="bare"
            type="button"
            className="quiet code-action-button p-0.5 [color:#9aa8ac]"
            onClick={onClose}
          >
            <X size={16} /> Close
          </Button>
        </header>
        <div className="content-expand-editor [min-height:0] flex-1 overflow-hidden [background:#f8fbfb]">
          {html ? (
            <Suspense
              fallback={
                <div className="content-expand-loading grid [height:100%] [place-items:center] [font-size:13px] [color:#6c858c]">
                  Loading code editor…
                </div>
              }
            >
              <MonacoEditor
                height="100%"
                language="html"
                theme={renderedTheme === "dark" ? "vs-dark" : "light"}
                value={value}
                onChange={(nextValue) => onChange(nextValue ?? "")}
                options={{
                  automaticLayout: true,
                  minimap: { enabled: false },
                  fontSize: 14,
                  lineNumbers: "on",
                  glyphMargin: false,
                  folding: true,
                  wordWrap: "on",
                  scrollBeyondLastLine: false,
                  padding: { top: 14, bottom: 14 },
                }}
              />
            </Suspense>
          ) : (
            <Textarea
              ref={textareaRef}
              className="content-expand-textarea"
              value={value}
              onChange={(event) => onChange(event.target.value)}
              aria-label="Expanded text content"
            />
          )}
        </div>
        <footer className="code-fullscreen-actions flex justify-end gap-2 [padding:12px_22px] [border-top:1px_solid_#dce7e8]">
          <Button variant="bare" type="button" className="code-action-button" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="bare" type="button" className="primary code-action-button" onClick={onApply}>
            Apply content
          </Button>
        </footer>
      </section>
    </div>
  );
}
export function TextPanel({ data, update }: { data: NodeData; update: NodeUpdate }) {
  const [html, setHtml] = useState(data.html);
  const [storeOpen, setStoreOpen] = useState(false);
  const [expandedOpen, setExpandedOpen] = useState(false);
  const [expandedDraft, setExpandedDraft] = useState("");
  const [uploadError, setUploadError] = useState("");
  const uploadInput = useRef<HTMLInputElement>(null);
  const uploadImage = async (file: File) => {
    setUploadError("");
    const validType =
      ["image/svg+xml", "image/png", "image/jpeg", "image/webp"].includes(file.type) ||
      /\.(svg|png|jpe?g|webp)$/i.test(file.name);
    if (!validType) {
      setUploadError("Use an SVG, PNG, JPG, or WebP image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setUploadError("Images must be smaller than 5 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      if (file.type === "image/svg+xml" || /\.svg$/i.test(file.name)) {
        const rawSvg = result.replace(/^data:image\/svg\+xml(?:;charset=[^;,]+)?;base64,/, "");
        const svgText =
          result.startsWith("data:") && result.includes("base64,")
            ? atob(rawSvg)
            : result.replace(/^data:image\/svg\+xml(?:;charset=[^;,]+)?,/, "");
        const safeSvg = DOMPurify.sanitize(svgText, { USE_PROFILES: { svg: true, svgFilters: true } });
        if (!/<svg[\s>]/i.test(safeSvg)) {
          setUploadError("That SVG could not be validated.");
          return;
        }
        update(
          {
            imageUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(safeSvg)}`,
            imageSource: "upload",
            imageAssetId: `upload:${file.name}:${file.size}:${file.lastModified}`,
            imageAssetName: file.name,
          },
          ["imageAssetSource"],
        );
      } else {
        update(
          {
            imageUrl: result,
            imageSource: "upload",
            imageAssetId: `upload:${file.name}:${file.size}:${file.lastModified}`,
            imageAssetName: file.name,
          },
          ["imageAssetSource"],
        );
      }
    };
    reader.onerror = () => setUploadError("The image could not be read.");
    reader.readAsDataURL(file);
  };
  return (
    <div className="inspector-content grid [min-width:0] [scrollbar-width:none] gap-3.5 [overflow-x:hidden] [overflow-y:auto] pb-2.5">
      <div className="section-label">Content format</div>
      <Segmented
        label="Content format"
        className="segmented flex overflow-hidden [border-radius:var(--control-radius)] [border:1px_solid_#d5e1e3]"
      >
        <Button
          variant="bare"
          type="button"
          className={!html ? "active" : ""}
          onClick={() => {
            setHtml(false);
            update(data.kind === "line" ? { html: false, lineLabelHtml: false } : { html: false });
          }}
        >
          Text
        </Button>
        <Button
          variant="bare"
          type="button"
          className={html ? "active" : ""}
          onClick={() => {
            setHtml(true);
            update(data.kind === "line" ? { html: true, lineLabelHtml: true } : { html: true });
          }}
        >
          HTML source
        </Button>
      </Segmented>
      {data.kind === "image" && (
        <>
          <Field label="Image URL">
            <Text
              type="url"
              value={data.imageSource === "upload" || data.imageSource === "store" ? "" : (data.imageUrl ?? "")}
              placeholder="https://example.com/image.png"
              onChange={(event) => update({ imageUrl: event.target.value, imageSource: "url" }, imageAssetKeys)}
            />
          </Field>
          <div className="image-source-actions grid [min-width:0] [grid-template-columns:minmax(0,_1fr)_minmax(0,_1fr)] [gap:7px]">
            <label className="image-source-button inline-flex [min-height:32px] [min-width:0] cursor-pointer items-center justify-center gap-1.5 overflow-hidden [border-radius:3px] [padding:7px_6px] text-center [font-size:10px] [line-height:1.2] font-bold [color:#17677a] [background:#edf7f8] [border:1px_solid_#b9dce1] hover:[background:#dff1f3]">
              <Upload size={14} /> Upload Image
              <input
                ref={uploadInput}
                type="file"
                accept="image/svg+xml,image/png,image/jpeg,image/webp"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) {
                    void uploadImage(file);
                  }
                  event.currentTarget.value = "";
                }}
              />
            </label>
            <Button
              variant="bare"
              type="button"
              className="image-source-button inline-flex [min-height:32px] [min-width:0] cursor-pointer items-center justify-center gap-1.5 overflow-hidden [border-radius:3px] [padding:7px_6px] text-center [font-size:10px] [line-height:1.2] font-bold [color:#17677a] [background:#edf7f8] [border:1px_solid_#b9dce1] hover:[background:#dff1f3]"
              onClick={() => setStoreOpen(true)}
            >
              <Grid3X3 size={14} /> Browse from Store
            </Button>
          </div>
          {data.imageUrl && (
            <div className="image-source-preview flex [min-width:0] items-center gap-2 [border-radius:3px] [padding:7px] [background:#f7fafb] [border:1px_solid_#dce7e8]">
              <img src={data.imageUrl} alt={data.imageAssetName ?? "Selected image"} />
              <span>{data.imageAssetName ?? (data.imageSource === "store" ? "Store icon" : "Remote image")}</span>
              <Button
                variant="bare"
                type="button"
                onClick={() => update({ imageUrl: "", imageSource: "url" }, imageAssetKeys)}
              >
                Remove
              </Button>
            </div>
          )}
          {uploadError && (
            <p className="image-source-error [margin:-7px_0_0] [font-size:10px] [color:#b34d4d]">{uploadError}</p>
          )}
          {storeOpen && (
            <IconStoreModal
              {...(data.imageAssetId === undefined ? {} : { selectedId: data.imageAssetId })}
              onClose={() => setStoreOpen(false)}
              onSelect={(icon) => {
                update({
                  imageUrl: icon.url,
                  imageSource: "store",
                  imageAssetId: icon.id,
                  imageAssetName: icon.name,
                  imageAssetSource: icon.source,
                });
                setStoreOpen(false);
              }}
            />
          )}
          <div className="two-col grid [min-width:0] [grid-template-columns:1fr_1fr] [gap:9px]">
            <Field label="Image position">
              <Select
                value={data.imagePosition ?? "left"}
                onChange={(event) => {
                  const imagePosition = event.target.value;
                  if (isOption(imagePosition, "left", "right", "top", "bottom", "center")) {
                    update({ imagePosition });
                  }
                }}
              >
                <option value="left">Left</option>
                <option value="right">Right</option>
                <option value="top">Top</option>
                <option value="bottom">Bottom</option>
                <option value="center">Center</option>
              </Select>
            </Field>
            <Field label="Image fit">
              <Select
                value={data.imageFit ?? "contain"}
                onChange={(event) => {
                  const imageFit = event.target.value;
                  if (isOption(imageFit, "contain", "cover", "fill")) {
                    update({ imageFit });
                  }
                }}
              >
                <option value="contain">Contain</option>
                <option value="cover">Cover</option>
                <option value="fill">Stretch</option>
              </Select>
            </Field>
          </div>
          <div className="two-col grid [min-width:0] [grid-template-columns:1fr_1fr] [gap:9px]">
            <Field label="Image size">
              <Slider
                min="15"
                max="75"
                value={data.imageSize ?? 42}
                onChange={(event) => update({ imageSize: +event.target.value })}
              />
              <b>{data.imageSize ?? 42}%</b>
            </Field>
            <Field label="Image opacity">
              <Slider
                min="0"
                max="100"
                value={data.imageOpacity ?? 100}
                onChange={(event) => update({ imageOpacity: +event.target.value })}
              />
              <b>{data.imageOpacity ?? 100}%</b>
            </Field>
          </div>
          <Field label="Image corner radius">
            <Text
              type="number"
              min="0"
              max="48"
              value={data.imageRadius ?? 4}
              onChange={(event) => update({ imageRadius: Math.max(0, +event.target.value) })}
            />
          </Field>
        </>
      )}
      <div className="section-label">Content</div>
      <Field label="Content">
        <Textarea value={data.label} onChange={(e) => update({ label: e.target.value })} rows={6} />
      </Field>
      <Button
        variant="bare"
        type="button"
        className="content-expand-button inline-flex [min-height:32px] [width:100%] cursor-pointer items-center justify-center gap-1.5 [border-radius:var(--control-radius)] [padding:7px_10px] [font-size:11px] font-semibold [color:#176b7d] [background:#f1f9fa] [border:1px_solid_#c4dfe2] hover:[border-color:#7db8c2] hover:[background:#e4f2f3] active:[transform:translateY(0.5px)]"
        onClick={() => {
          setExpandedDraft(data.label);
          setExpandedOpen(true);
        }}
      >
        <Maximize2 size={14} /> Expand editor
      </Button>
      <p className="helper [margin:-5px_0_0] [font-size:10px] [line-height:1.55] [color:#91a0a4]">
        HTML is sanitized with DOMPurify. Use &lt;strong&gt;, &lt;em&gt;, &lt;u&gt;, &lt;p&gt;, lists, links and line
        breaks.
      </p>
      {expandedOpen && (
        <ExpandedContentModal
          value={expandedDraft}
          html={html}
          onChange={setExpandedDraft}
          onClose={() => setExpandedOpen(false)}
          onApply={() => {
            update({ label: expandedDraft });
            setExpandedOpen(false);
          }}
        />
      )}
      <div className="section-label">Typography</div>
      <TypographyPicker
        fontFamily={data.fontFamily}
        onFontFamilyChange={(fontFamily) => update({ fontFamily })}
        size={data.fontSize}
        onSizeChange={(fontSize) => update({ fontSize })}
        weight={data.fontWeight}
        weightOptions={[
          { value: 400, label: "Regular" },
          { value: 600, label: "Semibold" },
          { value: 700, label: "Bold" },
        ]}
        onWeightChange={(fontWeight) => update({ fontWeight })}
      />
      <div className="section-label">Alignment</div>
      <Segmented label="Horizontal alignment" className="segmented align-row flex overflow-hidden [width:100%]">
        <Button
          variant="bare"
          type="button"
          className={data.align === "left" ? "active" : ""}
          onClick={() => update({ align: "left" })}
          aria-label="Align left"
        >
          <AlignLeft size={16} />
        </Button>
        <Button
          variant="bare"
          type="button"
          className={data.align === "center" ? "active" : ""}
          onClick={() => update({ align: "center" })}
          aria-label="Align center"
        >
          <AlignCenter size={16} />
        </Button>
        <Button
          variant="bare"
          type="button"
          className={data.align === "right" ? "active" : ""}
          onClick={() => update({ align: "right" })}
          aria-label="Align right"
        >
          <AlignRight size={16} />
        </Button>
      </Segmented>
      <Segmented label="Vertical alignment" className="segmented align-row flex overflow-hidden [width:100%]">
        <Button
          variant="bare"
          type="button"
          className={data.vertical === "top" ? "active" : ""}
          onClick={() => update({ vertical: "top" })}
          aria-label="Align top"
        >
          <AlignVerticalJustifyStart size={16} />
        </Button>
        <Button
          variant="bare"
          type="button"
          className={data.vertical === "center" ? "active" : ""}
          onClick={() => update({ vertical: "center" })}
          aria-label="Align middle"
        >
          <AlignVerticalJustifyCenter size={16} />
        </Button>
        <Button
          variant="bare"
          type="button"
          className={data.vertical === "bottom" ? "active" : ""}
          onClick={() => update({ vertical: "bottom" })}
          aria-label="Align bottom"
        >
          <AlignVerticalJustifyEnd size={16} />
        </Button>
      </Segmented>
    </div>
  );
}
export function IconStoreCard({
  icon,
  selected,
  svg,
  failed,
  onSelect,
}: {
  icon: StoreIcon;
  selected: boolean;
  svg?: string;
  failed?: boolean;
  onSelect: (icon: StoreIcon) => void;
}) {
  return (
    <Button
      variant="bare"
      type="button"
      className={`icon-store-card flex [min-width:0] flex-col items-start [gap:5px] rounded p-2.5 text-left [border:1px_solid_#e0eaec] hover:[border-color:#72b7c2] hover:[box-shadow:0_0_0_1px_#b9dce1] hover:[background:#f1f9fa] ${selected ? "selected" : ""}`}
      onClick={() => onSelect(icon)}
    >
      <span className="icon-store-preview grid [height:58px] [width:100%] [place-items:center] [border-radius:3px] [background:#fbfdfd] [border:1px_solid_#edf2f3]">
        {failed ? (
          <b>{icon.name.slice(0, 2).toUpperCase()}</b>
        ) : svg ? (
          <img src={svg} alt="" />
        ) : (
          <span className="icon-store-loading [height:22px] [width:22px] [animation:icon-store-spin_0.7s_linear_infinite] [border-radius:50%] [border-top-color:#2d8798] [border:2px_solid_#d8e7e9]" />
        )}
      </span>
      <strong>{icon.name}</strong>
      <small>{icon.category}</small>
    </Button>
  );
}
export function IconStoreModal({
  selectedId,
  onClose,
  onSelect,
}: {
  selectedId?: string;
  onClose: () => void;
  onSelect: (icon: StoreIcon) => void;
}) {
  const searchInputRef = useInitialFocus<HTMLInputElement>();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [visibleCount, setVisibleCount] = useState(24);
  const [remoteIcons, setRemoteIcons] = useState<Array<StoreIcon>>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState("");
  const [assetSvgs, setAssetSvgs] = useState<Record<string, string>>({});
  const [assetFailures, setAssetFailures] = useState<Array<string>>([]);
  const [previousQuery, setPreviousQuery] = useState(query);
  if (previousQuery !== query) {
    setPreviousQuery(query);
    if (query.trim().length < 2) {
      setRemoteIcons([]);
      setRemoteError("");
      setRemoteLoading(false);
    }
  }
  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setRemoteLoading(true);
      setRemoteError("");
      fetch(`https://api.iconify.design/search?query=${encodeURIComponent(term)}&limit=64`, {
        signal: controller.signal,
      })
        .then(async (response) => {
          if (!response.ok) {
            throw new Error("Icon search failed");
          }
          return z.object({ icons: z.array(z.string()).optional() }).parse(await response.json());
        })
        .then((result) =>
          setRemoteIcons(
            (result.icons ?? []).map((id) => {
              const separator = id.indexOf(":");
              const prefix = separator > 0 ? id.slice(0, separator) : "iconify";
              const name = separator > 0 ? id.slice(separator + 1) : id;
              return {
                id: `iconify:${id}`,
                name: name
                  .split("-")
                  .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
                  .join(" "),
                category: inferIconCategory(id),
                aliases: [term],
                source: "iconify" as const,
                url: `https://api.iconify.design/${encodeURIComponent(prefix)}/${encodeURIComponent(name)}.svg?height=64`,
              };
            }),
          ),
        )
        .catch((error: unknown) => {
          if (!isError(error) || error.name !== "AbortError") {
            setRemoteIcons([]);
            setRemoteError("Store search is unavailable. Try again or use the curated results.");
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setRemoteLoading(false);
          }
        });
    }, 260);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const local = iconManifest.filter(
      (icon) =>
        (category === "All" || icon.category === category) &&
        (!normalized ||
          [icon.name, icon.id, icon.category, ...icon.aliases].join(" ").toLowerCase().includes(normalized)),
    );
    const remote = remoteIcons.filter((icon) => category === "All" || icon.category === category);
    return [...local, ...remote].filter(
      (icon, index, all) => all.findIndex((candidate) => candidate.id === icon.id) === index,
    );
  }, [category, query, remoteIcons]);
  const visible = filtered.slice(0, visibleCount);
  useEffect(() => {
    const iconifyIcons = visible.filter((icon) => icon.source === "iconify" && !assetSvgs[icon.id]);
    const groups = new Map<string, Array<StoreIcon>>();
    iconifyIcons.forEach((icon) => {
      const parts = icon.id.slice("iconify:".length).split(":");
      const prefix = parts.shift();
      if (prefix) {
        groups.set(prefix, [...(groups.get(prefix) ?? []), icon]);
      }
    });
    if (!groups.size) {
      return;
    }
    let cancelled = false;
    Promise.all(
      [...groups.entries()].map(async ([prefix, icons]) => {
        const names = icons.map((icon) => icon.id.slice("iconify:".length).split(":").slice(1).join(":"));
        const response = await fetch(
          `https://api.iconify.design/${encodeURIComponent(prefix)}.json?icons=${names.sort().map(encodeURIComponent).join(",")}`,
        );
        if (!response.ok) {
          throw new Error("Icon collection failed");
        }
        const data = z
          .object({
            prefix: z.string().optional(),
            width: z.number().optional(),
            height: z.number().optional(),
            icons: z
              .record(
                z.string(),
                z.object({
                  body: z.string(),
                  width: z.number().optional(),
                  height: z.number().optional(),
                  left: z.number().optional(),
                  top: z.number().optional(),
                }),
              )
              .optional(),
          })
          .parse(await response.json());
        return icons.map((icon) => {
          const name = icon.id.slice("iconify:".length).split(":").slice(1).join(":");
          const item = data.icons?.[name];
          if (!item) {
            throw new Error(`Missing icon ${name}`);
          }
          const width = item.width ?? data.width ?? 24;
          const height = item.height ?? data.height ?? 24;
          const left = item.left ?? 0;
          const top = item.top ?? 0;
          const safeSvg = DOMPurify.sanitize(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${left} ${top} ${width} ${height}">${item.body}</svg>`,
            { USE_PROFILES: { svg: true, svgFilters: true } },
          );
          return [icon.id, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(safeSvg)}`] as const;
        });
      }),
    )
      .then((collections) => {
        if (!cancelled) {
          setAssetSvgs((current) => ({ ...current, ...Object.fromEntries(collections.flat()) }));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAssetFailures((current) => [...new Set([...current, ...iconifyIcons.map((icon) => icon.id)])]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [visible, assetSvgs]);
  return (
    <div className="icon-store-backdrop fixed [inset:0] [z-index:210] grid [place-items:center] p-7 [background:rgb(18_39_46_/_38%)]">
      <section
        className="icon-store flex [max-height:min(720px,_90vh)] [width:min(820px,_100%)] flex-col overflow-hidden rounded-md [box-shadow:0_22px_70px_rgb(15_48_58_/_24%)] [background:#fff] [border:1px_solid_#d7e3e5]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="icon-store-title"
      >
        <header className="icon-store-head flex justify-between gap-5 [padding:22px_24px_16px] [border-bottom:1px_solid_#e5edef]">
          <div>
            <span className="eyebrow">Asset library</span>
            <h2 id="icon-store-title">Browse from Store</h2>
            <p>Real logos loaded on demand from Simple Icons, SVG Logos, and Iconify.</p>
          </div>
          <Button variant="bare" type="button" className="quiet p-0.5 [color:#9aa8ac]" onClick={onClose} title="Close">
            <X size={17} />
          </Button>
        </header>
        <div className="icon-store-tools grid gap-3 [padding:14px_24px_10px]">
          <Text
            ref={searchInputRef}
            type="search"
            value={query}
            placeholder="Search Python, Render, PostgreSQL..."
            onChange={(event) => {
              setQuery(event.target.value);
              setVisibleCount(24);
            }}
          />
          <div className="icon-category-list flex [scrollbar-width:none] [gap:5px] [overflow-x:auto] [padding-bottom:3px]">
            {iconCategories.map((item) => (
              <Button
                variant="bare"
                type="button"
                key={item}
                className={category === item ? "active" : ""}
                onClick={() => {
                  setCategory(item);
                  setVisibleCount(24);
                }}
              >
                {item}
              </Button>
            ))}
          </div>
        </div>
        <div className="icon-store-meta">
          <span>{filtered.length} matching icons</span>
          <span>Showing {visible.length}</span>
        </div>
        {remoteLoading && (
          <div className="icon-store-status [margin:0_24px_10px] [border-radius:3px] [padding:8px_10px] [font-size:10px] [color:#17677a] [background:#edf7f8] [border:1px_solid_#c4e1e4]">
            Searching the full Iconify catalog...
          </div>
        )}
        {remoteError && (
          <div className="icon-store-status error [margin:0_24px_10px] [border-radius:3px] [padding:8px_10px] [font-size:10px] [color:#17677a] [background:#edf7f8] [border:1px_solid_#c4e1e4]">
            {remoteError}
          </div>
        )}
        {visible.length ? (
          <div className="icon-store-grid grid [grid-template-columns:repeat(auto-fill,_minmax(118px,_1fr))] gap-2 [overflow-y:auto] [padding:0_24px_18px]">
            {visible.map((icon) => {
              const svg = icon.source === "iconify" ? assetSvgs[icon.id] : icon.url;
              return (
                <IconStoreCard
                  icon={icon}
                  selected={selectedId === icon.id}
                  {...(svg === undefined ? {} : { svg })}
                  failed={assetFailures.includes(icon.id)}
                  key={icon.id}
                  onSelect={onSelect}
                />
              );
            })}
          </div>
        ) : (
          !remoteLoading && (
            <div className="icon-store-empty grid [min-height:230px] [place-items:center] gap-2 [color:#91a0a4]">
              <Grid3X3 size={22} />
              <strong>No icons found</strong>
              <span>Try another name or category.</span>
            </div>
          )
        )}
        {visible.length < filtered.length && (
          <Button
            variant="bare"
            type="button"
            className="icon-store-more [margin:0_0_18px] [align-self:center] [border-radius:3px] [padding:8px_14px] [font-size:10px] font-bold [color:#17677a] [background:#edf7f8] [border:1px_solid_#b9dce1]"
            onClick={() => setVisibleCount((count) => count + 24)}
          >
            Load more icons
          </Button>
        )}
      </section>
    </div>
  );
}
export function AppearancePanel({
  data,
  update,
  arrange,
}: {
  data: NodeData;
  update: NodeUpdate;
  arrange: () => void;
}) {
  const hasFillGradient = data.kind !== "text" && gradientValues(data.fill) !== null;

  return (
    <div className="inspector-content grid [min-width:0] [scrollbar-width:none] gap-3.5 [overflow-x:hidden] [overflow-y:auto] pb-2.5">
      <div className="section-label">Colors</div>
      <div
        className={`color-row grid [min-width:0] [gap:9px]${hasFillGradient ? " color-row-gradient" : " color-row-solid"}`}
      >
        {data.kind !== "text" && (
          <Field label="Fill">
            <ColorGradientPicker
              value={data.fill}
              {...(data.fillOpacity === undefined ? {} : { opacity: data.fillOpacity })}
              onChange={(color, opacity) => update({ fill: color, fillOpacity: opacity })}
            />
          </Field>
        )}
        <Field label="Border">
          <ColorPicker
            value={data.border}
            {...(data.borderOpacity === undefined ? {} : { opacity: data.borderOpacity })}
            onChange={(color, opacity) => update({ border: color, borderOpacity: opacity })}
          />
        </Field>
        <Field label="Text">
          <ColorPicker
            value={data.textColor}
            {...(data.textOpacity === undefined ? {} : { opacity: data.textOpacity })}
            onChange={(color, opacity) => update({ textColor: color, textOpacity: opacity })}
          />
        </Field>
        {data.kind === "line" && (
          <Field label="Line color">
            <ColorPicker value={data.lineStroke ?? "#27576B"} onChange={(color) => update({ lineStroke: color })} />
          </Field>
        )}
      </div>
      <div className="section-label">Dimensions</div>
      <div className="two-col grid [min-width:0] [grid-template-columns:1fr_1fr] [gap:9px]">
        <Field label="Width">
          <Text
            type="number"
            value={data.width ?? 170}
            onChange={(e) =>
              update({
                width: +e.target.value,
                style: { width: +e.target.value },
              })
            }
          />
        </Field>
        <Field label="Height">
          <Text
            type="number"
            value={data.height ?? 76}
            onChange={(e) =>
              update({
                height: +e.target.value,
                style: { height: +e.target.value },
              })
            }
          />
        </Field>
      </div>
      <div className="section-label">Border and stroke</div>
      <Field label="Border width">
        <Slider
          min="0"
          max="5"
          step=".5"
          value={data.borderWidth}
          onChange={(e) => update({ borderWidth: +e.target.value })}
        />
        <b>{data.borderWidth}px</b>
      </Field>
      {data.kind === "line" && (
        <Field label="Line thickness">
          <Slider
            min=".5"
            max="8"
            step=".5"
            value={data.lineWidth ?? 1.5}
            onChange={(event) => update({ lineWidth: +event.target.value })}
          />
          <b>{data.lineWidth ?? 1.5}px</b>
        </Field>
      )}
      {data.kind === "line" && (
        <Field label="Line stroke">
          <Select
            value={data.lineDashed ? "dashed" : "solid"}
            onChange={(event) => update({ lineDashed: event.target.value === "dashed" })}
          >
            <option value="solid">Solid</option>
            <option value="dashed">Dashed</option>
          </Select>
        </Field>
      )}
      {data.kind === "line" && data.lineDashed && (
        <div className="two-col grid [min-width:0] [grid-template-columns:1fr_1fr] [gap:9px]">
          <Field label="Dash length">
            <Text
              type="number"
              min="1"
              value={data.lineDash ?? 6}
              onChange={(event) => update({ lineDash: Math.max(1, +event.target.value) })}
            />
          </Field>
          <Field label="Gap">
            <Text
              type="number"
              min="1"
              value={data.lineGap ?? 5}
              onChange={(event) => update({ lineGap: Math.max(1, +event.target.value) })}
            />
          </Field>
        </div>
      )}
      <div className="two-col grid [min-width:0] [grid-template-columns:1fr_1fr] [gap:9px]">
        <Field label="Border style">
          <Select
            value={data.borderStyle}
            onChange={(e) => update({ borderStyle: z.enum(["solid", "dashed"]).parse(e.target.value) })}
          >
            <option>solid</option>
            <option>dashed</option>
          </Select>
        </Field>
        {data.kind === "container" && data.borderStyle === "dashed" && (
          <>
            <Field label="Dash length">
              <Text
                type="number"
                min="1"
                value={data.dashLength ?? 8}
                onChange={(e) => update({ dashLength: Math.max(1, +e.target.value) })}
              />
            </Field>
            <Field label="Dash gap">
              <Text
                type="number"
                min="1"
                value={data.dashGap ?? 5}
                onChange={(e) => update({ dashGap: Math.max(1, +e.target.value) })}
              />
            </Field>
          </>
        )}
      </div>
      <div className="section-label">Padding and radius</div>
      <Field label="Radius">
        <Text type="number" value={data.radius} onChange={(e) => update({ radius: +e.target.value })} />
      </Field>
      <Field label="Inner padding">
        <Slider min="0" max="32" value={data.padding} onChange={(e) => update({ padding: +e.target.value })} />
        <b>{data.padding}px</b>
      </Field>
      {data.kind !== "line" && data.kind !== "text" && (
        <>
          <div className="section-label">Connections</div>
          <Segmented
            label="Connection points"
            className="segmented flex overflow-hidden [border-radius:var(--control-radius)] [border:1px_solid_#d5e1e3]"
          >
            {connectionPointOptions.map((count) => (
              <Button
                variant="bare"
                type="button"
                key={count}
                className={connectionPointCount(data.connectionPoints) === count ? "active" : ""}
                title={`${count} connection points`}
                onClick={() => update({ connectionPoints: count })}
              >
                {count}
              </Button>
            ))}
          </Segmented>
          <p className="helper [margin:-5px_0_0] [font-size:10px] [line-height:1.55] [color:#91a0a4]">
            Connection dots are spaced evenly around the shape. Existing connectors snap to the nearest dot.
          </p>
        </>
      )}
      {data.kind === "container" && (
        <>
          <div className="section-label">Flow</div>
          <Segmented
            label="Container flow"
            className="segmented flex overflow-hidden [border-radius:var(--control-radius)] [border:1px_solid_#d5e1e3]"
          >
            <Button
              variant="bare"
              type="button"
              className={(data.layout ?? "grid") === "free" ? "active" : ""}
              onClick={() => update({ layout: "free" })}
            >
              Free
            </Button>
            <Button
              variant="bare"
              type="button"
              className={(data.layout ?? "grid") === "grid" ? "active" : ""}
              onClick={() => update({ layout: "grid" })}
            >
              Grid
            </Button>
            <Button
              variant="bare"
              type="button"
              className={data.layout === "horizontal" ? "active" : ""}
              onClick={() => update({ layout: "horizontal" })}
            >
              Row
            </Button>
            <Button
              variant="bare"
              type="button"
              className={data.layout === "vertical" ? "active" : ""}
              onClick={() => update({ layout: "vertical" })}
            >
              Column
            </Button>
          </Segmented>
          <Button
            variant="bare"
            type="button"
            className="arrange-frame flex items-center justify-center [gap:7px] p-2 [font-size:10px] font-bold [color:#17677a] [background:#edf7f8] [border:1px_solid_#b9dce1] hover:[background:#dff1f3]"
            onClick={arrange}
          >
            <Grid3X3 size={14} /> Arrange children
          </Button>
          <label className="frame-toggle flex items-center [gap:7px] [font-size:10px] [color:#71888f]">
            <Checkbox checked={data.clipContent ?? false} onChange={(e) => update({ clipContent: e.target.checked })} />{" "}
            Clip content to frame
          </label>
        </>
      )}
      {data.kind === "line" && (
        <>
          <div className="section-label">Routing</div>
          <Field label="Arrowhead">
            <Select
              value={data.lineArrow ?? "single"}
              onChange={(event) => {
                const lineArrow = event.target.value;
                if (isOption(lineArrow, "none", "single", "double")) {
                  update({ lineArrow });
                }
              }}
            >
              <option value="none">Plain</option>
              <option value="single">Single</option>
              <option value="double">Double</option>
            </Select>
          </Field>
          <Field label="Label direction">
            <Select
              value={data.lineLabelDirection ?? "horizontal"}
              onChange={(event) => {
                const lineLabelDirection = event.target.value;
                if (isOption(lineLabelDirection, "horizontal", "along", "vertical")) {
                  update({ lineLabelDirection });
                }
              }}
            >
              <option value="horizontal">Horizontal</option>
              <option value="along">Along line</option>
              <option value="vertical">Vertical</option>
            </Select>
          </Field>
          <Field label="Route">
            <Select
              value={data.lineRoute ?? "straight"}
              onChange={(event) => {
                const lineRoute = event.target.value;
                if (isOption(lineRoute, "straight", "orthogonal", "free")) {
                  update({ lineRoute });
                }
              }}
            >
              <option value="straight">Straight</option>
              <option value="orthogonal">Elbow</option>
              <option value="free">Free</option>
            </Select>
          </Field>
        </>
      )}
    </div>
  );
}
export function ThemePanel({ apply }: { apply: (theme: Theme) => void }) {
  return (
    <div className="theme-grid grid [grid-template-columns:repeat(2,_1fr)] gap-1.5 [overflow-y:auto] pb-2.5">
      {themes.map((t) => (
        <Button
          variant="bare"
          type="button"
          className="theme-swatch flex items-center [gap:7px] [padding:6px_4px] text-left hover:[background:#f1f7f8]"
          key={t.name}
          onClick={() => apply(t)}
        >
          <span
            className={t.fill === "transparent" ? "is-transparent" : ""}
            style={{
              background: t.fill === "transparent" ? undefined : t.fill,
              borderColor: t.border,
              color: t.text,
            }}
          />
          <small>{t.name}</small>
        </Button>
      ))}
    </div>
  );
}
export function ConnectorPanel({
  data,
  update,
  includeLabelColors = true,
  includeAppearance = true,
  includeRouting = true,
}: {
  data: EdgeData;
  update: (p: Partial<EdgeData>) => void;
  includeLabelColors?: boolean;
  includeAppearance?: boolean;
  includeRouting?: boolean;
}) {
  return (
    <div className="inspector-content grid [min-width:0] [scrollbar-width:none] gap-3.5 [overflow-x:hidden] [overflow-y:auto] pb-2.5">
      <div className="section-label">Content format</div>
      <Segmented
        label="Connector label format"
        className="segmented flex overflow-hidden [border-radius:var(--control-radius)] [border:1px_solid_#d5e1e3]"
      >
        <Button
          variant="bare"
          type="button"
          className={!data.labelHtml ? "active" : ""}
          onClick={() => update({ labelHtml: false })}
        >
          Plain text
        </Button>
        <Button
          variant="bare"
          type="button"
          className={data.labelHtml ? "active" : ""}
          onClick={() => update({ labelHtml: true })}
        >
          HTML source
        </Button>
      </Segmented>
      <div className="section-label">Content</div>
      <Field label="Label">
        <Textarea
          value={data.label ?? ""}
          placeholder="e.g. HTTPS / events"
          rows={3}
          onChange={(e) => update({ label: e.target.value })}
        />
      </Field>
      <p className="helper [margin:-5px_0_0] [font-size:10px] [line-height:1.55] [color:#91a0a4]">
        Supports line breaks and sanitized HTML such as &lt;strong&gt;, &lt;em&gt;, lists, links and inline formatting.
      </p>
      <div className="section-label">Typography</div>
      <TypographyPicker
        fontFamily={data.labelFontFamily ?? "Google Sans"}
        onFontFamilyChange={(labelFontFamily) => update({ labelFontFamily })}
        size={data.labelFontSize ?? 10}
        onSizeChange={(fontSize) => update({ labelFontSize: Math.max(8, fontSize) })}
        sizeLabel="Font size"
        sizeMin={8}
        sizeMax={48}
        weight={data.labelFontWeight ?? 400}
        weightOptions={[
          { value: 400, label: "Regular" },
          { value: 500, label: "Medium" },
          { value: 600, label: "Semibold" },
          { value: 700, label: "Bold" },
        ]}
        onWeightChange={(labelFontWeight) => update({ labelFontWeight })}
      />
      <div className="section-label">Alignment</div>
      <Field label="Horizontal alignment">
        <Segmented
          label="Connector label alignment"
          className="segmented flex overflow-hidden [border-radius:var(--control-radius)] [border:1px_solid_#d5e1e3]"
        >
          {(["left", "center", "right"] as const).map((labelAlign) => (
            <Button
              variant="bare"
              key={labelAlign}
              type="button"
              className={(data.labelAlign ?? "center") === labelAlign ? "active" : ""}
              aria-pressed={(data.labelAlign ?? "center") === labelAlign}
              onClick={() => update({ labelAlign })}
            >
              {labelAlign.charAt(0).toUpperCase() + labelAlign.slice(1)}
            </Button>
          ))}
        </Segmented>
      </Field>
      {includeAppearance && (
        <>
          <div className="section-label">Appearance · Colors</div>
          {includeLabelColors && (
            <div
              className={`color-row grid [min-width:0] [grid-template-columns:repeat(3,_1fr)] [gap:9px]${gradientValues(data.labelFill ?? "#FFFFFF") !== null ? " color-row-gradient" : " color-row-solid"}`}
            >
              <Field label="Fill">
                <ColorGradientPicker
                  value={data.labelFill ?? "#FFFFFF"}
                  onChange={(color) => update({ labelFill: color })}
                />
              </Field>
              <Field label="Border">
                <ColorPicker
                  value={data.labelBorder ?? "#C9D9DD"}
                  onChange={(color) => update({ labelBorder: color })}
                />
              </Field>
              <Field label="Text color">
                <ColorPicker value={data.labelColor ?? "#42606b"} onChange={(color) => update({ labelColor: color })} />
              </Field>
            </div>
          )}
          <div className="section-label">Border and stroke</div>
          <div className="two-col grid [min-width:0] [grid-template-columns:1fr_1fr] [gap:9px]">
            <Field label="Connector color">
              <ColorPicker value={data.stroke} onChange={(color) => update({ stroke: color })} />
            </Field>
            <Field label="Stroke width">
              <Text
                type="number"
                min=".5"
                max="8"
                step=".5"
                value={data.width}
                onChange={(event) => update({ width: +event.target.value })}
              />
            </Field>
          </div>
          <Field label="Stroke style">
            <Select
              value={data.dashed ? "dashed" : "solid"}
              onChange={(event) => update({ dashed: event.target.value === "dashed" })}
            >
              <option value="solid">Solid</option>
              <option value="dashed">Dashed</option>
            </Select>
          </Field>
          {data.dashed && (
            <div className="two-col grid [min-width:0] [grid-template-columns:1fr_1fr] [gap:9px]">
              <Field label="Dash length">
                <Text type="number" value={data.dash} onChange={(event) => update({ dash: +event.target.value })} />
              </Field>
              <Field label="Gap">
                <Text type="number" value={data.gap} onChange={(event) => update({ gap: +event.target.value })} />
              </Field>
            </div>
          )}
          {includeLabelColors && (
            <Field label="Border width">
              <Text
                type="number"
                min="0"
                max="6"
                step=".5"
                value={data.labelBorderWidth ?? 1}
                onChange={(event) => update({ labelBorderWidth: Math.max(0, +event.target.value) })}
              />
            </Field>
          )}
          <div className="section-label">Padding and radius</div>
          <div className="two-col grid [min-width:0] [grid-template-columns:1fr_1fr] [gap:9px]">
            <Field label="Padding">
              <Text
                type="number"
                min="0"
                max="24"
                value={data.labelPadding ?? 3}
                onChange={(event) => update({ labelPadding: Math.max(0, +event.target.value) })}
              />
            </Field>
            <Field label="Radius">
              <Text
                type="number"
                min="0"
                max="24"
                value={data.labelRadius ?? 0}
                onChange={(event) => update({ labelRadius: Math.max(0, +event.target.value) })}
              />
            </Field>
          </div>
        </>
      )}
      {includeRouting && <div className="section-label">Line behavior</div>}
      {includeRouting && (
        <Segmented
          label="Connector label direction"
          className="segmented flex overflow-hidden [border-radius:var(--control-radius)] [border:1px_solid_#d5e1e3]"
        >
          <Button
            variant="bare"
            type="button"
            className={(data.labelDirection ?? "horizontal") === "horizontal" ? "active" : ""}
            onClick={() => update({ labelDirection: "horizontal" })}
          >
            Horizontal
          </Button>
          <Button
            variant="bare"
            type="button"
            className={data.labelDirection === "along" ? "active" : ""}
            onClick={() => update({ labelDirection: "along" })}
          >
            Along line
          </Button>
          <Button
            variant="bare"
            type="button"
            className={data.labelDirection === "vertical" ? "active" : ""}
            onClick={() => update({ labelDirection: "vertical" })}
          >
            Vertical
          </Button>
        </Segmented>
      )}
      {includeRouting && <div className="section-label">Arrowhead</div>}
      {includeRouting && (
        <Segmented
          label="Connector arrowhead"
          className="segmented flex overflow-hidden [border-radius:var(--control-radius)] [border:1px_solid_#d5e1e3]"
        >
          <Button
            variant="bare"
            type="button"
            className={data.arrow === "none" ? "active" : ""}
            onClick={() => update({ arrow: "none" })}
          >
            Plain
          </Button>
          <Button
            variant="bare"
            type="button"
            className={data.arrow === "single" ? "active" : ""}
            onClick={() => update({ arrow: "single" })}
          >
            Single
          </Button>
          <Button
            variant="bare"
            type="button"
            className={data.arrow === "double" ? "active" : ""}
            onClick={() => update({ arrow: "double" })}
          >
            Double
          </Button>
        </Segmented>
      )}
      {includeRouting && <div className="section-label">Route</div>}
      {includeRouting && (
        <Segmented
          label="Connector route"
          className="segmented flex overflow-hidden [border-radius:var(--control-radius)] [border:1px_solid_#d5e1e3]"
        >
          <Button
            variant="bare"
            type="button"
            className={data.route === "straight" ? "active" : ""}
            onClick={() => update({ route: "straight" })}
          >
            Straight
          </Button>
          <Button
            variant="bare"
            type="button"
            className={data.route === "orthogonal" ? "active" : ""}
            onClick={() => update({ route: "orthogonal" })}
          >
            Elbow
          </Button>
          <Button
            variant="bare"
            type="button"
            className={data.route === "free" ? "active" : ""}
            onClick={() => update({ route: "free" })}
          >
            Free
          </Button>
        </Segmented>
      )}
    </div>
  );
}

export function Layers({
  nodes,
  edges,
  selectedIds,
  select,
  moveToFrame,
}: {
  nodes: Array<Node<NodeData>>;
  edges: Array<Edge<EdgeData>>;
  selectedIds: Set<string>;
  select: (id: string, options: { toggle: boolean; range: boolean; order: Array<string> }) => void;
  moveToFrame: (nodeId: string, frameId?: string) => void;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [canvasExpanded, setCanvasExpanded] = useState(true);
  const roots = nodes
    .filter((node) => !node.parentId)
    .slice()
    .reverse();

  const nodeName = (id: string) => cleanLabel(nodes.find((node) => node.id === id)?.data.label) || id;
  const visibleOrder = () => {
    const order: Array<string> = [];
    const walk = (node: Node<NodeData>) => {
      order.push(node.id);
      const children = nodes
        .filter((child) => child.parentId === node.id)
        .slice()
        .reverse();
      if (children.length && expanded[node.id] !== false) {
        children.forEach(walk);
      }
    };
    if (canvasExpanded) {
      nodes
        .filter((node) => !node.parentId)
        .slice()
        .reverse()
        .forEach(walk);
    }
    return order;
  };
  const selectRow = (event: Pick<ReactMouseEvent, "ctrlKey" | "metaKey" | "shiftKey">, id: string) => {
    select(id, { toggle: event.ctrlKey || event.metaKey, range: event.shiftKey, order: visibleOrder() });
  };
  const renderLayer = (node: Node<NodeData>): ReactNode => {
    const children = nodes
      .filter((child) => child.parentId === node.id)
      .slice()
      .reverse();
    const isExpanded = expanded[node.id] !== false;
    const Icon = layerShapeIcons[node.data.kind];
    const label = cleanLabel(node.data.label) || (node.data.kind === "line" ? "Line" : "Untitled");
    return (
      <div className="layer-node relative" key={node.id}>
        <div
          role="treeitem"
          tabIndex={0}
          className={`layer-row relative flex [width:100%] items-center [gap:7px] rounded [padding:6px_8px_6px_4px] text-left [font-size:10px] [color:#5f747b] hover:[background:#edf7f8] hover:[color:#17677a]${selectedIds.has(node.id) ? " active" : ""}`}
          title={label}
          draggable
          aria-level={1}
          aria-selected={selectedIds.has(node.id)}
          aria-expanded={children.length ? isExpanded : undefined}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("application/archboard-layer", node.id);
            event.dataTransfer.setData("text/plain", node.id);
          }}
          onDragOver={(event) => {
            if (node.data.kind === "container") {
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            event.stopPropagation();
            const nodeId =
              event.dataTransfer.getData("application/archboard-layer") || event.dataTransfer.getData("text/plain");
            if (nodeId && nodeId !== node.id && node.data.kind === "container") {
              moveToFrame(nodeId, node.id);
            }
          }}
          onClick={(event) => selectRow(event, node.id)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              selectRow(event, node.id);
            }
            if (event.key === "ArrowRight" && children.length && !isExpanded) {
              setExpanded((current) => ({ ...current, [node.id]: true }));
            }
            if (event.key === "ArrowLeft" && children.length && isExpanded) {
              setExpanded((current) => ({ ...current, [node.id]: false }));
            }
          }}
        >
          {children.length > 0 ? (
            <Button
              variant="bare"
              type="button"
              className={`layer-caret inline-flex [height:16px] [width:12px] [flex:0_0_12px] items-center justify-center [color:#8ca1a6] cursor-pointer${isExpanded ? "" : " collapsed"}`}
              aria-label={`${isExpanded ? "Collapse" : "Expand"} ${label}`}
              onClick={(event) => {
                event.stopPropagation();
                setExpanded((current) => ({ ...current, [node.id]: current[node.id] === false }));
              }}
            >
              {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            </Button>
          ) : (
            <span
              className="layer-caret empty inline-flex [height:16px] [width:12px] [flex:0_0_12px] cursor-pointer items-center justify-center [color:#8ca1a6]"
              aria-hidden="true"
            />
          )}
          <span
            className={`layer-kind-icon inline-flex [height:18px] [width:18px] [flex:0_0_18px] items-center justify-center rounded [color:#5d8b95] [background:#f1f7f8] ${node.data.kind}`}
          >
            <Icon size={13} strokeWidth={2.1} />
          </span>
          <span className="layer-name [min-width:0] flex-1 overflow-hidden [text-overflow:ellipsis] whitespace-nowrap">
            {label}
          </span>
          <small>{node.data.kind === "container" ? "FRAME" : node.data.kind.toUpperCase()}</small>
        </div>
        {children.length > 0 && isExpanded && (
          <div className="layer-children relative ml-4 pl-2 [border-left:1px_solid_#d7e4e6]">
            {children.map(renderLayer)}
          </div>
        )}
      </div>
    );
  };
  return (
    <div
      className="layers-float [height:100%] [max-height:none] [width:100%] overflow-hidden [box-shadow:none] [background:transparent] [border:0]"
      role="tree"
      aria-label="Layers"
    >
      <Button
        variant="bare"
        className="layer-row layers-canvas-drop relative flex [width:100%] items-center [gap:7px] rounded [padding:6px_8px_6px_4px] text-left [font-size:10px] [color:#5f747b] hover:[border-color:#80b8c2] hover:[color:#17677a] hover:[background:#edf7f8]"
        type="button"
        aria-expanded={canvasExpanded}
        onClick={() => setCanvasExpanded((value) => !value)}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const nodeId = event.dataTransfer.getData("application/archboard-layer");
          if (nodeId) {
            moveToFrame(nodeId);
          }
        }}
      >
        <span
          className={`layer-caret inline-flex [height:16px] [width:12px] [flex:0_0_12px] items-center justify-center [color:#8ca1a6] cursor-pointer${roots.length ? "" : " empty"}`}
        >
          {roots.length ? canvasExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} /> : null}
        </span>
        <span className="layer-kind-icon canvas inline-flex [height:18px] [width:18px] [flex:0_0_18px] items-center justify-center rounded [color:#5d8b95] [background:#f1f7f8]">
          <Group size={13} strokeWidth={2.1} />
        </span>
        <span className="layer-name [min-width:0] flex-1 overflow-hidden [text-overflow:ellipsis] whitespace-nowrap">
          Canvas
        </span>
        <small>{roots.length}</small>
      </Button>
      {canvasExpanded && (
        <div className="layers-float-list relative ml-4 [height:calc(100%_-_43px)] [max-height:none] [scrollbar-width:none] [overflow-y:auto] [padding:3px_0_3px_8px] [border-left:1px_solid_#d7e4e6]">
          {roots.map(renderLayer)}
          {edges.length > 0 && (
            <div className="layer-node layer-connector-group relative [margin-top:5px] [padding-top:5px] [border-top:1px_solid_#e3eaeb]">
              <div className="layer-row layer-section-row relative flex [width:100%] cursor-default items-center [gap:7px] rounded [padding:6px_8px_6px_4px] text-left [font-size:10px] [color:#5f747b] hover:[color:#5f747b] hover:[color:#17677a] hover:[background:#edf7f8] hover:[background:transparent]">
                <span className="layer-caret empty inline-flex [height:16px] [width:12px] [flex:0_0_12px] cursor-pointer items-center justify-center [color:#8ca1a6]" />
                <span className="layer-kind-icon connector inline-flex [height:18px] [width:18px] [flex:0_0_18px] items-center justify-center rounded [color:#5d8b95] [background:#f1f7f8]">
                  <Waypoints size={13} strokeWidth={2.1} />
                </span>
                <span className="layer-name [min-width:0] flex-1 overflow-hidden [text-overflow:ellipsis] whitespace-nowrap">
                  Connectors
                </span>
                <small>{edges.length}</small>
              </div>
              <div className="layer-children relative ml-4 pl-2 [border-left:1px_solid_#d7e4e6]">
                {edges
                  .slice()
                  .reverse()
                  .map((edge) => {
                    const label = cleanLabel(edge.data?.label) || `${nodeName(edge.source)} → ${nodeName(edge.target)}`;
                    return (
                      <Button
                        variant="bare"
                        key={edge.id}
                        className={`layer-row relative flex [width:100%] items-center [gap:7px] rounded [padding:6px_8px_6px_4px] text-left [font-size:10px] [color:#5f747b] hover:[color:#17677a] hover:[background:#edf7f8] layer-edge-row${selectedIds.has(edge.id) ? " active" : ""}`}
                        type="button"
                        title={label}
                        onClick={(event) => selectRow(event, edge.id)}
                      >
                        <span className="layer-caret empty inline-flex [height:16px] [width:12px] [flex:0_0_12px] cursor-pointer items-center justify-center [color:#8ca1a6]" />
                        <span className="layer-kind-icon connector inline-flex [height:18px] [width:18px] [flex:0_0_18px] items-center justify-center rounded [color:#5d8b95] [background:#f1f7f8]">
                          <Waypoints size={13} strokeWidth={2.1} />
                        </span>
                        <span className="layer-name [min-width:0] flex-1 overflow-hidden [text-overflow:ellipsis] whitespace-nowrap">
                          {label}
                        </span>
                        <small>CONNECTOR</small>
                      </Button>
                    );
                  })}
              </div>
            </div>
          )}
          {!roots.length && !edges.length && (
            <div className="layer-empty [padding:10px_8px_10px_0] [font-size:10px] [color:#94a4a8]">No layers yet</div>
          )}
        </div>
      )}
    </div>
  );
}
