import { Button as PrimeButton, type ButtonProps as PrimeButtonProps } from "primereact/button";
import type { ButtonHTMLAttributes } from "react";

import { cn } from "../../lib/utils";
import { layoutClasses } from "./native-bridge";

type Variant = "default" | "outline" | "ghost" | "destructive" | "secondary";
type Size = "default" | "sm" | "lg";

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "ref"> & {
  variant?: Variant;
  size?: Size;
  /** PrimeIcons class, e.g. "pi pi-plus". */
  icon?: string;
  loading?: boolean;
};

const variants: Record<Variant, Partial<PrimeButtonProps>> = {
  default: {},
  secondary: { outlined: true },
  outline: { outlined: true, severity: "secondary" },
  ghost: { text: true, severity: "secondary" },
  destructive: { severity: "danger" },
};

export function Button({
  variant = "default",
  size = "default",
  className,
  type = "button",
  icon,
  loading,
  children,
  ...props
}: ButtonProps) {
  const danger = className?.includes("text-rose");
  return (
    <PrimeButton
      {...(props as PrimeButtonProps)}
      {...variants[variant]}
      {...(danger ? { severity: "danger" as const } : {})}
      type={type}
      icon={icon}
      loading={loading}
      className={cn("ui-button", `ui-button-${variant}`, `ui-button-size-${size}`, layoutClasses(className))}
    >
      {children}
    </PrimeButton>
  );
}

export function IconButton({
  icon,
  label,
  danger = false,
  className,
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "ref"> & { icon: string; label: string; danger?: boolean }) {
  return (
    <PrimeButton
      {...(props as PrimeButtonProps)}
      type="button"
      text
      severity={danger ? "danger" : "secondary"}
      icon={icon}
      aria-label={label}
      title={label}
      className={cn("ui-button-ghost ui-icon-button", className)}
    />
  );
}
