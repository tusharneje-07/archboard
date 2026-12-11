import type { InputHTMLAttributes } from "react";

type SliderProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

export function Slider(props: SliderProps) {
  return <input {...props} type="range" className={`ui-slider${props.className ? ` ${props.className}` : ""}`} />;
}
