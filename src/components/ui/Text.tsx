import { Input as InputPrimitive } from "@base-ui/react/input";
import type { InputHTMLAttributes, Ref } from "react";

// Toolcraft's source controls use Base UI primitives; see https://github.com/pixel-point/toolcraft.

type TextProps = InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> };

export function Text({ ref, ...props }: TextProps) {
  return <InputPrimitive {...props} ref={ref} className={`ui-text${props.className ? ` ${props.className}` : ""}`} />;
}
