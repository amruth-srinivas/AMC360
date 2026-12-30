import type { LucideIcon } from "lucide-react";
import { IconField } from "primereact/iconfield";
import { InputIcon } from "primereact/inputicon";
import { InputText } from "primereact/inputtext";
import { InputTextarea } from "primereact/inputtextarea";
import { Password } from "primereact/password";
import {
  forwardRef,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ChangeEventHandler,
  type ComponentPropsWithoutRef,
  type Ref,
} from "react";

import { cn } from "../../lib/utils";
import { DateInput, NativeSelect } from "./controls";
import { useField } from "./field-context";
import { assignRef, layoutClasses } from "./native-bridge";

type StringChange = (value: string) => void;
type AnyChange<T extends Element> = StringChange | ChangeEventHandler<T>;
type FieldChange = StringChange;

type InputProps = Omit<ComponentPropsWithoutRef<"input">, "onChange" | "value"> & {
  value?: string | number | null;
  onChange?: FieldChange;
};

type TextareaProps = Omit<ComponentPropsWithoutRef<"textarea">, "onChange" | "value"> & {
  value?: string | null;
  onChange?: FieldChange;
};

/**
 * Fields wired with react-hook-form's `register` pass a ref and no value.
 * Those stay uncontrolled and receive the native event; everything else
 * receives the plain string.
 */
function isRegistered(ref: Ref<unknown> | null, value: unknown) {
  return typeof ref === "function" && value === undefined;
}

function emit<T extends Element>(
  onChange: AnyChange<T> | undefined,
  event: ChangeEvent<T> & { target: { value: string } },
  registered: boolean,
) {
  if (!onChange) return;
  if (registered) (onChange as ChangeEventHandler<T>)(event);
  else (onChange as StringChange)(event.target.value);
}

const RegisteredDate = forwardRef<HTMLInputElement, InputProps>(function RegisteredDate(
  { type, name, onChange, onBlur, disabled, className, id },
  ref,
) {
  const hidden = useRef<HTMLInputElement | null>(null);
  const [current, setCurrent] = useState("");

  const setRef = useCallback(
    (node: HTMLInputElement | null) => {
      hidden.current = node;
      if (node) {
        const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
        Object.defineProperty(node, "value", {
          configurable: true,
          get() {
            return descriptor.get!.call(this);
          },
          set(next: string) {
            descriptor.set!.call(this, next);
            setCurrent(String(descriptor.get!.call(this)));
          },
        });
      }
      assignRef(ref, node);
    },
    [ref],
  );

  useEffect(() => {
    if (hidden.current) setCurrent(hidden.current.value);
  }, []);

  return (
    <>
      <DateInput
        id={id}
        withTime={type === "datetime-local"}
        value={current}
        disabled={disabled}
        className={cn("w-full", layoutClasses(className))}
        onChange={(next) => {
          const node = hidden.current;
          if (!node) return;
          node.value = next;
          (onChange as ChangeEventHandler<HTMLInputElement> | undefined)?.({
            target: node,
            type: "change",
          } as unknown as ChangeEvent<HTMLInputElement>);
        }}
        onBlur={() => {
          if (hidden.current) onBlur?.({ target: hidden.current, type: "blur" } as never);
        }}
      />
      <input ref={setRef} type="hidden" name={name} />
    </>
  );
});

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(props, ref) {
  const field = useField();
  const { className, onChange, value, ...rest } = props;
  rest.id ??= field.id;
  const registered = isRegistered(ref, value);

  if (rest.type === "date" || rest.type === "datetime-local") {
    if (registered) return <RegisteredDate ref={ref} {...props} id={rest.id} />;
    return (
      <DateInput
        id={rest.id}
        name={rest.name}
        withTime={rest.type === "datetime-local"}
        value={String(value ?? "")}
        disabled={rest.disabled}
        min={rest.min === undefined ? undefined : String(rest.min)}
        max={rest.max === undefined ? undefined : String(rest.max)}
        placeholder={rest.placeholder}
        className={cn("w-full", layoutClasses(className))}
        onChange={(next) => (onChange as StringChange | undefined)?.(next)}
      />
    );
  }

  return (
    <InputText
      ref={ref}
      {...(rest as ComponentPropsWithoutRef<typeof InputText>)}
      className={cn("ui-input w-full", layoutClasses(className))}
      {...(registered ? {} : { value: String(value ?? "") })}
      onChange={(event) => emit(onChange, event, registered)}
    />
  );
});

export const PasswordInput = forwardRef<HTMLInputElement, InputProps & { icon?: LucideIcon }>(
  function PasswordInput({ className, icon: _icon, onChange, value, type: _type, id, ...rest }, ref) {
    const field = useField();
    return (
      <Password
        inputRef={ref}
        inputId={id ?? field.id}
        {...(rest as ComponentPropsWithoutRef<typeof Password>)}
        className={cn("ui-password w-full", layoutClasses(className))}
        inputClassName="ui-input w-full"
        feedback={false}
        toggleMask
        value={String(value ?? "")}
        onChange={(event) => emit(onChange, event, false)}
      />
    );
  },
);

export const Select = forwardRef<HTMLSelectElement, ComponentPropsWithoutRef<"select">>(
  function Select(props, ref) {
    return <NativeSelect ref={ref} block {...props} />;
  },
);

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { className, onChange, value, rows = 4, ...rest },
  ref,
) {
  const field = useField();
  const registered = isRegistered(ref, value);
  return (
    <InputTextarea
      id={field.id}
      ref={ref}
      rows={rows}
      {...(rest as ComponentPropsWithoutRef<typeof InputTextarea>)}
      className={cn("ui-input ui-textarea w-full", layoutClasses(className))}
      {...(registered ? {} : { value: value ?? "" })}
      onChange={(event) => emit(onChange, event, registered)}
    />
  );
});

export function SearchInput({
  value,
  onChange,
  placeholder = "Search",
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <IconField iconPosition="left" className={cn("block", className)}>
      <InputIcon className="pi pi-search" />
      <InputText type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} aria-label={placeholder} className="w-full" />
    </IconField>
  );
}
