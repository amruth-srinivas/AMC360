import { Button as PrimeButton, type ButtonProps } from "primereact/button";
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";

import { cn } from "../../lib/utils";

/** Markup-driven tables styled with the PrimeReact DataTable theme. */
export function TableContainer({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("overflow-x-auto", className)} {...props} />;
}

export function Table({ className, ...props }: HTMLAttributes<HTMLTableElement>) {
  return (
    <div className="p-datatable p-component p-datatable-hoverable-rows ui-table">
      <div className="p-datatable-wrapper">
        <table className={cn("p-datatable-table", className)} {...props} />
      </div>
    </div>
  );
}

export function TableHead({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className={cn("p-datatable-thead", className)} {...props} />;
}

export function TableHeaderRow(props: HTMLAttributes<HTMLTableRowElement>) {
  return <tr {...props} />;
}

export function TableHeaderCell(props: HTMLAttributes<HTMLTableCellElement>) {
  return <th {...props} />;
}

export function TableBody({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn("p-datatable-tbody", className)} {...props} />;
}

export function TableRow(props: HTMLAttributes<HTMLTableRowElement>) {
  return <tr {...props} />;
}

export function TableCell({
  className,
  mono,
  muted,
  ...props
}: HTMLAttributes<HTMLTableCellElement> & { mono?: boolean; muted?: boolean }) {
  return <td className={cn(mono && "font-mono !text-xs", muted && "!text-gray-500", className)} {...props} />;
}

export function TableActions({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("flex items-center justify-end gap-0.5", className)}>{children}</div>;
}

export function TableIconButton({
  label,
  variant = "default",
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; variant?: "default" | "danger" }) {
  return (
    <PrimeButton
      {...(props as ButtonProps)}
      type="button"
      text
      severity={variant === "danger" ? "danger" : "secondary"}
      aria-label={label}
      title={label}
      className={cn("ui-icon-button", className)}
    >
      {children}
    </PrimeButton>
  );
}
