import { Dialog } from "primereact/dialog";
import { Sidebar } from "primereact/sidebar";
import type { ComponentProps, FormEvent, ReactNode } from "react";

import { cn } from "../../lib/utils";
import { Button } from "./button";

export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel = "Delete",
  pending = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  pending?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog
      visible={open}
      header={title}
      draggable={false}
      resizable={false}
      onHide={() => !pending && onCancel()}
      style={{ width: "min(440px, calc(100vw - 2rem))" }}
      footer={
        <>
          <Button variant="outline" onClick={onCancel} disabled={pending}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={onConfirm} loading={pending}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex gap-3 text-[13px] leading-5 text-gray-600">
        <i className="pi pi-exclamation-triangle mt-0.5 text-base text-[#c62828]" aria-hidden />
        <div>{children}</div>
      </div>
    </Dialog>
  );
}

export function FormDialog({
  open,
  title,
  onHide,
  footer,
  width = 640,
  closable = true,
  children,
}: {
  open: boolean;
  title: ReactNode;
  onHide: () => void;
  footer?: ReactNode;
  width?: number;
  closable?: boolean;
  children: ReactNode;
}) {
  return (
    <Dialog
      visible={open}
      header={title}
      footer={footer}
      closable={closable}
      closeOnEscape={closable}
      draggable={false}
      resizable={false}
      blockScroll
      onHide={onHide}
      style={{ width: `min(${width}px, calc(100vw - 2rem))` }}
    >
      {children}
    </Dialog>
  );
}

/**
 * PrimeReact Dialog host. Existing dialogs bring their own positioned panel,
 * so the host spans the viewport and only supplies modality, focus and Escape.
 */
export function Backdrop({
  isOpen,
  onOpenChange,
  isDismissable = false,
  className,
  children,
}: {
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  isDismissable?: boolean;
  className?: string;
  children: ReactNode;
}) {
  if (!isOpen) return null;
  const close = () => onOpenChange?.(false);
  return (
    <Dialog
      visible
      modal
      blockScroll
      draggable={false}
      resizable={false}
      focusOnShow={false}
      onHide={close}
      maskClassName={cn("ui-modal-mask", className)}
      className="ui-modal-host"
      pt={{
        root: {
          onMouseDown: (event: React.MouseEvent) => {
            if (isDismissable && (event.target as HTMLElement).classList.contains("ui-modal")) close();
          },
        },
      }}
      content={children}
    />
  );
}

export function Modal({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("ui-modal", className)}>{children}</div>;
}

export function DialogHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-col gap-1.5 text-left", className)} {...props} />;
}

export function DialogTitle({ className, ...props }: ComponentProps<"h2">) {
  return <h2 className={cn("text-base font-semibold leading-tight text-gray-900", className)} {...props} />;
}

export function DialogDescription({ className, ...props }: ComponentProps<"p">) {
  return <p className={cn("text-[13px] leading-5 text-gray-600", className)} {...props} />;
}

export function DialogBody({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("py-4 text-sm text-gray-600", className)} {...props} />;
}

export function DialogFooter({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-col-reverse gap-2 pt-4 sm:flex-row sm:justify-end", className)} {...props} />;
}

/** Right-hand PrimeReact Sidebar for longer forms. */
export function Drawer({
  open,
  title,
  description,
  onHide,
  onSubmit,
  footer,
  children,
}: {
  open: boolean;
  title: string;
  description?: string;
  onHide: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  footer: ReactNode;
  children: ReactNode;
}) {
  return (
    <Sidebar
      visible={open}
      position="right"
      onHide={onHide}
      blockScroll
      className="ui-drawer"
      header={
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-gray-900">{title}</h2>
          {description ? <p className="mt-0.5 text-xs text-gray-500">{description}</p> : null}
        </div>
      }
    >
      <form className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={onSubmit}>
        <div className="min-h-0 flex-1 divide-y divide-gray-200 overflow-y-auto">{children}</div>
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-gray-200 bg-[var(--ui-subtle)] px-5 py-3">{footer}</div>
      </form>
    </Sidebar>
  );
}
