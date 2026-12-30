import { cloneElement, isValidElement, useId } from "react";
import type { ReactNode } from "react";

export function Field({ label, children }: { label: string; children: ReactNode }) {
  const labelId = useId();
  const control = isValidElement<{ "aria-labelledby"?: string }>(children)
    ? cloneElement(children, { "aria-labelledby": labelId })
    : children;
  return (
    <div className="field grid [min-width:0] gap-1.5 text-ui-10 [color:#788e95] [&_b]:font-normal [&_b]:text-ui-slate-150 [&_b]:[font:var(--text-ui-10)_'Google_Sans',_monospace] dark:[&>span]:text-(--text-secondary) [.color-gradient-stops>&]:min-w-0 [.color-row-gradient>&]:min-w-[min(100%,140px)] [.color-row-gradient>&]:flex-1 [.color-row-gradient>&]:[row-gap:8px] [.color-row-gradient>&:first-child]:basis-full [.color-row-gradient>&:first-child]:pb-3 [.color-row-gradient>&:first-child]:[border-bottom:1px_solid_var(--border-subtle)] [.color-row-solid>&]:min-w-[min(100%,140px)] [.color-row-solid>&]:flex-1 [.color-row-solid>&:has(.color-gradient-picker)]:basis-full [.line-style-row_&>span]:whitespace-nowrap">
      <span id={labelId}>{label}</span>
      {control}
    </div>
  );
}

export function SectionLabel({
  children,
  subtle = false,
  onClick,
  expanded,
}: {
  children: ReactNode;
  subtle?: boolean;
  onClick?: () => void;
  expanded?: boolean;
}) {
  const className = subtle
    ? `pt-0.5 text-ui-10 font-semibold text-ui-slate-150 dark:text-[#a6babf] ${onClick ? "inline-flex items-center gap-ui-9 [background:transparent] [border:0] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-teal-670" : ""}`
    : `section-label ${onClick ? "flex items-center gap-ui-9 tracking-[0.9px] text-[#58747d] uppercase [font:600_11px_'Google_Sans',_monospace] dark:text-(--text-secondary) [&::after]:hidden [background:transparent] [border:0] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-teal-670" : "mt-ui-5 flex items-center gap-ui-9 pt-ui-11 tracking-[0.9px] text-[#58747d] uppercase [font:600_11px_'Google_Sans',_monospace] dark:text-(--text-secondary) [&::after]:hidden"}`;
  if (onClick) {
    return (
      <button type="button" className={className} aria-expanded={expanded} onClick={onClick}>
        {children}
      </button>
    );
  }
  return <div className={className}>{children}</div>;
}

export function InspectorTabButton({
  children,
  active,
  onClick,
}: {
  children: ReactNode;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className="rounded-none border-b-2 border-transparent pb-ui-9 text-ui-12 leading-[18px] font-semibold text-(--text-secondary) capitalize hover:border-ui-teal-520 aria-selected:border-ui-teal-760"
    >
      {children}
    </button>
  );
}
