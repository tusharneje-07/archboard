import { Select as SelectPrimitive } from "@base-ui/react/select";
import { Children, isValidElement } from "react";
import type { ReactNode } from "react";

// Toolcraft's source controls use Base UI primitives; see https://github.com/pixel-point/toolcraft.

type SelectChangeEvent = { target: { value: string } };

type SelectProps = {
  children: ReactNode;
  value?: string | number;
  defaultValue?: string | number;
  onChange?: (event: SelectChangeEvent) => void;
  className?: string;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  id?: string;
  title?: string | undefined;
  "aria-label"?: string;
  "aria-labelledby"?: string;
};

type OptionProps = { value?: string | number; disabled?: boolean; children?: ReactNode };

export function Select({
  children,
  value,
  defaultValue,
  onChange,
  className = "",
  disabled,
  required,
  name,
  id,
  title,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: SelectProps) {
  const options = Children.toArray(children).flatMap((child) => {
    if (!isValidElement<OptionProps>(child) || child.type !== "option") {
      return [];
    }

    const optionLabel = child.props.children;
    const optionValue =
      child.props.value === undefined
        ? typeof optionLabel === "string" || typeof optionLabel === "number"
          ? String(optionLabel)
          : undefined
        : String(child.props.value);
    if (optionValue === undefined) {
      return [];
    }
    return [{ value: optionValue, label: optionLabel, disabled: child.props.disabled }];
  });

  return (
    <SelectPrimitive.Root
      items={options.map(({ value: optionValue, label }) => ({ value: optionValue, label }))}
      {...(value === undefined ? {} : { value: String(value) })}
      {...(defaultValue === undefined ? {} : { defaultValue: String(defaultValue) })}
      onValueChange={(nextValue) => {
        if (nextValue !== null) {
          onChange?.({ target: { value: nextValue } });
        }
      }}
      disabled={disabled}
      required={required}
      name={name}
      id={id}
    >
      <SelectPrimitive.Trigger
        className={`ui-select${className ? ` ${className}` : ""}`}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        title={title}
      >
        <SelectPrimitive.Value />
        <SelectPrimitive.Icon aria-hidden="true">▾</SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Positioner sideOffset={4} className="ui-select-positioner">
          <SelectPrimitive.Popup className="ui-select-popup">
            <SelectPrimitive.List>
              {options.map(({ value: optionValue, label, disabled }) => (
                <SelectPrimitive.Item
                  key={optionValue}
                  value={optionValue}
                  disabled={disabled}
                  className="ui-select-item"
                >
                  <SelectPrimitive.ItemText>{label}</SelectPrimitive.ItemText>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.List>
          </SelectPrimitive.Popup>
        </SelectPrimitive.Positioner>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
