import type { ButtonHTMLAttributes, ReactNode } from "react";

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
    <button
      {...props}
      type={type === "submit" ? "submit" : type === "reset" ? "reset" : "button"}
      className={`${variantClass}${iconOnly ? " ui-button-icon" : ""}${className ? ` ${className}` : ""}`}
    >
      {children}
    </button>
  );
}
