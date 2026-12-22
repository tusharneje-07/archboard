import { Square } from "lucide-react";
import type { KeyboardEvent, PointerEvent, ReactNode, TextareaHTMLAttributes } from "react";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { usePromptInput } from "./PromptInput";

type ShapeOption = { id: string; name: string; kind?: string };

type PromptInputTextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange" | "disabled"> & {
  highlightedTerms?: Array<string>;
  shapeOptions?: Array<ShapeOption>;
  onSelectShape?: (shape: ShapeOption) => void;
};

type ActiveMentionQuery = { start: number; end: number; query: string };

function handleSuggestionPointerDown(event: PointerEvent<HTMLDivElement>) {
  event.preventDefault();
}

function getActiveMentionQuery(
  value: string,
  caret: number,
  highlightedTerms: Array<string>,
): ActiveMentionQuery | null {
  const hashIndex = value.lastIndexOf("#", caret - 1);
  if (hashIndex < 0 || (hashIndex > 0 && /[\p{L}\p{N}_]/u.test(value[hashIndex - 1] ?? ""))) {
    return null;
  }

  const query = value.slice(hashIndex + 1, caret);
  if (/[\r\n#]/u.test(query)) {
    return null;
  }

  const normalizedQuery = query.toLocaleLowerCase();
  const isCompletedMention = highlightedTerms.some((term) => {
    const normalizedTerm = term.trim().toLocaleLowerCase();
    return (
      normalizedTerm.length > 0 &&
      normalizedQuery.startsWith(normalizedTerm) &&
      /^\s/u.test(query.slice(normalizedTerm.length))
    );
  });
  return isCompletedMention ? null : { start: hashIndex, end: caret, query };
}

function renderHighlightedTerms(value: string, terms: Array<string>): Array<ReactNode> {
  const tokens = [...new Set(terms.flatMap((term) => (term.trim() ? [`#${term}`] : [])))].sort(
    (left, right) => right.length - left.length,
  );
  const parts: Array<ReactNode> = [];
  let offset = 0;

  while (offset < value.length) {
    let nextIndex = value.length;
    let nextToken = "";
    for (const token of tokens) {
      const matchIndex = value.indexOf(token, offset);
      if (
        matchIndex >= 0 &&
        (matchIndex < nextIndex || (matchIndex === nextIndex && token.length > nextToken.length))
      ) {
        nextIndex = matchIndex;
        nextToken = token;
      }
    }
    if (!nextToken) {
      parts.push(value.slice(offset));
      break;
    }
    if (nextIndex > offset) {
      parts.push(value.slice(offset, nextIndex));
    }
    parts.push(
      <mark
        className="rounded-(--ui-radius) bg-(--button-hover-background) [box-decoration-break:clone] [font-weight:650] text-(--button-hover-color) [-webkit-box-decoration-break:clone]"
        key={`mention-${nextIndex}-${parts.length}`}
      >
        {nextToken}
      </mark>,
    );
    offset = nextIndex + nextToken.length;
  }

  return parts;
}

export function PromptInputTextarea({
  className = "",
  highlightedTerms = [],
  shapeOptions = [],
  onSelectShape,
  onKeyDown,
  onKeyUp,
  onClick,
  onSelect,
  onFocus,
  onBlur,
  onScroll,
  ...props
}: PromptInputTextareaProps) {
  const { value, setValue, maxHeight, onSubmit, disabled, textareaRef } = usePromptInput();
  const highlightRef = useRef<HTMLDivElement>(null);
  const listboxId = useId().replaceAll(":", "");
  const [caretPosition, setCaretPosition] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [dismissedQueryKey, setDismissedQueryKey] = useState<string | null>(null);
  const [inputFocused, setInputFocused] = useState(false);
  const mentionQuery = useMemo(
    () => getActiveMentionQuery(value, caretPosition, highlightedTerms),
    [value, caretPosition, highlightedTerms],
  );
  const queryKey = mentionQuery ? `${mentionQuery.start}:${mentionQuery.query}` : null;
  const matchingShapes = useMemo(() => {
    if (!mentionQuery) {
      return [];
    }
    const search = mentionQuery.query.trim().toLocaleLowerCase();
    return shapeOptions
      .filter((shape) => !search || `${shape.name} ${shape.kind ?? ""}`.toLocaleLowerCase().includes(search))
      .slice(0, 8);
  }, [mentionQuery, shapeOptions]);
  const showSuggestions = Boolean(mentionQuery && inputFocused && dismissedQueryKey !== queryKey);
  const selectedIndex = Math.min(activeIndex, Math.max(matchingShapes.length - 1, 0));

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) {
      return;
    }
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, maxHeight)}px`;
  }, [maxHeight, textareaRef, value]);

  const updateCaretPosition = (textarea: HTMLTextAreaElement) => {
    setCaretPosition(textarea.selectionStart);
  };

  const selectShape = (shape: ShapeOption) => {
    if (!mentionQuery) {
      return;
    }
    const beforeMention = value.slice(0, mentionQuery.start);
    const afterCaret = value.slice(mentionQuery.end);
    const addSpace = afterCaret.length === 0 || !/^[\s.,!?;:)\]}]/u.test(afterCaret);
    const insertion = `#${shape.name}${addSpace ? " " : ""}`;
    const nextValue = `${beforeMention}${insertion}${afterCaret}`;
    const nextCaret = beforeMention.length + insertion.length;
    setValue(nextValue);
    setCaretPosition(nextCaret);
    setActiveIndex(0);
    setDismissedQueryKey(queryKey);
    onSelectShape?.(shape);
    requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      if (textarea) {
        textarea.focus();
        textarea.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) {
      return;
    }
    if (showSuggestions && matchingShapes.length > 0 && event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % matchingShapes.length);
      return;
    }
    if (showSuggestions && matchingShapes.length > 0 && event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + matchingShapes.length) % matchingShapes.length);
      return;
    }
    if (
      showSuggestions &&
      matchingShapes.length > 0 &&
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      const shape = matchingShapes[selectedIndex];
      if (shape) {
        selectShape(shape);
      }
      return;
    }
    if (showSuggestions && event.key === "Escape") {
      event.preventDefault();
      setDismissedQueryKey(queryKey);
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      onSubmit();
    }
  };

  return (
    <div className="relative w-full min-w-0">
      <div
        ref={highlightRef}
        className="pointer-events-none absolute inset-0 z-[1] overflow-hidden p-[8px_9px] [font-family:inherit] text-ui-12 leading-[1.5] [overflow-wrap:anywhere] [word-break:break-word] whitespace-pre-wrap text-(--text-primary)"
        aria-hidden="true"
      >
        {renderHighlightedTerms(value, highlightedTerms)}
      </div>
      {showSuggestions && (
        <div
          className="absolute right-0 bottom-[calc(100%_+_8px)] left-0 z-[12] max-h-65 w-[min(340px,_calc(100vw_-_48px))] overflow-y-auto rounded-(--ui-radius) bg-(--surface-panel) p-ui-5 text-(--text-primary) shadow-[0_10px_30px_rgb(24_62_72_/_18%)] [border:1px_solid_var(--border-subtle)]"
          id={listboxId}
          role="listbox"
          aria-label="Shapes"
        >
          {matchingShapes.length > 0 ? (
            matchingShapes.map((shape, index) => (
              <div
                className={`flex min-h-9.5 cursor-pointer items-center gap-ui-9 rounded-(--ui-radius) p-[7px_9px] text-ui-12 text-(--text-primary) hover:bg-(--button-hover-background) hover:text-(--button-hover-color) [&.active]:bg-(--button-hover-background) [&.active]:text-(--button-hover-color) assistant-shape-suggestion${index === selectedIndex ? " active" : ""}`}
                id={`${listboxId}-${shape.id}`}
                key={shape.id}
                role="option"
                aria-selected={index === selectedIndex}
                onPointerDown={handleSuggestionPointerDown}
                onClick={() => selectShape(shape)}
              >
                <span
                  className="grid h-6 w-6 [flex:0_0_24px] place-items-center rounded-(--ui-radius) bg-(--surface-control) text-(--button-primary-background)"
                  aria-hidden="true"
                >
                  <Square size={15} />
                </span>
                <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{shape.name}</span>
                {shape.kind && (
                  <span className="ml-auto text-ui-9 text-(--text-secondary) uppercase">{shape.kind}</span>
                )}
              </div>
            ))
          ) : (
            <div className="p-[12px_10px] text-ui-11 text-(--text-secondary)" role="status">
              {shapeOptions.length === 0 ? "No shapes on the canvas" : "No matching shapes"}
            </div>
          )}
        </div>
      )}
      <textarea
        {...props}
        ref={textareaRef}
        value={value}
        aria-autocomplete="list"
        aria-expanded={showSuggestions}
        {...(showSuggestions ? { "aria-controls": listboxId } : {})}
        {...(showSuggestions && matchingShapes.length > 0
          ? { "aria-activedescendant": `${listboxId}-${matchingShapes[selectedIndex]?.id ?? ""}` }
          : {})}
        onChange={(event) => {
          setValue(event.target.value);
          updateCaretPosition(event.currentTarget);
          setActiveIndex(0);
          setDismissedQueryKey(null);
        }}
        onKeyDown={handleKeyDown}
        onKeyUp={(event) => {
          updateCaretPosition(event.currentTarget);
          onKeyUp?.(event);
        }}
        onClick={(event) => {
          updateCaretPosition(event.currentTarget);
          onClick?.(event);
        }}
        onFocus={(event) => {
          setInputFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setInputFocused(false);
          onBlur?.(event);
        }}
        onSelect={(event) => {
          updateCaretPosition(event.currentTarget);
          onSelect?.(event);
        }}
        onScroll={(event) => {
          if (highlightRef.current) {
            highlightRef.current.scrollTop = event.currentTarget.scrollTop;
            highlightRef.current.scrollLeft = event.currentTarget.scrollLeft;
          }
          onScroll?.(event);
        }}
        className={`[.assistant-compose_&]:relative [.assistant-compose_&]:z-[2] [.assistant-compose_&]:block [.assistant-compose_&]:max-h-35 [.assistant-compose_&]:min-h-9.5 [.assistant-compose_&]:resize-none [.assistant-compose_&]:overflow-auto [.assistant-compose_&]:bg-transparent [.assistant-compose_&]:[font-family:inherit] [.assistant-compose_&]:text-ui-12 [.assistant-compose_&]:leading-[1.5] [.assistant-compose_&]:[color:transparent] [.assistant-compose_&]:[caret-color:var(--text-primary)] [.assistant-compose_&]:[outline:0] [.assistant-compose_&]:[-webkit-text-fill-color:transparent] [.assistant-compose_&]:[border:0] [.assistant-compose_&::placeholder]:text-ui-slate-80 [.assistant-compose_&::placeholder]:[-webkit-text-fill-color:var(--color-ui-slate-80)] [.assistant-compose_&::selection]:[color:transparent] [.assistant-compose_&::selection]:[background:rgb(23_107_125_/_20%)] assistant-prompt-textarea${className ? ` ${className}` : ""}`}
        rows={1}
        disabled={disabled}
      />
    </div>
  );
}
