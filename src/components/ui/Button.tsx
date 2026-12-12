import { Button as ButtonPrimitive } from "@base-ui/react/button";
import type { ButtonHTMLAttributes, ReactNode } from "react";

// Toolcraft's source controls use Base UI primitives; see https://github.com/pixel-point/toolcraft.

type ButtonVariant = "bare" | "primary" | "secondary" | "destructive";
type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> & {
  children: ReactNode;
  variant?: ButtonVariant;
  iconOnly?: boolean;
  className?: string;
};

export function Button({
  children,
  variant = "secondary",
  iconOnly = false,
  className = "",
  type = "button",
  ...props
}: ButtonProps) {
  const variantClass = variant === "bare" ? "ui-button-bare" : `ui-button ui-button-${variant}`;
  return (
    <ButtonPrimitive
      {...props}
      type={type === "submit" ? "submit" : type === "reset" ? "reset" : "button"}
      className={`${variantClass}${iconOnly ? " ui-button-icon" : ""}${className ? ` ${className}` : ""}`}
    >
      {children}
    </ButtonPrimitive>
  );
}
