import { memo } from "react";

import { Button } from "../../components/ui/Button";
import { themes } from "../diagram/editorModel";
import type { Theme } from "../diagram/types";

export const ThemePanel = memo(function ThemePanel({ apply }: { apply: (theme: Theme) => void }) {
  return (
    <div className="theme-grid grid [grid-template-columns:repeat(2,_1fr)] gap-1.5 [overflow-y:auto] pb-2.5">
      {themes.map((theme) => (
        <Button
          variant="bare"
          type="button"
          className="theme-swatch flex items-center [gap:7px] [padding:6px_4px] text-left hover:[background:#f1f7f8]"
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
          <small>{theme.name}</small>
        </Button>
      ))}
    </div>
  );
});
