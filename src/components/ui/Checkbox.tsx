import type { InputHTMLAttributes } from "react";

type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

export function Checkbox(props: CheckboxProps) {
  return <input {...props} type="checkbox" className={`ui-checkbox${props.className ? ` ${props.className}` : ""}`} />;
}
