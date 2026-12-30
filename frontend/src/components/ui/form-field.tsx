import type { LucideIcon } from "lucide-react";
import { forwardRef, useId, type ComponentPropsWithoutRef, type ReactNode } from "react";

import { cn } from "../../lib/utils";
import { FieldContext } from "./field-context";
import { Input } from "./input";

export function FormField({
  label,
  error,
  hint,
  required,
  children,
  className,
}: {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  /** Accepted for compatibility; form fields are rendered without decorative icons. */
  icon?: LucideIcon;
  iconAlign?: "center" | "top";
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <FieldContext.Provider value={{ id, invalid: Boolean(error) }}>
      <div className={cn("ui-field flex flex-col gap-1.5", error && "ui-field-invalid", className)}>
        <label htmlFor={id} className="ui-label">
          {label}
          {required ? <span className="ml-0.5 text-red-600" aria-hidden>*</span> : null}
        </label>
        <div className="min-h-0 flex-1">{children}</div>
        {error ? (
          <small className="p-error text-xs">{error}</small>
        ) : hint ? (
          <small className="text-xs text-gray-500">{hint}</small>
        ) : null}
      </div>
    </FieldContext.Provider>
  );
}

export const IconInput = forwardRef<HTMLInputElement, ComponentPropsWithoutRef<typeof Input>>(
  function IconInput(props, ref) {
    return <Input ref={ref} {...props} />;
  },
);

export function FormSection({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="px-5 py-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[13.5px] font-semibold text-gray-900">{title}</h3>
          {description ? <p className="mt-0.5 text-xs text-gray-500">{description}</p> : null}
        </div>
        {action}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}
