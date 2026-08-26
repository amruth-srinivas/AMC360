import type { ChangeEvent, ComponentProps, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { Input } from "../tailgrids/core/input";
import { FieldLabel, FieldError } from "../tailgrids/core/field";
import { cn } from "../../lib/utils";

function resolveTextValue(value: unknown) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "target" in value) {
    return (value as ChangeEvent<HTMLInputElement>).target.value;
  }
  return "";
}

export function FormField({
  label,
  error,
  icon: Icon,
  iconAlign = "center",
  children,
  className,
}: {
  label: string;
  error?: string;
  icon?: LucideIcon;
  iconAlign?: "center" | "top";
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <FieldLabel className="text-xs font-medium text-gray-700">{label}</FieldLabel>
      {Icon ? (
        <div className="relative min-h-0 flex-1">
          <Icon
            className={cn(
              "pointer-events-none absolute left-3 z-10 h-4 w-4 text-gray-400",
              iconAlign === "top" ? "top-3.5" : "top-1/2 -translate-y-1/2",
            )}
            aria-hidden
          />
          <div className="h-full [&_input]:!pl-10 [&_select]:!pl-10 [&_textarea]:!pl-10">{children}</div>
        </div>
      ) : (
        <div className="min-h-0 flex-1">{children}</div>
      )}
      {error ? <FieldError>{error}</FieldError> : null}
    </div>
  );
}

export function IconInput({
  className,
  onChange,
  value,
  ...props
}: ComponentProps<typeof Input>) {
  return (
    <Input
      {...props}
      className={cn("w-full min-h-11 text-sm", className)}
      value={value ?? ""}
      onChange={(next) => onChange?.(resolveTextValue(next) as never)}
    />
  );
}
