import { Fragment, type ReactNode } from "react";

import { parseBlocks, safeHref, type InlineRun } from "../lib/rich-text";

type FormatVariant = "default" | "inverse";

function renderRun({ text, attrs }: InlineRun, index: number, variant: FormatVariant): ReactNode {
  let node: ReactNode = text;
  if (attrs.code) node = <code>{node}</code>;
  if (attrs.bold) node = <strong>{node}</strong>;
  if (attrs.italic) node = <em>{node}</em>;
  if (attrs.underline) node = <u>{node}</u>;
  if (attrs.link) {
    node = (
      <a
        href={safeHref(attrs.link)}
        target="_blank"
        rel="noopener noreferrer"
        className={variant === "inverse" ? "!text-white" : undefined}
      >
        {node}
      </a>
    );
  }
  return <Fragment key={index}>{node}</Fragment>;
}

/** Renders stored rich text. */
export function FormatChatMessage({ text, variant = "default" }: { text: string; variant?: FormatVariant }) {
  const blocks = parseBlocks(text ?? "");
  return (
    <div className="ui-rich">
      {blocks.map((block, index) => {
        const content = block.runs.length ? block.runs.map((run, i) => renderRun(run, i, variant)) : <br />;
        const { header, list, indent } = block.attrs;
        if (block.attrs["code-block"]) {
          return (
            <pre key={index}>
              <code>{content}</code>
            </pre>
          );
        }
        if (header) {
          const Heading = `h${Math.min(header, 4)}` as "h1";
          return <Heading key={index}>{content}</Heading>;
        }
        if (list) {
          return (
            <div key={index} className="ui-rich-li" style={{ paddingLeft: `${(indent ?? 0) * 1.25}rem` }}>
              <span className="ui-rich-marker">{list === "ordered" ? `${block.number}.` : "•"}</span>
              <span className="min-w-0">{content}</span>
            </div>
          );
        }
        return <p key={index}>{content}</p>;
      })}
    </div>
  );
}
