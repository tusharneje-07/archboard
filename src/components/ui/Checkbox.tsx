import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";
import { Check } from "lucide-react";

// Toolcraft's source controls use Base UI primitives; see https://github.com/pixel-point/toolcraft.

type CheckboxProps = Omit<CheckboxPrimitive.Root.Props, "onChange"> & {
  onChange?: (checked: boolean) => void;
};

export function Checkbox({ className = "", onChange, ...props }: CheckboxProps) {
  return (
    <CheckboxPrimitive.Root
      {...props}
      onCheckedChange={onChange}
      className={`ui-checkbox${className ? ` ${className}` : ""}`}
    >
      <CheckboxPrimitive.Indicator className="ui-checkbox-indicator">
        <Check size={12} aria-hidden="true" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
