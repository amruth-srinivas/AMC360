/**
 * Rich text is stored as lightweight Markdown so existing records, search and
 * backend exports keep working. This module converts between that text and
 * Quill deltas.
 */

export type InlineAttrs = { bold?: boolean; italic?: boolean; underline?: boolean; code?: boolean; link?: string };
export type BlockAttrs = { header?: number; list?: "bullet" | "ordered"; indent?: number; "code-block"?: boolean | string };
export type DeltaOp = { insert: string | object; attributes?: InlineAttrs & BlockAttrs };
export type InlineRun = { text: string; attrs: InlineAttrs };
export type Block = { runs: InlineRun[]; attrs: BlockAttrs; number?: number };

/** "chat" keeps the app's original convention where `__text__` means underline. */
export type Dialect = "chat" | "markdown";

export function safeHref(url: string) {
  const trimmed = url.trim();
  if (/^(https?:|mailto:|tel:)/i.test(trimmed) || trimmed.startsWith("/") || trimmed.startsWith("#")) return trimmed;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return "#";
  return `https://${trimmed}`;
}

const INLINE =
  /`([^`\n]+)`|\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*\*(?=\S)(.+?)(?<=\S)\*\*\*|\*\*(?=\S)(.+?)(?<=\S)\*\*|__(?=\S)(.+?)(?<=\S)__|<u>(.+?)<\/u>|\*(?=[^\s*])([^*]+?)(?<=[^\s*])\*/g;

export function parseInline(text: string, dialect: Dialect, base: InlineAttrs = {}): InlineRun[] {
  const runs: InlineRun[] = [];
  const pattern = new RegExp(INLINE.source, "g");
  let last = 0;
  let match: RegExpExecArray | null;
  const push = (value: string, attrs: InlineAttrs) => {
    if (value) runs.push({ text: value, attrs });
  };
  while ((match = pattern.exec(text)) !== null) {
    push(text.slice(last, match.index), base);
    const [, code, linkText, href, both, bold, under, uTag, italic] = match;
    if (code) push(code, { ...base, code: true });
    else if (linkText) runs.push(...parseInline(linkText, dialect, { ...base, link: href }));
    else if (both) runs.push(...parseInline(both, dialect, { ...base, bold: true, italic: true }));
    else if (bold) runs.push(...parseInline(bold, dialect, { ...base, bold: true }));
    else if (under)
      runs.push(...parseInline(under, dialect, dialect === "chat" ? { ...base, underline: true } : { ...base, bold: true }));
    else if (uTag) runs.push(...parseInline(uTag, dialect, { ...base, underline: true }));
    else if (italic) runs.push(...parseInline(italic, dialect, { ...base, italic: true }));
    last = match.index + match[0].length;
  }
  push(text.slice(last), base);
  return runs;
}

export function parseBlocks(source: string, dialect: Dialect = "chat"): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^```/.test(line.trim())) {
      const end = lines.findIndex((candidate, index) => index > i && /^```\s*$/.test(candidate.trim()));
      if (end > i) {
        for (const code of lines.slice(i + 1, end)) {
          blocks.push({ runs: code ? [{ text: code, attrs: {} }] : [], attrs: { "code-block": true } });
        }
        i = end;
        continue;
      }
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({ runs: parseInline(heading[2], dialect), attrs: { header: heading[1].length } });
      continue;
    }
    const list = /^(\s*)(?:([-*•])|(\d+)\.)\s+(.*)$/.exec(line);
    if (list) {
      const indent = Math.min(8, Math.floor(list[1].replace(/\t/g, "  ").length / 2));
      blocks.push({
        runs: parseInline(list[4], dialect),
        attrs: { list: list[2] ? "bullet" : "ordered", ...(indent ? { indent } : {}) },
        number: list[3] ? Number(list[3]) : undefined,
      });
      continue;
    }
    blocks.push({ runs: parseInline(line, dialect), attrs: {} });
  }
  return blocks;
}

export function toDelta(source: string, dialect: Dialect): DeltaOp[] {
  if (!source) return [{ insert: "\n" }];
  const text = dialect === "markdown" ? source.replace(/\n+$/, "") : source;
  const ops: DeltaOp[] = [];
  for (const block of parseBlocks(text, dialect)) {
    for (const run of block.runs) {
      ops.push(Object.keys(run.attrs).length ? { insert: run.text, attributes: run.attrs } : { insert: run.text });
    }
    ops.push(Object.keys(block.attrs).length ? { insert: "\n", attributes: block.attrs } : { insert: "\n" });
  }
  return ops;
}

function serializeRuns(runs: InlineRun[], dialect: Dialect) {
  // Merge neighbours so formatting markers wrap the whole span.
  const merged: InlineRun[] = [];
  for (const run of runs) {
    const prev = merged[merged.length - 1];
    const key = (a: InlineAttrs) => [a.bold, a.italic, a.underline, a.code, a.link].map((v) => v || "").join("|");
    if (prev && key(prev.attrs) === key(run.attrs)) prev.text += run.text;
    else merged.push({ text: run.text, attrs: run.attrs });
  }
  return merged
    .map(({ text, attrs }) => {
      const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
      if (!core) return text;
      let out = core;
      if (attrs.code) out = `\`${out}\``;
      if (attrs.bold && attrs.italic) out = `***${out}***`;
      else if (attrs.bold) out = `**${out}**`;
      else if (attrs.italic) out = `*${out}*`;
      if (attrs.underline) out = dialect === "chat" ? `__${out}__` : `<u>${out}</u>`;
      if (attrs.link) out = `[${out}](${attrs.link.replace(/\s/g, "%20").replace(/\)/g, "%29")})`;
      return lead + out + trail;
    })
    .join("");
}

export function fromDelta(ops: DeltaOp[], dialect: Dialect): string {
  const lines: string[] = [];
  let runs: InlineRun[] = [];
  let inCode = false;
  const counters: number[] = [];

  const flush = (attrs: BlockAttrs) => {
    if (attrs["code-block"]) {
      if (!inCode) lines.push("```");
      inCode = true;
      lines.push(runs.map((run) => run.text).join(""));
      runs = [];
      counters.length = 0;
      return;
    }
    if (inCode) {
      lines.push("```");
      inCode = false;
    }
    const text = serializeRuns(runs, dialect);
    runs = [];
    if (attrs.list) {
      const level = attrs.indent ?? 0;
      counters.length = level + 1;
      const indent = "  ".repeat(level);
      if (attrs.list === "ordered") {
        counters[level] = (counters[level] ?? 0) + 1;
        lines.push(`${indent}${counters[level]}. ${text}`);
      } else {
        counters[level] = 0;
        lines.push(`${indent}- ${text}`);
      }
      return;
    }
    counters.length = 0;
    lines.push(attrs.header ? `${"#".repeat(attrs.header)} ${text}` : text);
  };

  for (const op of ops) {
    if (typeof op.insert !== "string") continue;
    const parts = op.insert.split("\n");
    parts.forEach((part, index) => {
      if (index > 0) flush(op.attributes ?? {});
      if (part) runs.push({ text: part, attrs: op.attributes ?? {} });
    });
  }
  if (runs.length) flush({});
  if (inCode) lines.push("```");
  const result = lines.join("\n");
  return result.trim() ? result : "";
}

/** Plain-text preview for list rows and cards. */
export function stripFormatting(source: string | null | undefined) {
  if (!source) return "";
  return parseBlocks(source)
    .map((block) => block.runs.map((run) => run.text).join(""))
    .join("\n");
}
