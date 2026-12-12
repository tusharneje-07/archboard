import type { HTMLAttributes } from "react";

type ChatContainerScrollAnchorProps = HTMLAttributes<HTMLDivElement>;

export function ChatContainerScrollAnchor({ className = "", ...props }: ChatContainerScrollAnchorProps) {
  return (
    <div {...props} className={`assistant-chat-scroll-anchor${className ? ` ${className}` : ""}`} aria-hidden="true" />
  );
}
