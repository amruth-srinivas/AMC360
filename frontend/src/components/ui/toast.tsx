import { Toast, type ToastMessage } from "primereact/toast";
import { useEffect, useRef, type ReactNode } from "react";

type Severity = "success" | "error" | "warn" | "info";

const SUMMARY: Record<Severity, string> = {
  success: "Success",
  error: "Error",
  warn: "Warning",
  info: "Notice",
};

let host: Toast | null = null;
const queue: ToastMessage[] = [];

function readable(message: ReactNode): ReactNode {
  if (typeof message !== "string" || !message.startsWith("{")) return message;
  try {
    const detail = (JSON.parse(message) as { detail?: unknown }).detail;
    if (typeof detail === "string") return detail;
  } catch {
    /* keep the original text */
  }
  return message;
}

function show(severity: Severity, message: ReactNode) {
  const item: ToastMessage = {
    severity,
    summary: SUMMARY[severity],
    detail: readable(message),
    life: severity === "error" ? 6000 : 3500,
  };
  if (host) host.show(item);
  else queue.push(item);
}

export const toast = Object.assign((message: ReactNode) => show("info", message), {
  success: (message: ReactNode) => show("success", message),
  error: (message: ReactNode) => show("error", message),
  warning: (message: ReactNode) => show("warn", message),
  info: (message: ReactNode) => show("info", message),
  message: (message: ReactNode) => show("info", message),
});

export function ToastHost() {
  const ref = useRef<Toast>(null);
  useEffect(() => {
    host = ref.current;
    if (queue.length) host?.show(queue.splice(0));
    return () => {
      host = null;
    };
  }, []);
  return <Toast ref={ref} position="top-right" className="ui-toast" />;
}
