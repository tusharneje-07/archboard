import type { InputHTMLAttributes, Ref } from "react";

type TextProps = InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> };

export function Text({ ref, ...props }: TextProps) {
  return <input {...props} ref={ref} className={`ui-text${props.className ? ` ${props.className}` : ""}`} />;
}
