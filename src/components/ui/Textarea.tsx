import type { Ref, TextareaHTMLAttributes } from "react";

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> };

export function Textarea({ ref, ...props }: TextareaProps) {
  return <textarea {...props} ref={ref} className={`ui-textarea${props.className ? ` ${props.className}` : ""}`} />;
}
