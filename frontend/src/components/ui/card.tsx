import { Card as PrimeCard } from "primereact/card";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "../../lib/utils";

/** PrimeReact Card. Layout classes from callers are applied to the content area. */
export function Card({ children, className }: ComponentProps<"div">) {
  const tokens = (className ?? "").split(/\s+/).filter(Boolean);
  const outer = tokens.filter((t) => /^(?:[a-z]+:)?(?:-?m[trblxy]?-|col-span|w-|min-w-|max-w-|h-full|self-|overflow-)/.test(t));
  const inner = tokens.filter(
    (t) => !outer.includes(t) && !/^(rounded|border|bg-|shadow|p-0$)/.test(t),
  );
  return (
    <PrimeCard className={cn("ui-card", outer)} pt={{ content: { className: cn("ui-card-content", inner) } }}>
      {children}
    </PrimeCard>
  );
}

export function CardHeader({ children, className }: ComponentProps<"div">) {
  return <div className={cn("ui-card-header", className)}>{children}</div>;
}

export function CardTitle({ children, className }: ComponentProps<"div">) {
  return <div className={cn("ui-card-title", className)}>{children}</div>;
}

export function CardDescription({ children, className }: ComponentProps<"div">) {
  return <div className={cn("mt-0.5 text-xs text-gray-500", className)}>{children}</div>;
}

export function CardAction({ children, className }: ComponentProps<"div">) {
  return <div className={cn("flex items-center gap-2", className)}>{children}</div>;
}

export function CardContent({ children, className }: ComponentProps<"div">) {
  return <div className={cn("p-4 text-gray-700", className)}>{children}</div>;
}

export function CardFooter({ children, className }: ComponentProps<"div">) {
  return <div className={cn("border-t border-gray-200 bg-gray-50 px-4 py-3", className)}>{children}</div>;
}

/** Titled section built on PrimeReact Card. */
export function Section({
  title,
  meta,
  action,
  children,
  className,
  flush = false,
}: {
  title: ReactNode;
  meta?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  flush?: boolean;
}) {
  return (
    <PrimeCard className={cn("ui-card min-w-0", className)} pt={{ content: { className: "ui-card-content h-full" } }}>
      <div className="ui-card-header flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="ui-card-title truncate">{title}</h2>
          {meta !== undefined && meta !== null ? <span className="ui-count">{meta}</span> : null}
        </div>
        {action ? <div className="flex shrink-0 items-center gap-2 text-xs">{action}</div> : null}
      </div>
      <div className={cn("min-h-0 flex-1", !flush && "p-4")}>{children}</div>
    </PrimeCard>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="ui-page-title">{title}</h1>
        {description ? <p className="mt-1 text-[13px] text-gray-500">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({ icon = "pi pi-inbox", text }: { icon?: string; text: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-8 text-center text-[13px] text-gray-500">
      <i className={cn(icon, "text-lg text-gray-400")} aria-hidden />
      <span>{text}</span>
    </div>
  );
}
