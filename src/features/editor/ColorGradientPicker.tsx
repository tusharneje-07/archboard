import { Plus, X } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "../../components/ui/Button";
import { ColorPicker } from "../../components/ui/ColorPicker";
import { Segmented } from "../../components/ui/Segmented";
import { Slider } from "../../components/ui/Slider";
import { Text } from "../../components/ui/Text";
import { makeGradient, parseGradient, spaceGradientColors } from "../../lib/gradients";
import type { LinearGradient } from "../../lib/gradients";
import { Field } from "./InspectorField";

export { parseGradient as gradientValues } from "../../lib/gradients";

export function ColorGradientPicker({
  value,
  opacity = 100,
  onChange,
}: {
  value: string;
  opacity?: number;
  onChange: (color: string, opacity: number) => void;
}) {
  const gradient = parseGradient(value);
  const [savedGradient, setSavedGradient] = useState<LinearGradient>(
    gradient ?? { angle: 90, stops: spaceGradientColors([value === "transparent" ? "#FFFFFF" : value, "#4285A5"]) },
  );
  const angleControlId = useId();
  const currentGradient = gradient ?? savedGradient;
  const start = gradient?.stops[0]?.color ?? value;
  const isGradient = gradient !== null;

  const updateGradient = (next: LinearGradient) => {
    setSavedGradient(next);
    onChange(makeGradient(next), opacity);
  };

  return (
    <div className="color-gradient-picker grid gap-2 [&>.segmented]:flex [&>.segmented]:min-h-8 [&>.segmented]:w-full [&>.segmented]:min-w-0">
      <Segmented label="Color or gradient">
        <button
          type="button"
          className={`[.color-gradient-picker>.segmented>&]:w-auto [.color-gradient-picker>.segmented>&]:min-w-0 [.color-gradient-picker>.segmented>&]:flex-1 [.color-gradient-picker>.segmented>&]:overflow-hidden [.color-gradient-picker>.segmented>&]:[padding-inline:0] [.color-gradient-picker>.segmented>&]:text-ui-9! [.color-gradient-picker>.segmented>&]:tracking-[-0.25px] [.color-gradient-picker>.segmented>&]:whitespace-nowrap color-gradient-choice${!isGradient ? " active" : ""}`}
          aria-pressed={!isGradient}
          onClick={() => {
            if (gradient) {
              setSavedGradient(gradient);
            }
            onChange(start, opacity);
          }}
        >
          Color
        </button>
        <button
          type="button"
          className={`[.color-gradient-picker>.segmented>&]:w-auto [.color-gradient-picker>.segmented>&]:min-w-0 [.color-gradient-picker>.segmented>&]:flex-1 [.color-gradient-picker>.segmented>&]:overflow-hidden [.color-gradient-picker>.segmented>&]:[padding-inline:0] [.color-gradient-picker>.segmented>&]:text-ui-9! [.color-gradient-picker>.segmented>&]:tracking-[-0.25px] [.color-gradient-picker>.segmented>&]:whitespace-nowrap color-gradient-choice${isGradient ? " active" : ""}`}
          aria-pressed={isGradient}
          onClick={() =>
            updateGradient({
              ...currentGradient,
              stops: currentGradient.stops.map((stop, index) =>
                index === 0 ? { ...stop, color: value === "transparent" ? "#FFFFFF" : start } : stop,
              ),
            })
          }
        >
          Gradient
        </button>
      </Segmented>
      <div
        className="flex min-h-11 items-center rounded-(--ui-radius) border border-(--control-border) bg-(--surface-control) px-2 py-ui-5"
        aria-hidden="true"
      >
        <div
          className="h-8 w-full rounded-(--ui-radius) border border-(--control-border)"
          style={{ background: value, opacity: opacity / 100 }}
        />
      </div>
      <div className="color-gradient-stops flex min-w-0 flex-wrap gap-2 [&>*]:min-w-[min(100%,140px)] [&>*]:flex-1">
        {isGradient ? (
          gradient.stops.map((stop, index) => (
            <div key={index} className="grid min-w-0 gap-1">
              <Field label={`Color ${index + 1}`}>
                <ColorPicker
                  value={stop.color}
                  showOpacity={false}
                  onChange={(color) =>
                    updateGradient({
                      ...gradient,
                      stops: gradient.stops.map((entry, stopIndex) =>
                        stopIndex === index ? { ...entry, color } : entry,
                      ),
                    })
                  }
                />
              </Field>
              {gradient.stops.length > 2 && (
                <Button
                  variant="ghost"
                  size="compact"
                  aria-label={`Remove color ${index + 1}`}
                  onClick={() =>
                    updateGradient({
                      ...gradient,
                      stops: spaceGradientColors(
                        gradient.stops.filter((_, stopIndex) => stopIndex !== index).map((entry) => entry.color),
                      ),
                    })
                  }
                >
                  <X size={12} aria-hidden="true" /> Remove
                </Button>
              )}
            </div>
          ))
        ) : (
          <div>
            <Field label="Color">
              <ColorPicker value={value} opacity={opacity} onChange={onChange} />
            </Field>
          </div>
        )}
      </div>
      {isGradient && (
        <>
          <Button
            variant="secondary"
            size="compact"
            onClick={() =>
              updateGradient({
                ...gradient,
                stops: spaceGradientColors([...gradient.stops.map((stop) => stop.color), "#FFFFFF"]),
              })
            }
          >
            <Plus size={14} aria-hidden="true" /> Add color
          </Button>
          <div className="grid min-w-0 grid-cols-[auto_minmax(30px,_1fr)_72px] items-center gap-2 [&>.ui-slider]:m-0 [&>.ui-slider]:w-full [&>.ui-slider]:min-w-0 [&>label]:text-ui-10 [&>label]:text-(--text-secondary)">
            <label htmlFor={angleControlId}>Angle</label>
            <Slider
              id={angleControlId}
              min="0"
              max="360"
              step="1"
              value={gradient.angle}
              onChange={(event) => updateGradient({ ...gradient, angle: Number(event.target.value) })}
            />
            <div className="relative min-w-0 [&>span]:pointer-events-none [&>span]:absolute [&>span]:top-[50%] [&>span]:right-2 [&>span]:[transform:translateY(-50%)] [&>span]:text-ui-10 [&>span]:text-(--text-secondary)">
              <Text
                variant="suffix"
                aria-label="Gradient angle"
                type="number"
                min="0"
                max="360"
                value={gradient.angle}
                onChange={(event) =>
                  updateGradient({ ...gradient, angle: Math.max(0, Math.min(360, Number(event.target.value))) })
                }
              />
              <span aria-hidden="true">°</span>
            </div>
          </div>
          <Field label="Opacity">
            <Slider
              min="0"
              max="100"
              value={opacity}
              onChange={(event) => onChange(value, Number(event.target.value))}
            />
            <b>{opacity}%</b>
          </Field>
        </>
      )}
    </div>
  );
}
