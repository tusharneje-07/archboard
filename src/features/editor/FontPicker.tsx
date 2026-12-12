import { Check, ChevronDown, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { z } from "zod";

import { Button } from "../../components/ui/Button";
import { Select } from "../../components/ui/Select";
import { Text } from "../../components/ui/Text";
import { isDomNode } from "../../lib/dom";
import type { GoogleFont } from "../../lib/googleFonts";
import {
  BUILT_IN_FONTS,
  loadGoogleFontCatalog,
  loadGoogleFontStylesheets,
  visibleGoogleFonts,
} from "../../lib/googleFonts";

type FontPickerProps = {
  value: string;
  onChange: (value: string) => void;
  "aria-labelledby"?: string;
};

type FontCategory = "all" | "sans-serif" | "serif" | "monospace" | "display" | "handwriting";

const POPOVER_WIDTH = 360;
const POPOVER_HEIGHT = 540;

function getPopoverPosition(root: HTMLDivElement) {
  const rect = root.getBoundingClientRect();
  const left = Math.max(12, Math.min(window.innerWidth - POPOVER_WIDTH - 12, rect.right - POPOVER_WIDTH));
  const top =
    rect.bottom + POPOVER_HEIGHT + 12 <= window.innerHeight
      ? rect.bottom + 8
      : Math.max(12, rect.top - POPOVER_HEIGHT - 8);
  return { left, top };
}

export function FontPicker({ value, onChange, "aria-labelledby": labelledBy }: FontPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<FontCategory>("all");
  const [fonts, setFonts] = useState<Array<GoogleFont>>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [popoverPosition, setPopoverPosition] = useState({ left: 12, top: 12 });
  const root = useRef<HTMLDivElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);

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
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
      }
    };
    const reposition = () => {
      if (root.current) {
        setPopoverPosition(getPopoverPosition(root.current));
      }
    };
    document.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open || fonts.length) {
      return;
    }
    let active = true;
    void loadGoogleFontCatalog()
      .then((catalog) => {
        if (active) {
          setFonts(catalog);
        }
      })
      .catch(() => {
        if (active) {
          setLoadError("Google Fonts could not be loaded. Try again.");
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [open, fonts.length]);

  const matchingFonts = useMemo(() => visibleGoogleFonts(fonts, query, category), [category, fonts, query]);
  const matchingBuiltIns = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return BUILT_IN_FONTS.filter(
      (font) =>
        (!normalizedQuery || font.family.toLowerCase().includes(normalizedQuery)) &&
        (category === "all" || font.category === category),
    );
  }, [category, query]);
  const previewFamilies = useMemo(() => matchingFonts.slice(0, 24).map((font) => font.family), [matchingFonts]);
  const selectedGoogleFamily = BUILT_IN_FONTS.some((font) => font.family === value) ? "" : value;

  useEffect(() => {
    loadGoogleFontStylesheets([selectedGoogleFamily]);
  }, [selectedGoogleFamily]);
  useEffect(() => {
    if (open) {
      loadGoogleFontStylesheets(previewFamilies);
    }
  }, [open, previewFamilies]);

  const openPicker = () => {
    if (!root.current) {
      return;
    }
    setPopoverPosition(getPopoverPosition(root.current));
    if (!fonts.length) {
      setLoading(true);
      setLoadError("");
    }
    setOpen(true);
    window.setTimeout(() => searchInput.current?.focus(), 0);
  };

  const selectFont = (family: string, isGoogleFont: boolean) => {
    if (isGoogleFont) {
      loadGoogleFontStylesheets([family]);
    }
    onChange(family);
    setOpen(false);
    setQuery("");
  };

  return (
    <div className="font-picker relative [width:100%] [min-width:0]" ref={root}>
      <Button
        variant="bare"
        type="button"
        className="font-picker-trigger"
        style={{ fontFamily: `"${value}", sans-serif` }}
        onClick={() => (open ? setOpen(false) : openPicker())}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={labelledBy}
      >
        <span>{value}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </Button>
      {open &&
        createPortal(
          <div
            ref={popover}
            className="font-picker-popover fixed [z-index:260] flex [max-height:min(540px,_calc(100vh_-_24px))] [width:min(360px,_calc(100vw_-_24px))] flex-col overflow-hidden [border-radius:var(--ui-radius)] [box-shadow:0_20px_60px_rgb(15_48_58_/_24%)] [background:#fff] [border:1px_solid_#cbdde0]"
            style={{ left: popoverPosition.left, top: popoverPosition.top }}
          >
            <div className="font-picker-head flex items-center justify-between gap-3 [padding:14px_15px_10px] [color:#1d3f4c] [border-bottom:1px_solid_#edf2f3]">
              <strong>Fonts</strong>
              <Button
                variant="bare"
                type="button"
                className="font-picker-close"
                onClick={() => setOpen(false)}
                aria-label="Close font picker"
              >
                <X size={18} />
              </Button>
            </div>
            <label className="font-picker-search [margin:12px_12px_8px] [box-sizing:border-box] flex [height:42px] [min-height:42px] [flex:0_0_42px] items-center gap-2 [border-radius:var(--ui-radius)] [padding:0_9px] [color:#6d858c] [background:#fff] [border:1px_solid_#b9dce1] [transition:border-color_0.15s_ease,_box-shadow_0.15s_ease] focus-within:[border-color:#4a9db3] focus-within:[box-shadow:0_0_0_3px_rgb(74_157_179_/_16%)]">
              <span className="font-picker-search-icon grid flex-none [place-items:center] [color:#6d858c]">
                <Search size={18} aria-hidden="true" />
              </span>
              <Text
                ref={searchInput}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search fonts"
                aria-label="Search fonts"
                autoComplete="off"
              />
              {query && (
                <Button
                  variant="bare"
                  type="button"
                  className="font-picker-search-clear"
                  onClick={() => setQuery("")}
                  aria-label="Clear font search"
                >
                  <X size={15} />
                </Button>
              )}
            </label>
            <div className="font-picker-filter-row flex items-center justify-between gap-2 [padding:0_12px_10px]">
              <label className="font-picker-category relative flex [min-width:0] items-center [color:#3d606b]">
                <span className="sr-only absolute [margin:-1px] [height:1px] [width:1px] overflow-hidden [padding:0] whitespace-nowrap [border:0] [clip:rect(0,_0,_0,_0)]">
                  Font source
                </span>
                <Select
                  value={category}
                  onChange={(event) =>
                    setCategory(
                      z
                        .enum(["all", "sans-serif", "serif", "monospace", "display", "handwriting"])
                        .parse(event.target.value),
                    )
                  }
                >
                  <option value="all">Google fonts</option>
                  <option value="sans-serif">Sans serif</option>
                  <option value="serif">Serif</option>
                  <option value="monospace">Monospace</option>
                  <option value="display">Display</option>
                  <option value="handwriting">Handwriting</option>
                </Select>
                <ChevronDown size={14} aria-hidden="true" />
              </label>
              <span className="font-picker-count flex-none [font-size:10px] [color:#8b9da2]">
                {fonts.length ? `${fonts.length.toLocaleString()} families` : "Loading catalog"}
              </span>
            </div>
            {loadError && (
              <Button
                variant="bare"
                type="button"
                className="font-picker-error [margin:0_12px_8px] [border-radius:var(--ui-radius)] [padding:8px_9px] text-left [font-size:10px] [color:#9d5555] [background:#fff4f4] [border:1px_solid_#edc5c5]"
                onClick={() => setFonts([])}
              >
                {loadError}
              </Button>
            )}
            <div
              className="font-picker-list [min-height:120px] [scrollbar-width:thin] [overflow-y:auto] [padding:0_8px_10px]"
              role="listbox"
              aria-label="Font families"
            >
              {matchingBuiltIns.length > 0 && (
                <div className="font-picker-section grid gap-0.5">
                  <span className="font-picker-section-label flex items-baseline justify-between gap-2 [padding:4px_7px_5px] [font-size:10px] font-bold [letter-spacing:0.7px] [color:#728a91] uppercase">
                    Built-in fonts
                  </span>
                  {matchingBuiltIns.map((font) => (
                    <Button
                      variant="bare"
                      type="button"
                      role="option"
                      aria-selected={font.family === value}
                      className={`font-picker-option ${font.family === value ? "selected" : ""}`}
                      key={font.family}
                      onClick={() => selectFont(font.family, false)}
                      style={{ fontFamily: `"${font.family}", sans-serif` }}
                    >
                      <span>{font.family}</span>
                      {font.family === value && <Check size={16} aria-hidden="true" />}
                    </Button>
                  ))}
                </div>
              )}
              {matchingFonts.length > 0 && (
                <div className="font-picker-section grid gap-0.5">
                  <span className="font-picker-section-label flex items-baseline justify-between gap-2 [padding:4px_7px_5px] [font-size:10px] font-bold [letter-spacing:0.7px] [color:#728a91] uppercase">
                    Google fonts{!query && <small>Search to browse all</small>}
                  </span>
                  {matchingFonts.map((font) => (
                    <Button
                      variant="bare"
                      type="button"
                      role="option"
                      aria-selected={font.family === value}
                      className={`font-picker-option ${font.family === value ? "selected" : ""}`}
                      key={font.family}
                      onMouseEnter={() => loadGoogleFontStylesheets([font.family])}
                      onClick={() => selectFont(font.family, true)}
                      style={{ fontFamily: `"${font.family}", sans-serif` }}
                    >
                      <span>{font.family}</span>
                      {font.family === value && <Check size={16} aria-hidden="true" />}
                    </Button>
                  ))}
                </div>
              )}
              {!loading && !matchingBuiltIns.length && !matchingFonts.length && (
                <div className="font-picker-empty grid [min-height:150px] [place-items:center] p-5 text-center [font-size:12px] [color:#8b9da2]">
                  No fonts match “{query}”.
                </div>
              )}
              {loading && (
                <div className="font-picker-empty grid [min-height:150px] [place-items:center] p-5 text-center [font-size:12px] [color:#8b9da2]">
                  Loading Google Fonts…
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
