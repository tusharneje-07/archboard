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
  Pipette,
  Upload,
  Waypoints,
  X,
} from "lucide-react";
import type * as React from "react";
import { cloneElement, isValidElement, useEffect, useId, useMemo, useRef, useState } from "react";
import { layerShapeIcons } from "../diagram/diagramNodes";
import {
  connectionPointCount,
  connectionPointOptions,
  isOption,
  themes,
  useInitialFocus,
} from "../diagram/editorModel";
import type { EdgeData, NodeData, Theme } from "../diagram/types";
import { iconCategories, iconManifest, inferIconCategory, type StoreIcon } from "./iconStore";

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  const labelId = useId();
  const control = isValidElement(children)
    ? cloneElement(children as React.ReactElement<{ "aria-labelledby"?: string }>, { "aria-labelledby": labelId })
    : children;
  return (
    <div className="field">
      <span id={labelId}>{label}</span>
      {control}
    </div>
  );
}
function hexToHsv(value: string | undefined) {
  const hex = (value || "#FFFFFF").replace("#", "").padEnd(6, "0");
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    delta = max - min;
  let h = 0;
  if (delta) h = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return { h: (h * 60 + 360) % 360, s: max ? (delta / max) * 100 : 0, v: max * 100 };
}
function hsvToHex(h: number, s: number, v: number) {
  const c = (v / 100) * (s / 100),
    x = c * (1 - Math.abs(((h / 60) % 2) - 1)),
    m = v / 100 - c;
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
  if (hex === "transparent") return "transparent";
  const clean = (hex || "#000000").replace("#", "").padEnd(6, "0");
  return `rgba(${parseInt(clean.slice(0, 2), 16)}, ${parseInt(clean.slice(2, 4), 16)}, ${parseInt(clean.slice(4, 6), 16)}, ${Math.max(0, Math.min(100, opacity)) / 100})`;
}
export function ColorPicker({
  value,
  opacity = 100,
  onChange,
  "aria-labelledby": labelledBy,
}: {
  value: string;
  opacity?: number;
  onChange: (color: string, opacity: number) => void;
  "aria-labelledby"?: string;
}) {
  const [open, setOpen] = useState(false);
  const [popoverPosition, setPopoverPosition] = useState({ left: 12, top: 12 });
  const [hsv, setHsv] = useState(() => hexToHsv(value === "transparent" ? "#FFFFFF" : value));
  const [alpha, setAlpha] = useState(opacity);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setHsv(hexToHsv(value === "transparent" ? "#FFFFFF" : value));
    setAlpha(opacity);
  }, [value, opacity]);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as unknown as globalThis.Node)) setOpen(false);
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
    if (!EyeDropperApi) return;
    try {
      const result = await new EyeDropperApi().open();
      const nextColor = result.sRGBHex.toUpperCase();
      setHsv(hexToHsv(nextColor));
      onChange(nextColor, alpha);
    } catch {
      // Sampling is cancelled when the browser rejects the picker promise.
    }
  };
  const setFromPointer = (event: React.PointerEvent<HTMLDivElement>, mode: "sv" | "hue" | "alpha") => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    if (mode === "sv")
      update({ s: ratio * 100, v: 100 - Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) * 100 });
    else if (mode === "hue") update({ h: ratio * 360 });
    else update({}, ratio * 100);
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
    <div className="color-picker" ref={root}>
      <button
        className="color-swatch"
        type="button"
        aria-label="Open color picker"
        aria-labelledby={labelledBy}
        onClick={togglePicker}
      >
        <span style={{ background: rgba(value, opacity) }} />
      </button>
      {open && (
        <div className="color-popover" style={{ left: popoverPosition.left, top: popoverPosition.top }}>
          <div
            className="color-surface"
            style={{
              background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))`,
            }}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              setFromPointer(event, "sv");
            }}
            onPointerMove={(event) => {
              if (event.buttons) setFromPointer(event, "sv");
            }}
          >
            <span className="color-picker-handle" style={{ left: `${hsv.s}%`, top: `${100 - hsv.v}%` }} />
          </div>
          <div className="color-control-row">
            <button
              className="color-eyedropper"
              type="button"
              title="Pick a color from the screen"
              aria-label="Pick a color from the screen"
              onClick={() => void sampleColor()}
            >
              <Pipette size={16} />
            </button>
            <div
              className="color-hue"
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                setFromPointer(event, "hue");
              }}
              onPointerMove={(event) => {
                if (event.buttons) setFromPointer(event, "hue");
              }}
            >
              <span className="color-picker-handle" style={{ left: `${hsv.h / 3.6}%` }} />
            </div>
          </div>
          <div
            className="color-alpha"
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              setFromPointer(event, "alpha");
            }}
            onPointerMove={(event) => {
              if (event.buttons) setFromPointer(event, "alpha");
            }}
          >
            <span style={{ background: rgba(hsvToHex(hsv.h, hsv.s, hsv.v), alpha) }} />
            <i className="color-picker-handle" style={{ left: `${alpha}%` }} />
          </div>
          <div className="color-value-row">
            <select aria-label="Color format" defaultValue="hex">
              <option value="hex">Hex</option>
            </select>
            <input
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
            <input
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
type ImageAssetKey = "imageAssetId" | "imageAssetName" | "imageAssetSource";
const imageAssetKeys: readonly ImageAssetKey[] = ["imageAssetId", "imageAssetName", "imageAssetSource"];
export type NodeUpdate = (
  patch: Partial<NodeData> & { style?: React.CSSProperties },
  clear?: readonly ImageAssetKey[],
) => void;
export function TextPanel({ data, update }: { data: NodeData; update: NodeUpdate }) {
  const [html, setHtml] = useState(data.html);
  const [storeOpen, setStoreOpen] = useState(false);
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
      } else
        update(
          {
            imageUrl: result,
            imageSource: "upload",
            imageAssetId: `upload:${file.name}:${file.size}:${file.lastModified}`,
            imageAssetName: file.name,
          },
          ["imageAssetSource"],
        );
    };
    reader.onerror = () => setUploadError("The image could not be read.");
    reader.readAsDataURL(file);
  };
  return (
    <div className="inspector-content">
      <div className="section-label">Content format</div>
      <div className="segmented">
        <button
          type="button"
          className={!html ? "active" : ""}
          onClick={() => {
            setHtml(false);
            update({ html: false, ...(data.kind === "line" ? { lineLabelHtml: false } : {}) });
          }}
        >
          Text
        </button>
        <button
          type="button"
          className={html ? "active" : ""}
          onClick={() => {
            setHtml(true);
            update({ html: true, ...(data.kind === "line" ? { lineLabelHtml: true } : {}) });
          }}
        >
          HTML source
        </button>
      </div>
      {data.kind === "image" && (
        <>
          <Field label="Image URL">
            <input
              type="url"
              value={data.imageSource === "upload" || data.imageSource === "store" ? "" : (data.imageUrl ?? "")}
              placeholder="https://example.com/image.png"
              onChange={(event) => update({ imageUrl: event.target.value, imageSource: "url" }, imageAssetKeys)}
            />
          </Field>
          <div className="image-source-actions">
            <label className="image-source-button">
              <Upload size={14} /> Upload Image
              <input
                ref={uploadInput}
                type="file"
                accept="image/svg+xml,image/png,image/jpeg,image/webp"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void uploadImage(file);
                  event.currentTarget.value = "";
                }}
              />
            </label>
            <button type="button" className="image-source-button" onClick={() => setStoreOpen(true)}>
              <Grid3X3 size={14} /> Browse from Store
            </button>
          </div>
          {data.imageUrl && (
            <div className="image-source-preview">
              <img src={data.imageUrl} alt={data.imageAssetName ?? "Selected image"} />
              <span>{data.imageAssetName ?? (data.imageSource === "store" ? "Store icon" : "Remote image")}</span>
              <button type="button" onClick={() => update({ imageUrl: "", imageSource: "url" }, imageAssetKeys)}>
                Remove
              </button>
            </div>
          )}
          {uploadError && <p className="image-source-error">{uploadError}</p>}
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
          <div className="two-col">
            <Field label="Image position">
              <select
                value={data.imagePosition ?? "left"}
                onChange={(event) => {
                  const imagePosition = event.target.value;
                  if (isOption(imagePosition, "left", "right", "top", "bottom", "center")) update({ imagePosition });
                }}
              >
                <option value="left">Left</option>
                <option value="right">Right</option>
                <option value="top">Top</option>
                <option value="bottom">Bottom</option>
                <option value="center">Center</option>
              </select>
            </Field>
            <Field label="Image fit">
              <select
                value={data.imageFit ?? "contain"}
                onChange={(event) => {
                  const imageFit = event.target.value;
                  if (isOption(imageFit, "contain", "cover", "fill")) update({ imageFit });
                }}
              >
                <option value="contain">Contain</option>
                <option value="cover">Cover</option>
                <option value="fill">Stretch</option>
              </select>
            </Field>
          </div>
          <div className="two-col">
            <Field label="Image size">
              <input
                type="range"
                min="15"
                max="75"
                value={data.imageSize ?? 42}
                onChange={(event) => update({ imageSize: +event.target.value })}
              />
              <b>{data.imageSize ?? 42}%</b>
            </Field>
            <Field label="Image opacity">
              <input
                type="range"
                min="0"
                max="100"
                value={data.imageOpacity ?? 100}
                onChange={(event) => update({ imageOpacity: +event.target.value })}
              />
              <b>{data.imageOpacity ?? 100}%</b>
            </Field>
          </div>
          <Field label="Image corner radius">
            <input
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
        <textarea value={data.label} onChange={(e) => update({ label: e.target.value })} rows={6} />
      </Field>
      <p className="helper">
        HTML is sanitized with DOMPurify. Use &lt;strong&gt;, &lt;em&gt;, &lt;u&gt;, &lt;p&gt;, lists, links and line
        breaks.
      </p>
      <div className="section-label">Typography</div>
      <Field label="Font family">
        <select value={data.fontFamily} onChange={(e) => update({ fontFamily: e.target.value })}>
          {["Arial", "Inter", "Roboto", "Georgia", "Times New Roman", "Verdana", "Courier New"].map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
      </Field>
      <div className="two-col">
        <Field label="Size">
          <input type="number" value={data.fontSize} onChange={(e) => update({ fontSize: +e.target.value })} />
        </Field>
        <Field label="Weight">
          <select value={data.fontWeight} onChange={(e) => update({ fontWeight: +e.target.value })}>
            <option value="400">Regular</option>
            <option value="600">Semibold</option>
            <option value="700">Bold</option>
          </select>
        </Field>
      </div>
      <div className="section-label">Alignment</div>
      <div className="align-row">
        <button
          type="button"
          className={data.align === "left" ? "active" : ""}
          onClick={() => update({ align: "left" })}
          title="Align left"
        >
          <AlignLeft size={16} />
        </button>
        <button
          type="button"
          className={data.align === "center" ? "active" : ""}
          onClick={() => update({ align: "center" })}
          title="Align center"
        >
          <AlignCenter size={16} />
        </button>
        <button
          type="button"
          className={data.align === "right" ? "active" : ""}
          onClick={() => update({ align: "right" })}
          title="Align right"
        >
          <AlignRight size={16} />
        </button>
        <span className="align-divider" />
        <button
          type="button"
          className={data.vertical === "top" ? "active" : ""}
          onClick={() => update({ vertical: "top" })}
          title="Align top"
        >
          <AlignVerticalJustifyStart size={16} />
        </button>
        <button
          type="button"
          className={data.vertical === "center" ? "active" : ""}
          onClick={() => update({ vertical: "center" })}
          title="Align middle"
        >
          <AlignVerticalJustifyCenter size={16} />
        </button>
        <button
          type="button"
          className={data.vertical === "bottom" ? "active" : ""}
          onClick={() => update({ vertical: "bottom" })}
          title="Align bottom"
        >
          <AlignVerticalJustifyEnd size={16} />
        </button>
      </div>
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
    <button type="button" className={`icon-store-card ${selected ? "selected" : ""}`} onClick={() => onSelect(icon)}>
      <span className="icon-store-preview">
        {failed ? (
          <b>{icon.name.slice(0, 2).toUpperCase()}</b>
        ) : svg ? (
          <img src={svg} alt="" />
        ) : (
          <span className="icon-store-loading" />
        )}
      </span>
      <strong>{icon.name}</strong>
      <small>{icon.category}</small>
    </button>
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
  const [remoteIcons, setRemoteIcons] = useState<StoreIcon[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState("");
  const [assetSvgs, setAssetSvgs] = useState<Record<string, string>>({});
  const [assetFailures, setAssetFailures] = useState<string[]>([]);
  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setRemoteIcons([]);
      setRemoteError("");
      setRemoteLoading(false);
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
          if (!response.ok) throw new Error("Icon search failed");
          return response.json() as Promise<{ icons?: string[] }>;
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
        .catch((error) => {
          if (error.name !== "AbortError") {
            setRemoteIcons([]);
            setRemoteError("Store search is unavailable. Try again or use the curated results.");
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setRemoteLoading(false);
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
    const groups = new Map<string, StoreIcon[]>();
    iconifyIcons.forEach((icon) => {
      const parts = icon.id.slice("iconify:".length).split(":");
      const prefix = parts.shift();
      if (prefix) groups.set(prefix, [...(groups.get(prefix) ?? []), icon]);
    });
    if (!groups.size) return;
    let cancelled = false;
    Promise.all(
      [...groups.entries()].map(async ([prefix, icons]) => {
        const names = icons.map((icon) => icon.id.slice("iconify:".length).split(":").slice(1).join(":"));
        const response = await fetch(
          `https://api.iconify.design/${encodeURIComponent(prefix)}.json?icons=${names.sort().map(encodeURIComponent).join(",")}`,
        );
        if (!response.ok) throw new Error("Icon collection failed");
        const data = (await response.json()) as {
          prefix?: string;
          width?: number;
          height?: number;
          icons?: Record<string, { body: string; width?: number; height?: number; left?: number; top?: number }>;
        };
        return icons.map((icon) => {
          const name = icon.id.slice("iconify:".length).split(":").slice(1).join(":");
          const item = data.icons?.[name];
          if (!item) throw new Error(`Missing icon ${name}`);
          const width = item.width ?? data.width ?? 24,
            height = item.height ?? data.height ?? 24,
            left = item.left ?? 0,
            top = item.top ?? 0;
          const safeSvg = DOMPurify.sanitize(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${left} ${top} ${width} ${height}">${item.body}</svg>`,
            { USE_PROFILES: { svg: true, svgFilters: true } },
          );
          return [icon.id, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(safeSvg)}`] as const;
        });
      }),
    )
      .then((collections) => {
        if (!cancelled) setAssetSvgs((current) => ({ ...current, ...Object.fromEntries(collections.flat()) }));
      })
      .catch(() => {
        if (!cancelled)
          setAssetFailures((current) => [...new Set([...current, ...iconifyIcons.map((icon) => icon.id)])]);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, assetSvgs]);
  return (
    <div className="icon-store-backdrop">
      <section className="icon-store" role="dialog" aria-modal="true" aria-labelledby="icon-store-title">
        <header className="icon-store-head">
          <div>
            <span className="eyebrow">Asset library</span>
            <h2 id="icon-store-title">Browse from Store</h2>
            <p>Real logos loaded on demand from Simple Icons, SVG Logos, and Iconify.</p>
          </div>
          <button type="button" className="quiet" onClick={onClose} title="Close">
            <X size={17} />
          </button>
        </header>
        <div className="icon-store-tools">
          <input
            ref={searchInputRef}
            type="search"
            value={query}
            placeholder="Search Python, Render, PostgreSQL..."
            onChange={(event) => {
              setQuery(event.target.value);
              setVisibleCount(24);
            }}
          />
          <div className="icon-category-list">
            {iconCategories.map((item) => (
              <button
                type="button"
                key={item}
                className={category === item ? "active" : ""}
                onClick={() => {
                  setCategory(item);
                  setVisibleCount(24);
                }}
              >
                {item}
              </button>
            ))}
          </div>
        </div>
        <div className="icon-store-meta">
          <span>{filtered.length} matching icons</span>
          <span>Showing {visible.length}</span>
        </div>
        {remoteLoading && <div className="icon-store-status">Searching the full Iconify catalog...</div>}
        {remoteError && <div className="icon-store-status error">{remoteError}</div>}
        {visible.length ? (
          <div className="icon-store-grid">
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
            <div className="icon-store-empty">
              <Grid3X3 size={22} />
              <strong>No icons found</strong>
              <span>Try another name or category.</span>
            </div>
          )
        )}
        {visible.length < filtered.length && (
          <button type="button" className="icon-store-more" onClick={() => setVisibleCount((count) => count + 24)}>
            Load more icons
          </button>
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
  return (
    <div className="inspector-content">
      {data.kind === "line" && (
        <>
          <div className="section-label">Line styling</div>
          <div className="line-style-row">
            <Field label="Line color">
              <ColorPicker value={data.lineStroke ?? "#27576B"} onChange={(color) => update({ lineStroke: color })} />
            </Field>
          </div>
          <Field label="Arrowhead">
            <select
              value={data.lineArrow ?? "single"}
              onChange={(event) => {
                const lineArrow = event.target.value;
                if (isOption(lineArrow, "none", "single", "double")) update({ lineArrow });
              }}
            >
              <option value="none">Plain</option>
              <option value="single">Single</option>
              <option value="double">Double</option>
            </select>
          </Field>
          <Field label="Stroke">
            <select
              value={data.lineDashed ? "dashed" : "solid"}
              onChange={(event) => update({ lineDashed: event.target.value === "dashed" })}
            >
              <option value="solid">Solid</option>
              <option value="dashed">Dashed</option>
            </select>
          </Field>
          <Field label="Label direction">
            <select
              value={data.lineLabelDirection ?? "horizontal"}
              onChange={(event) => {
                const lineLabelDirection = event.target.value;
                if (isOption(lineLabelDirection, "horizontal", "along", "vertical")) update({ lineLabelDirection });
              }}
            >
              <option value="horizontal">Horizontal</option>
              <option value="along">Along line</option>
              <option value="vertical">Vertical</option>
            </select>
          </Field>
          <Field label="Route">
            <select
              value={data.lineRoute ?? "straight"}
              onChange={(event) => {
                const lineRoute = event.target.value;
                if (isOption(lineRoute, "straight", "orthogonal", "free")) update({ lineRoute });
              }}
            >
              <option value="straight">Straight</option>
              <option value="orthogonal">Elbow</option>
              <option value="free">Free</option>
            </select>
          </Field>
          {data.lineDashed && (
            <div className="two-col">
              <Field label="Dash length">
                <input
                  type="number"
                  min="1"
                  value={data.lineDash ?? 6}
                  onChange={(event) => update({ lineDash: Math.max(1, +event.target.value) })}
                />
              </Field>
              <Field label="Gap">
                <input
                  type="number"
                  min="1"
                  value={data.lineGap ?? 5}
                  onChange={(event) => update({ lineGap: Math.max(1, +event.target.value) })}
                />
              </Field>
            </div>
          )}
        </>
      )}
      <div className="section-label">Surface styling</div>
      <div className="color-row">
        <Field label="Fill">
          <ColorPicker
            value={data.fill}
            {...(data.fillOpacity === undefined ? {} : { opacity: data.fillOpacity })}
            onChange={(color, opacity) => update({ fill: color, fillOpacity: opacity })}
          />
        </Field>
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
      </div>
      <div className="section-label">Dimensions</div>
      <div className="two-col">
        <Field label="Width">
          <input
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
          <input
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
      <Field label="Border width">
        <input
          type="range"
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
          <input
            type="range"
            min=".5"
            max="8"
            step=".5"
            value={data.lineWidth ?? 1.5}
            onChange={(event) => update({ lineWidth: +event.target.value })}
          />
          <b>{data.lineWidth ?? 1.5}px</b>
        </Field>
      )}
      <div className="two-col">
        <Field label="Border style">
          <select
            value={data.borderStyle}
            onChange={(e) => update({ borderStyle: e.target.value as NodeData["borderStyle"] })}
          >
            <option>solid</option>
            <option>dashed</option>
          </select>
        </Field>
        {data.kind === "container" && data.borderStyle === "dashed" && (
          <>
            <Field label="Dash length">
              <input
                type="number"
                min="1"
                value={data.dashLength ?? 8}
                onChange={(e) => update({ dashLength: Math.max(1, +e.target.value) })}
              />
            </Field>
            <Field label="Dash gap">
              <input
                type="number"
                min="1"
                value={data.dashGap ?? 5}
                onChange={(e) => update({ dashGap: Math.max(1, +e.target.value) })}
              />
            </Field>
          </>
        )}
        <Field label="Radius">
          <input type="number" value={data.radius} onChange={(e) => update({ radius: +e.target.value })} />
        </Field>
      </div>
      <Field label="Inner padding">
        <input
          type="range"
          min="0"
          max="32"
          value={data.padding}
          onChange={(e) => update({ padding: +e.target.value })}
        />
        <b>{data.padding}px</b>
      </Field>
      {data.kind !== "line" && data.kind !== "text" && (
        <>
          <div className="section-label">Connections</div>
          <div className="segmented">
            {connectionPointOptions.map((count) => (
              <button
                type="button"
                key={count}
                className={connectionPointCount(data.connectionPoints) === count ? "active" : ""}
                title={`${count} connection points`}
                onClick={() => update({ connectionPoints: count })}
              >
                {count}
              </button>
            ))}
          </div>
          <p className="helper">
            Connection dots are spaced evenly around the shape. Existing connectors snap to the nearest dot.
          </p>
        </>
      )}
      {data.kind === "container" && (
        <>
          <div className="section-label">Flow</div>
          <div className="segmented">
            <button
              type="button"
              className={(data.layout ?? "grid") === "free" ? "active" : ""}
              onClick={() => update({ layout: "free" })}
            >
              Free
            </button>
            <button
              type="button"
              className={(data.layout ?? "grid") === "grid" ? "active" : ""}
              onClick={() => update({ layout: "grid" })}
            >
              Grid
            </button>
            <button
              type="button"
              className={data.layout === "horizontal" ? "active" : ""}
              onClick={() => update({ layout: "horizontal" })}
            >
              Row
            </button>
            <button
              type="button"
              className={data.layout === "vertical" ? "active" : ""}
              onClick={() => update({ layout: "vertical" })}
            >
              Column
            </button>
          </div>
          <button type="button" className="arrange-frame" onClick={arrange}>
            <Grid3X3 size={14} /> Arrange children
          </button>
          <label className="frame-toggle">
            <input
              type="checkbox"
              checked={data.clipContent ?? false}
              onChange={(e) => update({ clipContent: e.target.checked })}
            />{" "}
            Clip content to frame
          </label>
        </>
      )}
      <div className="section-label">Alignment</div>
      <div className="align-row">
        <button
          type="button"
          className={data.align === "left" ? "active" : ""}
          onClick={() => update({ align: "left" })}
          title="Align left"
        >
          <AlignLeft size={16} />
        </button>
        <button
          type="button"
          className={data.align === "center" ? "active" : ""}
          onClick={() => update({ align: "center" })}
          title="Align center"
        >
          <AlignCenter size={16} />
        </button>
        <button
          type="button"
          className={data.align === "right" ? "active" : ""}
          onClick={() => update({ align: "right" })}
          title="Align right"
        >
          <AlignRight size={16} />
        </button>
        <span className="align-divider" />
        <button
          type="button"
          className={data.vertical === "top" ? "active" : ""}
          onClick={() => update({ vertical: "top" })}
          title="Align top"
        >
          <AlignVerticalJustifyStart size={16} />
        </button>
        <button
          type="button"
          className={data.vertical === "center" ? "active" : ""}
          onClick={() => update({ vertical: "center" })}
          title="Align middle"
        >
          <AlignVerticalJustifyCenter size={16} />
        </button>
        <button
          type="button"
          className={data.vertical === "bottom" ? "active" : ""}
          onClick={() => update({ vertical: "bottom" })}
          title="Align bottom"
        >
          <AlignVerticalJustifyEnd size={16} />
        </button>
      </div>
    </div>
  );
}
export function ThemePanel({ apply }: { apply: (theme: Theme) => void }) {
  return (
    <div className="theme-grid">
      {themes.map((t) => (
        <button type="button" className="theme-swatch" key={t.name} onClick={() => apply(t)}>
          <span
            className={t.fill === "transparent" ? "is-transparent" : ""}
            style={{
              ...(t.fill === "transparent" ? {} : { background: t.fill }),
              borderColor: t.border,
              color: t.text,
            }}
          />
          <small>{t.name}</small>
        </button>
      ))}
    </div>
  );
}
export function ConnectorPanel({
  data,
  update,
  includeLabelColors = true,
  includeRouting = true,
}: {
  data: EdgeData;
  update: (p: Partial<EdgeData>) => void;
  includeLabelColors?: boolean;
  includeRouting?: boolean;
}) {
  return (
    <div className="inspector-content">
      <div className="section-label">Label content</div>
      <Field label="Label">
        <textarea
          value={data.label ?? ""}
          placeholder="e.g. HTTPS / events"
          rows={3}
          onChange={(e) => update({ label: e.target.value })}
        />
      </Field>
      <div className="segmented">
        <button type="button" className={!data.labelHtml ? "active" : ""} onClick={() => update({ labelHtml: false })}>
          Plain text
        </button>
        <button type="button" className={data.labelHtml ? "active" : ""} onClick={() => update({ labelHtml: true })}>
          HTML source
        </button>
      </div>
      <p className="helper">
        Supports line breaks and sanitized HTML such as &lt;strong&gt;, &lt;em&gt;, lists, links and inline formatting.
      </p>
      <div className="section-label">Label typography</div>
      {includeLabelColors && (
        <div className="color-row">
          <Field label="Text color">
            <ColorPicker value={data.labelColor ?? "#42606b"} onChange={(color) => update({ labelColor: color })} />
          </Field>
          <Field label="Fill">
            <ColorPicker value={data.labelFill ?? "#FFFFFF"} onChange={(color) => update({ labelFill: color })} />
          </Field>
          <Field label="Border">
            <ColorPicker value={data.labelBorder ?? "#C9D9DD"} onChange={(color) => update({ labelBorder: color })} />
          </Field>
        </div>
      )}
      <div className="two-col">
        <Field label="Font size">
          <input
            type="number"
            min="8"
            max="48"
            value={data.labelFontSize ?? 10}
            onChange={(event) => update({ labelFontSize: Math.max(8, +event.target.value) })}
          />
        </Field>
        <Field label="Weight">
          <select
            value={data.labelFontWeight ?? 400}
            onChange={(event) => update({ labelFontWeight: +event.target.value })}
          >
            <option value="400">Regular</option>
            <option value="500">Medium</option>
            <option value="600">Semibold</option>
            <option value="700">Bold</option>
          </select>
        </Field>
      </div>
      <div className="two-col">
        <Field label="Padding">
          <input
            type="number"
            min="0"
            max="24"
            value={data.labelPadding ?? 3}
            onChange={(event) => update({ labelPadding: Math.max(0, +event.target.value) })}
          />
        </Field>
        <Field label="Radius">
          <input
            type="number"
            min="0"
            max="24"
            value={data.labelRadius ?? 0}
            onChange={(event) => update({ labelRadius: Math.max(0, +event.target.value) })}
          />
        </Field>
      </div>
      <div className="two-col">
        {includeLabelColors && (
          <Field label="Border width">
            <input
              type="number"
              min="0"
              max="6"
              step=".5"
              value={data.labelBorderWidth ?? 1}
              onChange={(event) => update({ labelBorderWidth: Math.max(0, +event.target.value) })}
            />
          </Field>
        )}
        <Field label="Font family">
          <select
            value={data.labelFontFamily ?? "DM Mono"}
            onChange={(event) => update({ labelFontFamily: event.target.value })}
          >
            <option>DM Mono</option>
            <option>Arial</option>
            <option>Inter</option>
            <option>Roboto</option>
            <option>Georgia</option>
          </select>
        </Field>
      </div>
      <Field label="Text alignment">
        <select
          value={data.labelAlign ?? "center"}
          onChange={(event) => {
            const labelAlign = event.target.value;
            if (isOption(labelAlign, "left", "center", "right")) update({ labelAlign });
          }}
        >
          <option value="left">Left</option>
          <option value="center">Center</option>
          <option value="right">Right</option>
        </select>
      </Field>
      {includeRouting && <div className="section-label">Line behavior</div>}
      {includeRouting && (
        <div className="segmented">
          <button
            type="button"
            className={(data.labelDirection ?? "horizontal") === "horizontal" ? "active" : ""}
            onClick={() => update({ labelDirection: "horizontal" })}
          >
            Horizontal
          </button>
          <button
            type="button"
            className={data.labelDirection === "along" ? "active" : ""}
            onClick={() => update({ labelDirection: "along" })}
          >
            Along line
          </button>
          <button
            type="button"
            className={data.labelDirection === "vertical" ? "active" : ""}
            onClick={() => update({ labelDirection: "vertical" })}
          >
            Vertical
          </button>
        </div>
      )}
      {includeRouting && <div className="section-label">Arrowhead</div>}
      {includeRouting && (
        <div className="segmented">
          <button
            type="button"
            className={data.arrow === "none" ? "active" : ""}
            onClick={() => update({ arrow: "none" })}
          >
            Plain
          </button>
          <button
            type="button"
            className={data.arrow === "single" ? "active" : ""}
            onClick={() => update({ arrow: "single" })}
          >
            Single
          </button>
          <button
            type="button"
            className={data.arrow === "double" ? "active" : ""}
            onClick={() => update({ arrow: "double" })}
          >
            Double
          </button>
        </div>
      )}
      {includeRouting && <div className="section-label">Route</div>}
      {includeRouting && (
        <div className="segmented">
          <button
            type="button"
            className={data.route === "straight" ? "active" : ""}
            onClick={() => update({ route: "straight" })}
          >
            Straight
          </button>
          <button
            type="button"
            className={data.route === "orthogonal" ? "active" : ""}
            onClick={() => update({ route: "orthogonal" })}
          >
            Elbow
          </button>
          <button
            type="button"
            className={data.route === "free" ? "active" : ""}
            onClick={() => update({ route: "free" })}
          >
            Free
          </button>
        </div>
      )}
      <div className="color-row">
        <Field label="Line">
          <ColorPicker value={data.stroke} onChange={(color) => update({ stroke: color })} />
        </Field>
        <Field label="Width">
          <input
            type="number"
            min=".5"
            max="8"
            step=".5"
            value={data.width}
            onChange={(e) => update({ width: +e.target.value })}
          />
        </Field>
      </div>
      <Field label="Stroke">
        <select
          value={data.dashed ? "dashed" : "solid"}
          onChange={(e) => update({ dashed: e.target.value === "dashed" })}
        >
          <option value="solid">Solid</option>
          <option value="dashed">Dashed</option>
        </select>
      </Field>
      {data.dashed && (
        <div className="two-col">
          <Field label="Dash length">
            <input type="number" value={data.dash} onChange={(e) => update({ dash: +e.target.value })} />
          </Field>
          <Field label="Gap">
            <input type="number" value={data.gap} onChange={(e) => update({ gap: +e.target.value })} />
          </Field>
        </div>
      )}
    </div>
  );
}

export function LayerView({
  nodes,
  edges,
  selectedIds,
  select,
  moveToFrame,
}: {
  nodes: Node<NodeData>[];
  edges: Edge<EdgeData>[];
  selectedIds: Set<string>;
  select: (id: string, options: { toggle: boolean; range: boolean; order: string[] }) => void;
  moveToFrame: (nodeId: string, frameId?: string) => void;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [canvasExpanded, setCanvasExpanded] = useState(true);
  const roots = nodes
    .filter((node) => !node.parentId)
    .slice()
    .reverse();
  const cleanLabel = (value?: string) =>
    (value ?? "")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
  const nodeName = (id: string) => cleanLabel(nodes.find((node) => node.id === id)?.data.label) || id;
  const visibleOrder = () => {
    const order: string[] = [];
    const walk = (node: Node<NodeData>) => {
      order.push(node.id);
      const children = nodes
        .filter((child) => child.parentId === node.id)
        .slice()
        .reverse();
      if (children.length && expanded[node.id] !== false) children.forEach(walk);
    };
    if (canvasExpanded)
      nodes
        .filter((node) => !node.parentId)
        .slice()
        .reverse()
        .forEach(walk);
    return order;
  };
  const selectRow = (event: Pick<React.MouseEvent, "ctrlKey" | "metaKey" | "shiftKey">, id: string) => {
    select(id, { toggle: event.ctrlKey || event.metaKey, range: event.shiftKey, order: visibleOrder() });
  };
  const renderLayer = (node: Node<NodeData>): React.ReactNode => {
    const children = nodes
      .filter((child) => child.parentId === node.id)
      .slice()
      .reverse();
    const isExpanded = expanded[node.id] !== false;
    const Icon = layerShapeIcons[node.data.kind];
    const label = cleanLabel(node.data.label) || (node.data.kind === "line" ? "Line" : "Untitled");
    return (
      <div className="layer-node" key={node.id}>
        <div
          role="treeitem"
          tabIndex={0}
          className={`layer-row${selectedIds.has(node.id) ? " active" : ""}`}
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
            if (nodeId && nodeId !== node.id && node.data.kind === "container") moveToFrame(nodeId, node.id);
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
            <button
              type="button"
              className={`layer-caret${isExpanded ? "" : " collapsed"}`}
              aria-label={`${isExpanded ? "Collapse" : "Expand"} ${label}`}
              onClick={(event) => {
                event.stopPropagation();
                setExpanded((current) => ({ ...current, [node.id]: current[node.id] === false }));
              }}
            >
              {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            </button>
          ) : (
            <span className="layer-caret empty" aria-hidden="true" />
          )}
          <span className={`layer-kind-icon ${node.data.kind}`}>
            <Icon size={13} strokeWidth={2.1} />
          </span>
          <span className="layer-name">{label}</span>
          <small>{node.data.kind === "container" ? "FRAME" : node.data.kind.toUpperCase()}</small>
        </div>
        {children.length > 0 && isExpanded && <div className="layer-children">{children.map(renderLayer)}</div>}
      </div>
    );
  };
  return (
    <div className="layers-float" role="tree" aria-label="Layers">
      <button
        className="layer-row layers-canvas-drop"
        type="button"
        aria-expanded={canvasExpanded}
        onClick={() => setCanvasExpanded((value) => !value)}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const nodeId = event.dataTransfer.getData("application/archboard-layer");
          if (nodeId) moveToFrame(nodeId);
        }}
      >
        <span className={`layer-caret${roots.length ? "" : " empty"}`}>
          {roots.length ? canvasExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} /> : null}
        </span>
        <span className="layer-kind-icon canvas">
          <Group size={13} strokeWidth={2.1} />
        </span>
        <span className="layer-name">Canvas</span>
        <small>{roots.length}</small>
      </button>
      {canvasExpanded && (
        <div className="layers-float-list">
          {roots.map(renderLayer)}
          {edges.length > 0 && (
            <div className="layer-node layer-connector-group">
              <div className="layer-row layer-section-row">
                <span className="layer-caret empty" />
                <span className="layer-kind-icon connector">
                  <Waypoints size={13} strokeWidth={2.1} />
                </span>
                <span className="layer-name">Connectors</span>
                <small>{edges.length}</small>
              </div>
              <div className="layer-children">
                {edges
                  .slice()
                  .reverse()
                  .map((edge) => {
                    const label = cleanLabel(edge.data?.label) || `${nodeName(edge.source)} → ${nodeName(edge.target)}`;
                    return (
                      <button
                        key={edge.id}
                        className={`layer-row layer-edge-row${selectedIds.has(edge.id) ? " active" : ""}`}
                        type="button"
                        title={label}
                        onClick={(event) => selectRow(event, edge.id)}
                      >
                        <span className="layer-caret empty" />
                        <span className="layer-kind-icon connector">
                          <Waypoints size={13} strokeWidth={2.1} />
                        </span>
                        <span className="layer-name">{label}</span>
                        <small>CONNECTOR</small>
                      </button>
                    );
                  })}
              </div>
            </div>
          )}
          {!roots.length && !edges.length && <div className="layer-empty">No layers yet</div>}
        </div>
      )}
    </div>
  );
}
