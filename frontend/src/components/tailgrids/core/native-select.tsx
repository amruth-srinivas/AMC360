import { cn } from "@/utils/cn";
import { ChevronDown } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

const nativeSelectStyles = cva(
  "bg-input-background peer w-full appearance-none bg-none rounded-lg border border-base-300 px-4 py-2.5 pr-10 text-sm text-title-50 outline-none hover:border-gray-300 focus:border-gray-400 focus:ring-4 focus:ring-gray-200 disabled:border-base-100 disabled:text-input-disabled-text disabled:placeholder:text-input-disabled-text [&::-ms-expand]:hidden",
  {
    variants: {
      variant: {
        default: "",
        error:
          "border-input-error-focus-border focus:ring-input-error-focus-border/20",
        success:
          "border-input-success-focus-border focus:ring-input-success-focus-border/20"
      }
    },
    defaultVariants: {
      variant: "default"
    }
  }
);

type NativeSelectProps = React.ComponentProps<"select"> &
  VariantProps<typeof nativeSelectStyles> & {
    placeholder?: string;
  };

const NativeSelect = React.forwardRef<HTMLSelectElement, NativeSelectProps>(
  ({ className, children, variant, placeholder, ...props }, ref) => {
    return (
      <div className="relative w-full">
        <select
          ref={ref}
          className={cn(nativeSelectStyles({ variant }), className)}
          {...props}
        >
          {placeholder && (
            <NativeSelectOption hidden>{placeholder}</NativeSelectOption>
          )}

          {children}
        </select>

        <div className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-gray-400">
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </div>
      </div>
    );
  }
);
NativeSelect.displayName = "NativeSelect";

const NativeSelectOption = React.forwardRef<
  HTMLOptionElement,
  React.ComponentProps<"option">
>(({ className, ...props }, ref) => {
  return <option ref={ref} className={className} {...props} />;
});
NativeSelectOption.displayName = "NativeSelectOption";

const NativeSelectOptGroup = React.forwardRef<
  HTMLOptGroupElement,
  React.ComponentProps<"optgroup">
>(({ className, ...props }, ref) => {
  return <optgroup ref={ref} className={className} {...props} />;
});
NativeSelectOptGroup.displayName = "NativeSelectOptGroup";

export { NativeSelect, NativeSelectOptGroup, NativeSelectOption };
