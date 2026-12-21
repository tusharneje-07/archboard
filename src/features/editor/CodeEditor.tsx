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

RyuseiCode.register([json(), html(), none()]);
RyuseiCode.compose({ Gutter, History, Indentation });

export function CodeEditor({ value, onChange, onReady, readOnly = false, className, ariaLabel, language = "json" }: CodeEditorProps) {
  const elementRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<RyuseiCode | null>(null);
  const syncGutterRef = useRef<(() => void) | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    const editor = new RyuseiCode({ readOnly, language });
    editor.apply(element, value);
    let gutterFrame = 0;
    const syncGutter = () => {
      if (gutterFrame) cancelAnimationFrame(gutterFrame);
      gutterFrame = requestAnimationFrame(() => {
        gutterFrame = 0;
        // Ryusei can update the rendered code chunk before its virtualized gutter.
        const gutter = editor.Editor.require("Gutter") as unknown as { update: () => void } | undefined;
        gutter?.update();
      });
    };
    syncGutterRef.current = syncGutter;
    editor.on("changed.archboard", () => {
      onChangeRef.current(editor.toString());
      syncGutter();
    });
    editorRef.current = editor;
    const editorRoot = editor.Editor.elements.root as HTMLDivElement;
    editorRoot.setAttribute("role", "textbox");
    editorRoot.setAttribute("aria-label", ariaLabel);
    editorRoot.setAttribute("aria-multiline", "true");
    editorRoot.setAttribute("aria-readonly", String(readOnly));
    const scroller = editorRoot.querySelector(".ryuseicode__scroller");
    scroller?.addEventListener("scroll", syncGutter, { passive: true });
    syncGutter();
    onReady?.(editorRoot);
    return () => {
      scroller?.removeEventListener("scroll", syncGutter);
      if (gutterFrame) cancelAnimationFrame(gutterFrame);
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
      editorRef.current.Editor.elements.root?.setAttribute("aria-readonly", String(readOnly));
    }
  }, [readOnly]);

  return (
    <div className={className}>
      <div ref={elementRef} />
    </div>
  );
}
