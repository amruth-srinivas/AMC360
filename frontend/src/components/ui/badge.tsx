import { Tag, type TagProps } from "primereact/tag";
import type { HTMLAttributes } from "react";

import { cn, formatLabel } from "../../lib/utils";

export type BadgeVariant = "success" | "warning" | "danger" | "info" | "neutral";

const severity: Record<BadgeVariant, TagProps["severity"]> = {
  success: "success",
  warning: "warning",
  danger: "danger",
  info: "info",
  neutral: "secondary",
};

export function Badge({
  className,
  variant = "neutral",
  pulse = false,
  format = false,
  children,
}: HTMLAttributes<HTMLSpanElement> & {
  variant?: BadgeVariant;
  pulse?: boolean;
  format?: boolean;
}) {
  const content = format && typeof children === "string" ? formatLabel(children) : children;
  return (
    <Tag severity={severity[variant]} className={cn("ui-tag", `ui-tag-${variant}`, className?.includes("capitalize") && "capitalize")}>
      <span className={cn("ui-tag-dot", pulse && "animate-pulse")} aria-hidden />
      {content}
    </Tag>
  );
}
