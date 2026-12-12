import type { HTMLAttributes, ReactNode } from "react";

import { Button } from "../../components/ui/Button";

type PromptInputActionsProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  children: ReactNode;
};

export function PromptInputActions({ children, className = "", ...props }: PromptInputActionsProps) {
  return (
    <div {...props} className={`prompt-input-actions${className ? ` ${className}` : ""}`}>
      {children}
    </div>
  );
}

type PromptInputActionProps = {
  label: string;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  className?: string;
  type?: "button" | "submit";
};

export function PromptInputAction({
  label,
  children,
  onClick,
  disabled,
  pressed,
  className = "",
  type = "button",
}: PromptInputActionProps) {
  return (
    <Button
      variant="bare"
      type={type}
      className={`assistant-tooltip-button relative [display:inline-grid] [height:32px] [width:32px] [flex:0_0_32px] cursor-pointer [place-items:center] [border-radius:var(--ui-radius)] [padding:0] [color:#607780] [background:transparent] [border:1px_solid_transparent] focus-visible:[outline:2px_solid_#78bcc6] focus-visible:[outline-offset:2px] disabled:cursor-not-allowed disabled:[opacity:0.45] motion-reduce:[transition:none] ${className}`}
      aria-label={label}
      {...(pressed === undefined ? {} : { "aria-pressed": pressed })}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
      <span
        className="assistant-tooltip [pointer-events:none] absolute [right:0] [bottom:calc(100%_+_7px)] [z-index:8] [width:max-content] [max-width:220px] [transform:translateY(3px)] [border-radius:var(--ui-radius)] [padding:6px_8px] [font-size:10px] [line-height:1.3] font-medium [color:#fff] [opacity:0] [box-shadow:0_3px_10px_rgb(23_49_61_/_18%)] [background:#203b45] [transition:opacity_0.12s,_transform_0.12s]"
        role="tooltip"
      >
        {label}
      </span>
    </Button>
  );
}
