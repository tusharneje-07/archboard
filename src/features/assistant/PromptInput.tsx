import type { HTMLAttributes, MouseEventHandler, ReactNode, RefObject } from "react";
import { createContext, useContext, useRef } from "react";

export type PromptInputContextValue = {
  value: string;
  setValue: (value: string) => void;
  maxHeight: number;
  onSubmit: () => void;
  isLoading: boolean;
  disabled: boolean;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
};

export const PromptInputContext = createContext<PromptInputContextValue | null>(null);

export function usePromptInput(): PromptInputContextValue {
  const context = useContext(PromptInputContext);
  if (!context) {
    throw new Error("Prompt input parts must be rendered inside PromptInput.");
  }
  return context;
}

export type PromptInputProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  children: ReactNode;
  value: string;
  onValueChange: (value: string) => void;
  onSubmit: () => void;
  maxHeight?: number;
  isLoading?: boolean;
  disabled?: boolean;
};

export function PromptInput({
  children,
  className = "",
  value,
  onValueChange,
  onSubmit,
  maxHeight = 240,
  isLoading = false,
  disabled = false,
  onClick,
  ...props
}: PromptInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const handleClick: MouseEventHandler<HTMLDivElement> = (event) => {
    if (!disabled) {
      textareaRef.current?.focus();
    }
    onClick?.(event);
  };

  return (
    <PromptInputContext.Provider
      value={{ value, setValue: onValueChange, maxHeight, onSubmit, isLoading, disabled, textareaRef }}
    >
      <div {...props} className={`prompt-input-root${className ? ` ${className}` : ""}`} onClick={handleClick}>
        {children}
      </div>
    </PromptInputContext.Provider>
  );
}
