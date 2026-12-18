import { cloneElement, isValidElement, useId } from "react";
import type { ReactNode } from "react";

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
