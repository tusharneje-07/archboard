import { Square } from "lucide-react";
import type { KeyboardEvent, PointerEvent, ReactNode, TextareaHTMLAttributes } from "react";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { Textarea } from "../../components/ui/Textarea";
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
      <mark className="assistant-shape-mention" key={`mention-${nextIndex}-${parts.length}`}>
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
  const mentionQuery = getActiveMentionQuery(value, caretPosition, highlightedTerms);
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
    <div className="assistant-prompt-field">
      <div ref={highlightRef} className="assistant-prompt-highlight" aria-hidden="true">
        {renderHighlightedTerms(value, highlightedTerms)}
      </div>
      {showSuggestions && (
        <div className="assistant-shape-suggestions" id={listboxId} role="listbox" aria-label="Shapes">
          {matchingShapes.length > 0 ? (
            matchingShapes.map((shape, index) => (
              <div
                className={`assistant-shape-suggestion${index === selectedIndex ? " active" : ""}`}
                id={`${listboxId}-${shape.id}`}
                key={shape.id}
                role="option"
                aria-selected={index === selectedIndex}
                onPointerDown={handleSuggestionPointerDown}
                onClick={() => selectShape(shape)}
              >
                <span className="assistant-shape-suggestion-icon" aria-hidden="true">
                  <Square size={15} />
                </span>
                <span className="assistant-shape-suggestion-name">{shape.name}</span>
                {shape.kind && <span className="assistant-shape-suggestion-kind">{shape.kind}</span>}
              </div>
            ))
          ) : (
            <div className="assistant-shape-suggestions-empty" role="status">
              {shapeOptions.length === 0 ? "No shapes on the canvas" : "No matching shapes"}
            </div>
          )}
        </div>
      )}
      <Textarea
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
        className={`assistant-prompt-textarea${className ? ` ${className}` : ""}`}
        rows={1}
        disabled={disabled}
      />
    </div>
  );
}
