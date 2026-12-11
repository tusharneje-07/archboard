import type { InputHTMLAttributes } from "react";

type RadioProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

export function Radio(props: RadioProps) {
  return <input {...props} type="radio" className={`ui-radio${props.className ? ` ${props.className}` : ""}`} />;
}
