import { CodeJar } from "codejar";
import { useEffect, useRef } from "react";

type CodeJarEditorProps = {
  value: string;
  onChange: (value: string) => void;
  onReady?: (element: HTMLDivElement) => void;
  readOnly?: boolean;
  className?: string;
  ariaLabel: string;
};

export function CodeJarEditor({ value, onChange, onReady, readOnly = false, className, ariaLabel }: CodeJarEditorProps) {
  const elementRef = useRef<HTMLDivElement>(null);
  const jarRef = useRef<ReturnType<typeof CodeJar> | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    const jar = CodeJar(element, () => {}, { tab: "  " });
    jarRef.current = jar;
    jar.updateCode(value);
    jar.onUpdate((nextValue) => onChangeRef.current(nextValue));
    onReady?.(element);
    return () => {
      jar.destroy();
      jarRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (jarRef.current && jarRef.current.toString() !== value) {
      jarRef.current.updateCode(value);
    }
  }, [value]);

  useEffect(() => {
    if (elementRef.current) {
      elementRef.current.contentEditable = String(!readOnly);
      elementRef.current.setAttribute("aria-readonly", String(readOnly));
    }
  }, [readOnly]);

  return <div ref={elementRef} className={className} role="textbox" aria-label={ariaLabel} aria-multiline="true" />;
}
