import { ChevronDown, ChevronRight } from "lucide-react";
import { Children, Fragment, isValidElement, useState } from "react";
import type { ReactElement, ReactNode } from "react";

import { SectionLabel } from "./InspectorField";

type SectionLabelProps = { children: ReactNode; subtle?: boolean };

const sectionStoragePrefix = "archboard:inspector-section:v1:";

function readSectionCollapsed(sectionKey: string, defaultCollapsed: boolean) {
  try {
    const stored = globalThis.localStorage?.getItem(`${sectionStoragePrefix}${sectionKey}`);
    return stored === "collapsed" ? true : stored === "expanded" ? false : defaultCollapsed;
  } catch {
    return defaultCollapsed;
  }
}

function writeSectionCollapsed(sectionKey: string, collapsed: boolean) {
  try {
    globalThis.localStorage?.setItem(`${sectionStoragePrefix}${sectionKey}`, collapsed ? "collapsed" : "expanded");
  } catch {
    // Storage may be disabled or full; sections remain usable for this session.
  }
}

export function useInspectorSectionState(sectionKey: string, defaultCollapsed = false) {
  const [collapsed, setCollapsed] = useState(() => readSectionCollapsed(sectionKey, defaultCollapsed));
  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    writeSectionCollapsed(sectionKey, next);
  };
  return [collapsed, toggle] as const;
}

function flattenInspectorChildren(children: ReactNode): Array<ReactNode> {
  return Children.toArray(children).flatMap((child) => {
    if (isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment) {
      return flattenInspectorChildren(child.props.children);
    }
    return [child];
  });
}

function InspectorSection({
  title,
  children,
  subtle,
  sectionKey,
}: {
  title: ReactNode;
  children: ReactNode;
  subtle?: boolean;
  sectionKey: string;
}) {
  const [collapsed, toggle] = useInspectorSectionState(sectionKey);
  return (
    <section className="grid [min-width:0] gap-ui-9 border-b border-(--border-subtle) pb-ui-9">
      <SectionLabel {...(subtle === undefined ? {} : { subtle })} onClick={toggle} expanded={!collapsed}>
        {title} {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
      </SectionLabel>
      {!collapsed && <div className="grid [min-width:0] gap-3.5 [&>*]:min-w-0">{children}</div>}
    </section>
  );
}

function sectionedChildren(children: ReactNode, storageKey: string) {
  const nodes = flattenInspectorChildren(children);
  const result: Array<ReactNode> = [];
  let title: ReactElement<SectionLabelProps> | undefined;
  let content: Array<ReactNode> = [];
  let index = 0;
  const flush = () => {
    if (title) {
      const sectionIndex = index++;
      result.push(
        <InspectorSection
          key={title.key ?? `section-${sectionIndex}`}
          sectionKey={`${storageKey}:${sectionIndex}:${String(title.props.children)}`}
          title={title.props.children}
        >
          {content}
        </InspectorSection>,
      );
      title = undefined;
      content = [];
    } else {
      result.push(...content);
      content = [];
    }
  };

  for (const node of nodes) {
    if (isValidElement<SectionLabelProps>(node) && node.type === SectionLabel) {
      flush();
      title = node;
    } else {
      content.push(node);
    }
  }
  flush();
  return result;
}
export function EditorError({ children }: { children: ReactNode }) {
  return (
    <p className="m-0 rounded-(--ui-radius) bg-ui-rose-40 p-[8px_9px] text-ui-rose-110 [border:1px_solid_var(--color-ui-rose-50)] [font:var(--text-ui-10)_/_1.4_'Google_Sans',_monospace]">
      {children}
    </p>
  );
}
export function EditorHint({ children }: { children: ReactNode }) {
  return (
    <p className="helper [margin:-5px_0_0] text-ui-10 [line-height:1.55] text-ui-slate-90 dark:text-(--text-secondary) [.import-dialog>&]:m-[14px_0] [.live-share-panel>&]:m-[0_0_13px] [.share-panel>&]:m-[5px_0_0]">
      {children}
    </p>
  );
}
export function InspectorColumns({ children }: { children: ReactNode }) {
  return <div className="grid [min-width:0] [grid-template-columns:1fr_1fr] gap-ui-9">{children}</div>;
}
export function InspectorContent({ children, storageKey }: { children: ReactNode; storageKey: string }) {
  return (
    <div className="inspector-content grid [min-width:0] [scrollbar-width:none] gap-3.5 [overflow-x:hidden] [overflow-y:auto] pb-2.5 [&::-webkit-scrollbar]:hidden [&>*]:min-w-0 [.inspector-scroll_&]:overflow-visible [.inspector-scroll_&]:pb-0">
      {sectionedChildren(children, storageKey)}
    </div>
  );
}
