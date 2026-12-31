import { Calendar } from "primereact/calendar";
import { Checkbox } from "primereact/checkbox";
import { Dropdown } from "primereact/dropdown";
import { FileUpload } from "primereact/fileupload";
import { InputNumber } from "primereact/inputnumber";
import { InputText } from "primereact/inputtext";
import { InputTextarea } from "primereact/inputtextarea";
import {
  Children,
  forwardRef,
  isValidElement,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";

import { cn } from "../../lib/utils";
import { useField } from "./field-context";
import { assignRef, fakeEvent, layoutClasses } from "./native-bridge";

/* ------------------------------------------------------------------ */
/* Select                                                              */
/* ------------------------------------------------------------------ */

type Option = { label: string; value: string; disabled?: boolean; group?: string };
const EMPTY = "__empty__";
const encode = (value: string) => (value === "" ? EMPTY : value);
const decode = (value: string) => (value === EMPTY ? "" : value);

function textOf(node: ReactNode): string {
  return Children.toArray(node)
    .map((child) => {
      if (typeof child === "string" || typeof child === "number") return String(child);
      if (isValidElement<{ children?: ReactNode }>(child)) return textOf(child.props.children);
      return "";
    })
    .join("");
}

function collectOptions(node: ReactNode, out: Option[] = [], group?: string): Option[] {
  Children.forEach(node, (child) => {
    if (!isValidElement<Record<string, unknown> & { children?: ReactNode }>(child)) return;
    const props = child.props;
    if (child.type === "option") {
      const label = textOf(props.children).replace(/\s+/g, " ").trim();
      const value = props.value === undefined || props.value === null ? label : String(props.value);
      out.push({ label, value: encode(value), disabled: Boolean(props.disabled), group });
    } else if (child.type === "optgroup") {
      collectOptions(props.children, out, String(props.label ?? ""));
    } else if (props.children) {
      collectOptions(props.children, out, group);
    }
  });
  return out;
}

type SelectProps = ComponentPropsWithoutRef<"select"> & { block?: boolean };

/**
 * PrimeReact Dropdown driven by native `<option>` children. A hidden native
 * select keeps uncontrolled usage (react-hook-form `register`) working.
 */
export const NativeSelect = forwardRef<HTMLSelectElement, SelectProps>(function NativeSelect(
  { children, value, defaultValue, onChange, onBlur, disabled, className, name, id, block, ...rest },
  ref,
) {
  const field = useField();
  const nativeRef = useRef<HTMLSelectElement | null>(null);
  const controlled = value !== undefined;
  const [internal, setInternal] = useState(defaultValue !== undefined ? String(defaultValue) : "");
  const options = collectOptions(children);

  const setRef = useCallback(
    (node: HTMLSelectElement | null) => {
      nativeRef.current = node;
      if (node) {
        // react-hook-form writes directly to `element.value`; mirror those writes.
        const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!;
        Object.defineProperty(node, "value", {
          configurable: true,
          get() {
            return descriptor.get!.call(this);
          },
          set(next: string) {
            descriptor.set!.call(this, next);
            setInternal(String(descriptor.get!.call(this)));
          },
        });
      }
      assignRef(ref, node);
    },
    [ref],
  );

  useEffect(() => {
    if (!controlled && nativeRef.current) setInternal(nativeRef.current.value);
  });

  const raw = controlled ? String(value) : internal;
  const selected = options.find((option) => option.value === encode(raw));
  const placeholder = selected?.disabled ? selected.label : "Select…";

  const handleChange = (encoded: string) => {
    const next = decode(encoded);
    const node = nativeRef.current;
    if (!node) return;
    node.value = next;
    onChange?.(fakeEvent<HTMLSelectElement>(node as unknown as { value: string }));
    if (!controlled) setInternal(node.value);
  };

  return (
    <>
      <Dropdown
        inputId={id ?? field.id}
        aria-label={rest["aria-label"]}
        className={cn("ui-select", block && "w-full", layoutClasses(className))}
        panelClassName="ui-select-panel"
        options={options}
        optionLabel="label"
        optionValue="value"
        optionDisabled="disabled"
        value={selected && !selected.disabled ? selected.value : null}
        placeholder={placeholder}
        disabled={disabled}
        filter={options.length > 12}
        filterPlaceholder="Search"
        resetFilterOnHide
        emptyMessage="No options"
        itemTemplate={(option: Option) => (
          <span className="flex items-center justify-between gap-4">
            <span className="truncate">{option.label}</span>
            {option.group ? <span className="text-[11px] text-gray-400">{option.group}</span> : null}
          </span>
        )}
        onChange={(event) => handleChange(event.value as string)}
        onBlur={() => {
          if (onBlur && nativeRef.current) {
            onBlur(fakeEvent<HTMLSelectElement>(nativeRef.current as unknown as { value: string }));
          }
        }}
      />
      <select
        ref={setRef}
        name={name}
        value={controlled ? value : undefined}
        defaultValue={controlled ? undefined : defaultValue}
        onChange={() => {}}
        disabled={disabled}
        hidden
        tabIndex={-1}
        aria-hidden
      >
        {children}
      </select>
    </>
  );
});

/* ------------------------------------------------------------------ */
/* Date                                                                */
/* ------------------------------------------------------------------ */

const pad = (n: number) => String(n).padStart(2, "0");

function parseDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(value);
  if (!match) return null;
  return new Date(+match[1], +match[2] - 1, +match[3], +(match[4] ?? 0), +(match[5] ?? 0));
}

function formatDateValue(date: Date | null | undefined, withTime: boolean) {
  if (!date) return "";
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return withTime ? `${day}T${pad(date.getHours())}:${pad(date.getMinutes())}` : day;
}

export function DateInput({
  value,
  onChange,
  onBlur,
  withTime = false,
  min,
  max,
  disabled,
  readOnly,
  name,
  id,
  placeholder,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  withTime?: boolean;
  min?: string;
  max?: string;
  disabled?: boolean;
  readOnly?: boolean;
  name?: string;
  id?: string;
  placeholder?: string;
  className?: string;
}) {
  return (
    <Calendar
      inputId={id}
      name={name}
      className={cn("ui-date", className)}
      inputClassName="w-full"
      value={parseDate(value)}
      onChange={(event) => onChange(formatDateValue(event.value as Date | null, withTime))}
      onBlur={() => onBlur?.()}
      dateFormat="dd-mm-yy"
      showTime={withTime}
      hourFormat="12"
      showIcon
      showButtonBar
      hideOnDateTimeSelect={!withTime}
      minDate={(min && parseDate(min)) || undefined}
      maxDate={(max && parseDate(max)) || undefined}
      disabled={disabled}
      readOnlyInput={readOnly}
      placeholder={placeholder ?? (withTime ? "Select date and time" : "Select date")}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Native-compatible inputs                                            */
/* ------------------------------------------------------------------ */

type InputProps = ComponentPropsWithoutRef<"input"> & { bare?: boolean; fileName?: string | null };

/** Preserve left padding where a search icon is overlaid on the field. */
function insetStyle(className?: string) {
  const match = /(?:^|\s)pl-(\d+(?:\.\d+)?)(?:\s|$)/.exec(className ?? "");
  return match ? { paddingLeft: `${Number(match[1]) * 0.25}rem` } : undefined;
}

function NumberInput({ value, defaultValue, onChange, onBlur, min, max, step, disabled, placeholder, name, id, className }: InputProps) {
  const controlled = value !== undefined;
  const [internal, setInternal] = useState(defaultValue === undefined ? "" : String(defaultValue));
  const raw = controlled ? String(value ?? "") : internal;
  const parsed = raw === "" || Number.isNaN(Number(raw)) ? null : Number(raw);
  const fractional = step !== undefined && !Number.isInteger(Number(step));

  const emit = (next: number | null | undefined) => {
    const text = next === null || next === undefined ? "" : String(next);
    if (!controlled) setInternal(text);
    onChange?.(fakeEvent({ value: text, name, type: "number" }));
  };

  return (
    <InputNumber
      inputId={id}
      name={name}
      className={cn("ui-number", layoutClasses(className))}
      inputClassName="w-full"
      value={parsed}
      min={min === undefined ? undefined : Number(min)}
      max={max === undefined ? undefined : Number(max)}
      step={step === undefined ? 1 : Number(step)}
      maxFractionDigits={fractional ? 2 : 0}
      useGrouping={false}
      allowEmpty
      disabled={disabled}
      placeholder={placeholder}
      onChange={(event) => emit(event.value)}
      onValueChange={(event) => {
        const text = event.value === null || event.value === undefined ? "" : String(event.value);
        if (text !== raw) emit(event.value);
      }}
      onBlur={() => onBlur?.(fakeEvent({ value: raw, name, type: "number" }))}
    />
  );
}

function FileInput({ accept, multiple, onChange, disabled, fileName }: InputProps) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <FileUpload
        mode="basic"
        auto
        customUpload
        disabled={disabled}
        multiple={multiple}
        accept={accept}
        chooseLabel={multiple ? "Choose files" : "Choose file"}
        className="ui-upload"
        uploadHandler={(event) => {
          const files = event.files;
          onChange?.({ target: { files, value: "" } } as unknown as ChangeEvent<HTMLInputElement>);
          event.options.clear();
        }}
      />
      {fileName !== undefined ? (
        <span className="min-w-0 truncate text-xs text-gray-500" title={fileName ?? undefined}>
          {fileName || "No file selected"}
        </span>
      ) : null}
    </div>
  );
}

export const NativeInput = forwardRef<HTMLInputElement, InputProps>(function NativeInput(
  { bare, className, ...props },
  ref,
) {
  const { type, value, onChange, onBlur, disabled, name, id } = props;

  if (type === "checkbox") {
    return (
      <Checkbox
        inputId={id}
        name={name}
        className={cn("ui-checkbox", layoutClasses(className))}
        checked={Boolean(props.checked)}
        disabled={disabled}
        aria-label={props["aria-label"]}
        onChange={(event) => onChange?.(fakeEvent({ value: "on", checked: Boolean(event.checked), name, type }))}
      />
    );
  }

  if (type === "date" || type === "datetime-local") {
    return (
      <DateInput
        id={id}
        name={name}
        withTime={type === "datetime-local"}
        value={value === undefined ? "" : String(value)}
        min={props.min === undefined ? undefined : String(props.min)}
        max={props.max === undefined ? undefined : String(props.max)}
        disabled={disabled}
        readOnly={props.readOnly}
        placeholder={props.placeholder}
        className={layoutClasses(className)}
        onChange={(next) => onChange?.(fakeEvent({ value: next, name, type }))}
        onBlur={() => onBlur?.(fakeEvent({ value: String(value ?? ""), name, type }))}
      />
    );
  }

  if (type === "number") return <NumberInput {...props} className={className} />;

  if (type === "file") return <FileInput {...props} />;

  return (
    <InputText
      ref={ref}
      {...(props as ComponentPropsWithoutRef<typeof InputText>)}
      style={bare ? props.style : { ...insetStyle(className), ...props.style }}
      className={bare ? cn("ui-bare", className) : cn("ui-input", layoutClasses(className))}
    />
  );
});

type TextareaProps = ComponentPropsWithoutRef<"textarea"> & { bare?: boolean };

export const NativeTextarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function NativeTextarea(
  { bare, className, ...props },
  ref,
) {
  return (
    <InputTextarea
      ref={ref}
      {...(props as ComponentPropsWithoutRef<typeof InputTextarea>)}
      className={bare ? cn("ui-bare", className) : cn("ui-input ui-textarea", layoutClasses(className))}
    />
  );
});
