import { useId, useState } from "react";

import { Button } from "../../components/ui/Button";
import { ColorPicker } from "../../components/ui/ColorPicker";
import { Segmented } from "../../components/ui/Segmented";
import { Slider } from "../../components/ui/Slider";
import { Text } from "../../components/ui/Text";
import { Field } from "./InspectorField";

const gradientPattern = /^linear-gradient\((\d+(?:\.\d+)?)deg,\s*(#[\da-f]{6})\s+0%,\s*(#[\da-f]{6})\s+100%\)$/i;

export function gradientValues(value: string): { angle: number; end: string; start: string } | null {
  const match = gradientPattern.exec(value);
  if (!match) {
    return null;
  }
  const [, angle, start, end] = match;
  if (!angle || !start || !end) {
    return null;
  }
  return { angle: Number(angle), end, start };
}

function makeGradient(angle: number, start: string, end: string): string {
  return `linear-gradient(${angle}deg, ${start.toUpperCase()} 0%, ${end.toUpperCase()} 100%)`;
}

export function ColorGradientPicker({
  value,
  opacity = 100,
  onChange,
}: {
  value: string;
  opacity?: number;
  onChange: (color: string, opacity: number) => void;
}) {
  const gradient = gradientValues(value);
  const [angle, setAngle] = useState(gradient?.angle ?? 90);
  const [end, setEnd] = useState(gradient?.end ?? "#4285A5");
  const angleControlId = useId();
  const angleValue = gradient?.angle ?? angle;
  const start = gradient?.start ?? (value === "transparent" ? "#FFFFFF" : value);
  const endColor = gradient?.end ?? end;
  const isGradient = gradient !== null;

  const updateGradient = (nextAngle: number, nextStart: string, nextEnd: string) => {
    setAngle(nextAngle);
    setEnd(nextEnd);
    onChange(makeGradient(nextAngle, nextStart, nextEnd), opacity);
  };

  return (
    <div className="color-gradient-picker grid gap-2">
      <Segmented label="Color or gradient" className="segmented flex">
        <Button
          variant="bare"
          type="button"
          className={`color-gradient-choice${!isGradient ? " active" : ""}`}
          aria-pressed={!isGradient}
          onClick={() => onChange(start, opacity)}
        >
          Color
        </Button>
        <Button
          variant="bare"
          type="button"
          className={`color-gradient-choice${isGradient ? " active" : ""}`}
          aria-pressed={isGradient}
          onClick={() => updateGradient(angleValue, start, endColor)}
        >
          Gradient
        </Button>
      </Segmented>
      {isGradient ? (
        <>
          <div
            className="color-gradient-preview"
            style={{ background: makeGradient(gradient.angle, gradient.start, gradient.end) }}
            aria-hidden="true"
          />
          <div className="color-gradient-stops grid [grid-template-columns:repeat(2,_minmax(0,_1fr))] gap-2">
            <Field label="Start color">
              <ColorPicker
                value={gradient.start}
                showValue
                onChange={(color) => updateGradient(gradient.angle, color, gradient.end)}
              />
            </Field>
            <Field label="End color">
              <ColorPicker
                value={gradient.end}
                showValue
                onChange={(color) => updateGradient(gradient.angle, gradient.start, color)}
              />
            </Field>
          </div>
          <div className="color-gradient-angle">
            <label htmlFor={angleControlId}>Angle</label>
            <Slider
              id={angleControlId}
              min="0"
              max="360"
              step="1"
              value={gradient.angle}
              onChange={(event) => updateGradient(Number(event.target.value), gradient.start, gradient.end)}
            />
            <div className="color-gradient-angle-value">
              <Text
                aria-label="Gradient angle"
                type="number"
                min="0"
                max="360"
                value={gradient.angle}
                onChange={(event) =>
                  updateGradient(Math.max(0, Math.min(360, Number(event.target.value))), gradient.start, gradient.end)
                }
              />
              <span aria-hidden="true">°</span>
            </div>
          </div>
        </>
      ) : (
        <ColorPicker value={value} opacity={opacity} onChange={onChange} />
      )}
    </div>
  );
}
