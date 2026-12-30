import type { ChangeEvent, FocusEvent, Ref } from "react";

/**
 * Keeps only layout-related utility classes from call sites so PrimeReact
 * controls share one consistent look across the app.
 */
const LAYOUT_CLASS =
  /^!?(?:[a-z0-9-]+:)*!?(?:-?m[trblxy]?-|w-|min-w-|max-w-|flex-1|flex-auto|flex-none|shrink|grow|self-|col-span|row-span|order-|hidden$|block$|basis-|font-mono$|tour-demo|resize-|h-full$)/;

export function layoutClasses(className?: string) {
  if (!className) return "";
  return className
    .split(/\s+/)
    .filter((token) => LAYOUT_CLASS.test(token))
    .join(" ");
}

export function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (!ref) return;
  if (typeof ref === "function") ref(value);
  else (ref as { current: T | null }).current = value;
}

type FakeTarget = { value: string; checked?: boolean; name?: string; type?: string };

/** Builds an event shaped like a native one for handlers that read `event.target`. */
export function fakeEvent<T extends Element = HTMLInputElement>(target: FakeTarget) {
  const event = {
    target,
    currentTarget: target,
    type: "change",
    preventDefault() {},
    stopPropagation() {},
    persist() {},
  };
  return event as unknown as ChangeEvent<T> & FocusEvent<T>;
}
