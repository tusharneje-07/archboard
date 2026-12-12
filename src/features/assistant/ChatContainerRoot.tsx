import type { HTMLAttributes, ReactNode, Ref } from "react";
import { StickToBottom } from "use-stick-to-bottom";
import type { StickToBottomContext } from "use-stick-to-bottom";

type ChatContainerRootProps = Omit<HTMLAttributes<HTMLDivElement>, "children" | "role"> & {
  children: ReactNode;
  contextRef?: Ref<StickToBottomContext>;
};

export function ChatContainerRoot({ children, className = "", contextRef, ...props }: ChatContainerRootProps) {
  return (
    <StickToBottom
      {...props}
      className={`flex overflow-y-auto${className ? ` ${className}` : ""}`}
      role="log"
      resize="smooth"
      initial="instant"
      {...(contextRef ? { contextRef } : {})}
    >
      {children}
    </StickToBottom>
  );
}
