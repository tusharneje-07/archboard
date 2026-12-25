import { Button as ButtonPrimitive } from "@base-ui/react/button";
import type { ButtonHTMLAttributes } from "react";

const variants = {
  ghost:
    "bg-transparent text-(--text-primary) enabled:hover:bg-(--surface-hover) enabled:hover:text-(--button-hover-color)",
  raised:
    "border-(--border-subtle) bg-(--surface-panel) text-(--button-hover-color) shadow-[0_5px_16px_rgb(24_47_54_/_12%)] enabled:hover:shadow-[0_7px_19px_rgb(24_47_54_/_16%)] enabled:hover:bg-(--surface-hover)",
  accent:
    "border-ui-teal-520 bg-ui-teal-120 text-ui-teal-840 enabled:hover:bg-ui-teal-220 dark:border-ui-teal-740 dark:bg-ui-teal-960 dark:text-ui-teal-510 dark:enabled:hover:bg-[#34525a]",
  subtle: "border-ui-teal-420 bg-[#f3f7f7] text-ui-teal-840 enabled:hover:bg-ui-teal-120",
  menu: "border-transparent bg-transparent text-(--text-primary) enabled:hover:bg-(--surface-hover) enabled:hover:text-(--button-hover-color)",
  pill: "border-(--border-subtle) bg-(--surface-panel) text-(--control-text) enabled:hover:bg-(--surface-hover)",
  secondary:
    "border-(--border-subtle) bg-(--surface-panel) text-(--text-primary) enabled:hover:border-(--control-border-hover) enabled:hover:bg-(--surface-hover)",
  primary:
    "border-(--button-primary-background) bg-(--button-primary-background) text-white enabled:hover:border-(--button-primary-hover-background) enabled:hover:bg-(--button-primary-hover-background)",
  destructive:
    "border-(--button-danger-background) bg-(--button-danger-background) text-white enabled:hover:border-(--button-danger-hover-background) enabled:hover:bg-(--button-danger-hover-background)",
  tinted: "border-ui-teal-300 bg-ui-teal-150 text-ui-teal-840 enabled:hover:bg-ui-teal-220",
  quiet:
    "border-transparent bg-transparent text-(--text-secondary) enabled:hover:bg-(--surface-hover) enabled:hover:text-(--button-hover-color)",
  static: "border-0 bg-transparent text-(--text-primary)",
  text: "bg-transparent px-0.5 text-xs text-ui-teal-840 hover:underline dark:text-ui-teal-510",
  link: "border-transparent bg-transparent text-(--button-hover-color) underline underline-offset-2",
};
const sizes = {
  small: "min-h-8 px-2.5 text-xs",
  regular: "min-h-9 px-3 text-xs",
  compact: "min-h-[30px] px-ui-9 py-1.5 text-ui-10",
  default: "min-h-[34px] px-ui-11 py-ui-7 text-xs",
  medium: "min-h-[38px] px-[13px] text-xs",
  spacious: "min-h-11 px-4 text-xs",
  large: "min-h-[42px] px-4 py-2.5 text-sm",
};
const icons = {
  small: "size-8",
  regular: "size-9",
  compact: "size-[30px]",
  default: "size-[34px]",
  medium: "size-[38px]",
  large: "size-[42px]",
  spacious: "size-11",
};
type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> & {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  iconOnly?: boolean;
  fullWidth?: boolean;
};

export function Button({
  variant = "secondary",
  size = "default",
  iconOnly = false,
  fullWidth = false,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <ButtonPrimitive
      {...props}
      type={type}
      className={`inline-flex items-center ${fullWidth ? "w-full" : ""} ${variant === "menu" ? "justify-start text-left" : "justify-center"} gap-ui-7 ${variant === "pill" ? "rounded-full" : "rounded-(--ui-radius)"} ${variant === "ghost" || variant === "text" || variant === "static" ? "border-0" : "border"} font-semibold [transition:var(--control-transition)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-teal-670 ${variant === "static" ? "" : "enabled:active:translate-y-px"} disabled:cursor-not-allowed disabled:opacity-55 ${variants[variant]} ${iconOnly ? icons[size] + " text-xs" : variant === "text" ? "" : sizes[size]}`}
    />
  );
}
