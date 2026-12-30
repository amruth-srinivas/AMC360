import { Editor } from "primereact/editor";
import { OverlayPanel } from "primereact/overlaypanel";
import type Quill from "quill";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import { fromDelta, toDelta, type DeltaOp, type Dialect } from "../lib/rich-text";
import { cn } from "../lib/utils";
import { useField } from "./ui/field-context";

export const EMOJI_OPTIONS = ["👍", "✅", "❗", "🔍", "🛠️", "📎", "⚠️", "💡"];

const FORMATS = ["bold", "italic", "underline", "code", "link", "list", "indent", "header", "code-block"];

type FormattedTextareaProps = {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** Called with the current text when focus leaves the editor. */
  onCommit?: (value: string) => void;
  onSubmitShortcut?: () => void;
  disabled?: boolean;
  rows?: number;
  placeholder?: string;
  className?: string;
  resize?: "none" | "y";
  dialect?: Dialect;
  compact?: boolean;
  emoji?: boolean;
};

function Tool({ format, value, label }: { format: string; value?: string; label: string }) {
  return <button type="button" className={`ql-${format}`} value={value} aria-label={label} title={label} />;
}

/** Rich text input built on the PrimeReact Editor (Quill). */
export const FormattedTextarea = forwardRef<HTMLDivElement, FormattedTextareaProps>(function FormattedTextarea(
  {
    value,
    defaultValue,
    onChange,
    onCommit,
    onSubmitShortcut,
    disabled = false,
    rows = 4,
    placeholder,
    className,
    dialect = "chat",
    compact = false,
    emoji = true,
  },
  ref,
) {
  const field = useField();
  const rootRef = useRef<HTMLDivElement>(null);
  const quillRef = useRef<Quill | null>(null);
  const emojiRef = useRef<OverlayPanel>(null);
  const current = useRef(value ?? defaultValue ?? "");
  const handlers = useRef({ onChange, onCommit });
  handlers.current = { onChange, onCommit };
  const [ready, setReady] = useState(false);

  useImperativeHandle(ref, () => rootRef.current as HTMLDivElement);

  const write = (quill: Quill, text: string) => {
    quill.setContents(toDelta(text, dialect) as Parameters<Quill["setContents"]>[0], "silent");
    quill.history.clear();
  };

  const handleLoad = (quill: Quill) => {
    quillRef.current = quill;
    write(quill, current.current);
    quill.root.setAttribute("role", "textbox");
    quill.root.setAttribute("aria-multiline", "true");
    if (field.id) quill.root.id = field.id;
    if (placeholder) quill.root.setAttribute("aria-label", placeholder);
    quill.on("text-change", (_delta, _old, source) => {
      if (source === "silent") return;
      const next = fromDelta(quill.getContents().ops as DeltaOp[], dialect);
      if (next === current.current) return;
      current.current = next;
      handlers.current.onChange?.(next);
    });
    setReady(true);
  };

  useEffect(() => {
    if (value === undefined || value === current.current) return;
    current.current = value;
    if (quillRef.current) write(quillRef.current, value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useEffect(() => {
    const quill = quillRef.current;
    if (!quill) return;
    quill.enable(!disabled);
    quill.root.dataset.placeholder = placeholder ?? "";
  }, [ready, disabled, placeholder]);

  const insertEmoji = (emoji: string) => {
    const quill = quillRef.current;
    if (!quill) return;
    const range = quill.getSelection(true) ?? { index: quill.getLength() - 1, length: 0 };
    quill.deleteText(range.index, range.length, "user");
    quill.insertText(range.index, emoji, "user");
    quill.setSelection(range.index + emoji.length, 0, "user");
    emojiRef.current?.hide();
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (onSubmitShortcut && event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.stopPropagation();
      onSubmitShortcut();
    }
  };

  const toolbar = (
    <>
      {!compact ? (
        <span className="ql-formats">
          <Tool format="header" value="1" label="Heading 1" />
          <Tool format="header" value="2" label="Heading 2" />
          <Tool format="header" value="3" label="Heading 3" />
        </span>
      ) : null}
      <span className="ql-formats">
        <Tool format="bold" label="Bold" />
        <Tool format="italic" label="Italic" />
        <Tool format="underline" label="Underline" />
        <Tool format="code" label="Inline code" />
      </span>
      <span className="ql-formats">
        <Tool format="list" value="ordered" label="Numbered list" />
        <Tool format="list" value="bullet" label="Bulleted list" />
      </span>
      <span className="ql-formats">
        <Tool format="link" label="Insert link" />
        {!compact ? <Tool format="code-block" label="Code block" /> : null}
        <Tool format="clean" label="Clear formatting" />
        {emoji ? <button
          type="button"
          className="ui-editor-emoji"
          aria-label="Insert emoji"
          title="Insert emoji"
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => emojiRef.current?.toggle(event)}
        >
          <i className="pi pi-face-smile" />
        </button> : null}
      </span>
    </>
  );

  return (
    <div
      ref={rootRef}
      className={cn("ui-editor", disabled && "ui-editor-disabled", className)}
      style={{ "--editor-min": `${Math.max(2, rows) * 21 + 16}px` } as CSSProperties}
      onKeyDownCapture={handleKeyDown}
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null;
        if (next && (rootRef.current?.contains(next) || (next as Element).closest?.(".ui-emoji-panel"))) return;
        handlers.current.onCommit?.(current.current);
      }}
    >
      <Editor headerTemplate={toolbar} formats={FORMATS} placeholder={placeholder} readOnly={disabled} onLoad={handleLoad} />
      <OverlayPanel ref={emojiRef} className="ui-emoji-panel">
        <div className="flex gap-1">
          {EMOJI_OPTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="inline-flex size-8 items-center justify-center rounded text-base hover:bg-gray-100"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => insertEmoji(emoji)}
            >
              {emoji}
            </button>
          ))}
        </div>
      </OverlayPanel>
    </div>
  );
});
