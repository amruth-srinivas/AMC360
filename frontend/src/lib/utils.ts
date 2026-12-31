import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const pad = (value: number) => String(value).padStart(2, "0");

function parseDisplayDate(value: string | Date) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const raw = value.trim();
  if (!raw) return null;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (dateOnly) return new Date(+dateOnly[1], +dateOnly[2] - 1, +dateOnly[3]);
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDay(value?: string | Date | null) {
  if (!value) return "—";
  const date = parseDisplayDate(value);
  if (!date) return "—";
  return `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()}`;
}

export function formatDate(value: string | Date) {
  const date = parseDisplayDate(value);
  if (!date) return "—";
  const time = date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  return `${formatDay(date)}, ${time}`;
}

export function formatLabel(value: string) {
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}
