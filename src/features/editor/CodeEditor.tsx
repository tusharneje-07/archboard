import { Gutter, History, html, Indentation, json, none, RyuseiCode } from "@ryusei/code";
import { useEffect, useRef } from "react";

import "@ryusei/code/dist/css/core/ryuseicode-core.min.css";
import "@ryusei/code/dist/css/themes/ryuseicode-ryusei.min.css";

type CodeEditorProps = {
  value: string;
  onChange: (value: string) => void;
  onReady?: (element: HTMLDivElement) => void;
  readOnly?: boolean;
  className?: string;
  ariaLabel: string;
  language?: "json" | "html" | "none";
};

type GutterExtension = { update: () => void };

function isGutterExtension(value: unknown): value is GutterExtension {
  return typeof value === "object" && value !== null && "update" in value && typeof value.update === "function";
}

RyuseiCode.register([json(), html(), none()]);
RyuseiCode.compose({ Gutter, History, Indentation });

export function CodeEditor({
  value,
  onChange,
  onReady,
  readOnly = false,
  className,
  ariaLabel,
  language = "json",
}: CodeEditorProps) {
  const elementRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<RyuseiCode | null>(null);
  const syncGutterRef = useRef<(() => void) | null>(null);
  const onChangeRef = useRef(onChange);
  const onReadyRef = useRef(onReady);
  const initialValueRef = useRef(value);
  const initialReadOnlyRef = useRef(readOnly);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);

  useEffect(() => {
    const element = elementRef.current;
    if (!element) {
      return;
    }
    const editor = new RyuseiCode({ readOnly: initialReadOnlyRef.current, language });
    editor.apply(element, initialValueRef.current);
    let gutterFrame = 0;
    const syncGutter = () => {
      if (gutterFrame) {
        cancelAnimationFrame(gutterFrame);
      }
      gutterFrame = requestAnimationFrame(() => {
        gutterFrame = 0;
        // Ryusei can update the rendered code chunk before its virtualized gutter.
        const gutter: unknown = editor.Editor.require("Gutter");
        if (isGutterExtension(gutter)) {
          gutter.update();
        }
      });
    };
    syncGutterRef.current = syncGutter;
    editor.on("changed.archboard", () => {
      onChangeRef.current(editor.toString());
      syncGutter();
    });
    editorRef.current = editor;
    const editorRoot = element.querySelector<HTMLDivElement>(".ryuseicode");
    if (editorRoot) {
      editorRoot.setAttribute("role", "textbox");
      editorRoot.setAttribute("aria-label", ariaLabel);
      editorRoot.setAttribute("aria-multiline", "true");
      editorRoot.setAttribute("aria-readonly", String(initialReadOnlyRef.current));
      const scroller = editorRoot.querySelector(".ryuseicode__scroller");
      scroller?.addEventListener("scroll", syncGutter, { passive: true });
      syncGutter();
      onReadyRef.current?.(editorRoot);
    }
    return () => {
      const scroller = element.querySelector(".ryuseicode__scroller");
      scroller?.removeEventListener("scroll", syncGutter);
      if (gutterFrame) {
        cancelAnimationFrame(gutterFrame);
      }
      syncGutterRef.current = null;
      editor.destroy();
      editorRef.current = null;
    };
  }, [language, ariaLabel]);

  useEffect(() => {
    if (editorRef.current && editorRef.current.toString() !== value) {
      editorRef.current.value = value;
      syncGutterRef.current?.();
    }
  }, [value]);

  useEffect(() => {
    if (editorRef.current) {
      editorRef.current.Editor.readOnly = readOnly;
      const editorRoot = elementRef.current?.querySelector<HTMLElement>(".ryuseicode");
      editorRoot?.setAttribute("aria-readonly", String(readOnly));
    }
  }, [readOnly]);

  return (
    <div className={className}>
      <div ref={elementRef} />
    </div>
  );
}
