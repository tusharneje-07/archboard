import type { HTMLAttributes, ReactNode } from "react";
import { StickToBottom } from "use-stick-to-bottom";

type ChatContainerContentProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  children: ReactNode;
};

export function ChatContainerContent({ children, className = "", ...props }: ChatContainerContentProps) {
  return (
    <StickToBottom.Content
      {...props}
      className={`flex w-full flex-col assistant-chat-content${className ? ` ${className}` : ""}`}
    >
      {children}
    </StickToBottom.Content>
  );
}
