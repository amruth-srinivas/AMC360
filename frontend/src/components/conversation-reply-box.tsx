import { Chip } from "primereact/chip";
import { SelectButton } from "primereact/selectbutton";
import { useRef, useState } from "react";

import { FormattedTextarea } from "./formatted-textarea";
import { Button } from "./ui/button";

const MODES = [
  { label: "Reply", value: "reply" },
  { label: "Internal note", value: "internal" },
];

type ConversationReplyBoxProps = {
  value: string;
  onChange: (value: string) => void;
  onPost: (text: string, options: { internal: boolean; files: File[] }) => void;
  disabled?: boolean;
  posting?: boolean;
};

export function ConversationReplyBox({
  value,
  onChange,
  onPost,
  disabled = false,
  posting = false,
}: ConversationReplyBoxProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [internalNote, setInternalNote] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);

  const addFiles = (fileList: FileList | null) => {
    if (!fileList || disabled) return;
    const next = [...pendingFiles];
    for (const file of Array.from(fileList)) {
      if (!next.some((item) => item.name === file.name && item.size === file.size)) {
        next.push(file);
      }
    }
    setPendingFiles(next);
  };

  const removeFile = (index: number) => {
    setPendingFiles((current) => current.filter((_, itemIndex) => itemIndex !== index));
  };

  const handlePost = () => {
    const trimmed = value.trim();
    if ((!trimmed && pendingFiles.length === 0) || disabled || posting) return;
    onPost(trimmed, { internal: internalNote, files: pendingFiles });
    setInternalNote(false);
    setPendingFiles([]);
  };

  const canPost = (value.trim().length > 0 || pendingFiles.length > 0) && !disabled && !posting;

  return (
    <div className="space-y-2.5 border-t border-gray-200 pt-4">
      <SelectButton
        className="ui-segmented"
        options={MODES}
        value={internalNote ? "internal" : "reply"}
        allowEmpty={false}
        disabled={disabled}
        onChange={(event) => event.value && setInternalNote(event.value === "internal")}
      />
      <FormattedTextarea
        value={value}
        onChange={onChange}
        onSubmitShortcut={handlePost}
        disabled={disabled}
        rows={3}
        compact
        className={internalNote ? "ui-editor-internal" : undefined}
        placeholder={
          disabled
            ? "Conversation is read-only while the ticket is closed."
            : internalNote
              ? "Write an internal note"
              : "Write a reply to this ticket"
        }
      />
      {pendingFiles.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {pendingFiles.map((file, index) => (
            <Chip key={`${file.name}-${file.size}-${index}`} icon="pi pi-paperclip" label={file.name} removable onRemove={() => { removeFile(index); return false; }} />
          ))}
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" icon="pi pi-paperclip" disabled={disabled} onClick={() => fileInputRef.current?.click()}>
          Attach files
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(event) => {
            addFiles(event.target.files);
            event.target.value = "";
          }}
        />
        <Button icon="pi pi-send" disabled={!canPost} loading={posting} onClick={handlePost}>
          {internalNote ? "Add note" : "Post reply"}
        </Button>
      </div>
    </div>
  );
}
