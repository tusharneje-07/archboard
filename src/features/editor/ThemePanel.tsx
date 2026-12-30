import { memo } from "react";

import { themes } from "../diagram/editorModel";
import { SloppinessIcon } from "../diagram/ShapeQuickToolbar";
import { SLOPPINESS_OPTIONS } from "../diagram/sloppiness";
import type { Sloppiness } from "../diagram/sloppiness";
import type { Theme } from "../diagram/types";
import { SectionLabel } from "./InspectorField";

export const ThemePanel = memo(function ThemePanel({
  apply,
  sloppiness = 0,
  onSloppinessChange,
}: {
  apply: (theme: Theme) => void;
  sloppiness?: Sloppiness;
  onSloppinessChange?: (sloppiness: Sloppiness) => void;
}) {
  return (
    <div className="grid gap-3">
      <div className="grid [grid-template-columns:repeat(2,_1fr)] gap-1.5 [overflow-y:auto] pb-2.5 [.inspector-scroll_&]:overflow-visible [.inspector-scroll_&]:pb-0">
        {themes.map((theme) => (
          <button
            type="button"
            className="flex items-center gap-ui-7 [padding:6px_4px] text-left hover:bg-(--surface-hover) [&_span]:h-[27px] [&_span]:w-[27px] [&_span]:[flex:0_0_27px] [&_span]:[border:2px_solid] [&_span.is-transparent]:border-[#b9c4c6] [&_span.is-transparent]:bg-[#fff] [&_span.is-transparent]:[background-image:linear-gradient(45deg,_#dfe4e5_25%,_transparent_25%),_linear-gradient(-45deg,_#dfe4e5_25%,_transparent_25%),_linear-gradient(45deg,_transparent_75%,_#dfe4e5_75%),_linear-gradient(-45deg,_transparent_75%,_#dfe4e5_75%)] [&_span.is-transparent]:[background-size:8px_8px] [&_span.is-transparent]:[background-position:0_0,_0_4px,_4px_-4px,_-4px_0]"
            key={theme.name}
            onClick={() => apply(theme)}
          >
            <span
              className={theme.fill === "transparent" ? "is-transparent" : ""}
              style={{
                background: theme.fill === "transparent" ? undefined : theme.fill,
                borderColor: theme.border,
                color: theme.text,
              }}
            />
            <small className="text-ui-9 leading-[1.2] text-(--text-secondary)">{theme.name}</small>
          </button>
        ))}
      </div>
      {onSloppinessChange && (
        <div className="grid gap-2 border-t border-(--border-subtle) pt-3">
          <SectionLabel>Sloppiness</SectionLabel>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Shape sloppiness">
            {SLOPPINESS_OPTIONS.map(({ value, label }) => {
              const active = sloppiness === value;
              return (
                <button
                  key={value}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={active}
                  onClick={() => onSloppinessChange(value)}
                  className={`grid h-10 place-items-center rounded-(--ui-radius) border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--control-border-hover) ${active ? "border-ui-teal-540 bg-ui-teal-150 text-ui-teal-880 dark:border-ui-teal-810 dark:bg-ui-teal-950 dark:text-ui-teal-480" : "border-(--control-border) bg-(--surface-control) text-(--text-secondary) hover:border-(--control-border-hover) hover:text-(--text-primary)"}`}
                >
                  <SloppinessIcon value={value} />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
});
