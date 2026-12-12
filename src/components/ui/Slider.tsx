import { Slider as SliderPrimitive } from "@base-ui/react/slider";
import type { InputHTMLAttributes } from "react";

// Toolcraft's source controls use Base UI primitives; see https://github.com/pixel-point/toolcraft.

type SliderChangeEvent = { target: { value: string } };

type SliderProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "min" | "max" | "step" | "value" | "defaultValue" | "onChange"
> & {
  min?: string | number;
  max?: string | number;
  step?: string | number;
  value?: string | number;
  defaultValue?: string | number;
  onChange?: (event: SliderChangeEvent) => void;
};

export function Slider({
  min = 0,
  max = 100,
  step = 1,
  value,
  defaultValue,
  onChange,
  className = "",
  disabled,
  name,
  id,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: SliderProps) {
  const minimum = Number(min);
  const maximum = Number(max);
  const increment = Number(step);

  return (
    <SliderPrimitive.Root<number>
      {...(value === undefined ? {} : { value: Number(value) })}
      {...(defaultValue === undefined ? {} : { defaultValue: Number(defaultValue) })}
      min={minimum}
      max={maximum}
      step={increment}
      thumbAlignment="edge"
      disabled={disabled}
      name={name}
      id={id}
      onValueChange={(nextValue) => {
        onChange?.({ target: { value: String(nextValue) } });
      }}
      className={`ui-slider${className ? ` ${className}` : ""}`}
    >
      <SliderPrimitive.Control className="ui-slider-control" aria-label={ariaLabel} aria-labelledby={ariaLabelledBy}>
        <SliderPrimitive.Track className="ui-slider-track">
          <SliderPrimitive.Indicator className="ui-slider-indicator" />
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb className="ui-slider-thumb" />
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  );
}
