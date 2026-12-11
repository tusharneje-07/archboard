import type { ReactNode } from "react";

type SegmentedProps = {
  children: ReactNode;
  label: string;
  className?: string;
};

export function Segmented({ children, label, className = "" }: SegmentedProps) {
  return (
    <div className={`ui-segmented${className ? ` ${className}` : ""}`} role="group" aria-label={label}>
      {children}
    </div>
  );
}
