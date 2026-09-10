import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { jsPDF } from "jspdf";

type ActionLike = {
  text: string;
  owner_name?: string | null;
  owner_names?: string[];
  due?: string | null;
};

type MinutesLike = {
  discussion: Array<{ text: string }>;
  decisions: Array<{ text: string }>;
  actions: ActionLike[];
  notes: string;
};

function actionOwnerLabel(item: ActionLike) {
  const names = item.owner_names?.filter(Boolean) ?? [];
  if (names.length) return names.join(", ");
  return item.owner_name?.trim() || "";
}

export function minutesFilename(title: string, dateLabel: string, ext: string) {
  const base = ["MOM", title, dateLabel].filter(Boolean).join(" - ");
  const safe = base.replace(/[<>:"/\\|?*]+/g, " ").replace(/\s+/g, " ").trim() || "MOM";
  return `${safe.slice(0, 120)}.${ext}`;
}

export function formatMinutesText(
  title: string,
  dateLabel: string,
  attendees: string[],
  minutes: MinutesLike,
  typeLabel?: string,
) {
  const rule = "=".repeat(64);
  const sub = "-".repeat(64);
  const lines = [
    rule,
    "MINUTES OF MEETING",
    rule,
    `Title: ${title || "Untitled event"}`,
    typeLabel ? `Type: ${typeLabel}` : "",
    dateLabel ? `Date: ${dateLabel}` : "",
    attendees.length ? `Attendees: ${attendees.join(", ")}` : "Attendees: —",
    "",
  ].filter((line, index, all) => !(line === "" && all[index - 1] === ""));

  const section = (heading: string, items: string[]) => {
    lines.push(sub);
    lines.push(heading.toUpperCase());
    lines.push(sub);
    if (items.length === 0) {
      lines.push("None recorded.");
    } else {
      items.forEach((item, index) => lines.push(`${index + 1}. ${item}`));
    }
    lines.push("");
  };

  section(
    "Discussion",
    minutes.discussion.map((item) => item.text.trim()).filter(Boolean),
  );
  section(
    "Decisions",
    minutes.decisions.map((item) => item.text.trim()).filter(Boolean),
  );
  section(
    "Action items",
    minutes.actions
      .filter((item) => item.text.trim())
      .map((item) => {
        const bits = [item.text.trim()];
        const owners = actionOwnerLabel(item);
        if (owners) bits.push(`Owner: ${owners}`);
        if (item.due) bits.push(`Due: ${item.due}`);
        return bits.join(" — ");
      }),
  );
  lines.push(sub);
  lines.push("ADDITIONAL NOTES");
  lines.push(sub);
  lines.push(minutes.notes.trim() || "None recorded.");
  lines.push("");
  lines.push(rule);
  return `${lines.join("\n").trim()}\n`;
}

export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const thin = { style: BorderStyle.SINGLE, size: 4, color: "9CA3AF" };
const borders = { top: thin, bottom: thin, left: thin, right: thin };

function cell(text: string, width: number, header = false) {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    borders,
    margins: { top: 40, bottom: 40, left: 60, right: 60 },
    children: [
      new Paragraph({
        children: [
          new TextRun({
            text: text || "—",
            bold: header,
            font: "Cambria",
            size: header ? 20 : 21,
          }),
        ],
      }),
    ],
  });
}

export async function downloadMinutesDocx(opts: {
  title: string;
  dateLabel: string;
  typeLabel: string;
  attendees: string[];
  minutes: MinutesLike;
}) {
  const { title, dateLabel, typeLabel, attendees, minutes } = opts;
  const heading = (text: string) =>
    new Paragraph({
      spacing: { before: 280, after: 80 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "D1D5DB", space: 4 } },
      children: [new TextRun({ text, bold: true, font: "Cambria", size: 24 })],
    });

  const numbered = (items: string[]) =>
    items.length
      ? items.map(
          (item, index) =>
            new Paragraph({
              spacing: { after: 60 },
              children: [new TextRun({ text: `${index + 1}.  ${item}`, font: "Cambria", size: 22 })],
            }),
        )
      : [new Paragraph({ children: [new TextRun({ text: "None recorded.", italics: true, font: "Cambria", size: 22 })] })];

  const actions = minutes.actions.filter((item) => item.text.trim());
  const actionTable =
    actions.length === 0
      ? numbered([])
      : [
          new Table({
            width: { size: 9360, type: WidthType.DXA },
            columnWidths: [600, 4560, 2400, 1800],
            rows: [
              new TableRow({
                children: [
                  cell("#", 600, true),
                  cell("Action", 4560, true),
                  cell("Owner", 2400, true),
                  cell("Due", 1800, true),
                ],
              }),
              ...actions.map(
                (item, index) =>
                  new TableRow({
                    children: [
                      cell(String(index + 1), 600),
                      cell(item.text.trim(), 4560),
                      cell(actionOwnerLabel(item) || "—", 2400),
                      cell(item.due || "—", 1800),
                    ],
                  }),
              ),
            ],
          }),
        ];

  const doc = new Document({
    sections: [
      {
        properties: {
          page: { margin: { top: 720, bottom: 720, left: 864, right: 864 } },
        },
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                text: "MINUTES OF MEETING",
                bold: true,
                font: "Cambria",
                size: 20,
                characterSpacing: 200,
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 200 },
            children: [
              new TextRun({
                text: title || "Untitled event",
                bold: true,
                font: "Cambria",
                size: 32,
              }),
            ],
          }),
          new Paragraph({
            children: [
              new TextRun({ text: "Type: ", bold: true, font: "Cambria", size: 21 }),
              new TextRun({ text: typeLabel || "—", font: "Cambria", size: 21 }),
            ],
          }),
          new Paragraph({
            children: [
              new TextRun({ text: "Date: ", bold: true, font: "Cambria", size: 21 }),
              new TextRun({ text: dateLabel || "—", font: "Cambria", size: 21 }),
            ],
          }),
          new Paragraph({
            spacing: { after: 120 },
            children: [
              new TextRun({ text: "Attendees: ", bold: true, font: "Cambria", size: 21 }),
              new TextRun({
                text: attendees.length ? attendees.join(", ") : "—",
                font: "Cambria",
                size: 21,
              }),
            ],
          }),
          heading("1. Discussion"),
          ...numbered(minutes.discussion.map((item) => item.text.trim()).filter(Boolean)),
          heading("2. Decisions"),
          ...numbered(minutes.decisions.map((item) => item.text.trim()).filter(Boolean)),
          heading("3. Action items"),
          ...actionTable,
          heading("4. Additional notes"),
          new Paragraph({
            children: [
              new TextRun({
                text: minutes.notes.trim() || "None recorded.",
                italics: !minutes.notes.trim(),
                font: "Cambria",
                size: 22,
              }),
            ],
          }),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  downloadBlob(minutesFilename(title, dateLabel, "docx"), blob);
}

export function downloadMinutesPdf(opts: {
  title: string;
  dateLabel: string;
  typeLabel: string;
  attendees: string[];
  minutes: MinutesLike;
}) {
  const { title, dateLabel, typeLabel, attendees, minutes } = opts;
  const pdf = new jsPDF({ unit: "pt", format: "a4" });
  const margin = 56;
  const width = 523;
  let y = 64;

  const write = (text: string, style: "title" | "h1" | "h2" | "body" | "meta" | "italic" = "body") => {
    const size = style === "title" ? 10 : style === "h1" ? 16 : style === "h2" ? 12 : 11;
    const font = style === "italic" ? "italic" : style === "h1" || style === "h2" || style === "title" ? "bold" : "normal";
    pdf.setFont("times", font);
    pdf.setFontSize(size);
    const lines = pdf.splitTextToSize(text, width) as string[];
    for (const line of lines) {
      if (y > 770) {
        pdf.addPage();
        y = 64;
      }
      pdf.text(line, style === "title" || style === "h1" ? 297.5 : margin, y, {
        align: style === "title" || style === "h1" ? "center" : "left",
      });
      y += size + 6;
    }
  };

  write("MINUTES OF MEETING", "title");
  y += 4;
  write(title || "Untitled event", "h1");
  y += 8;
  write(`Type: ${typeLabel || "—"}`, "meta");
  write(`Date: ${dateLabel || "—"}`, "meta");
  write(`Attendees: ${attendees.length ? attendees.join(", ") : "—"}`, "meta");
  y += 10;

  const numbered = (heading: string, items: string[]) => {
    write(heading, "h2");
    y += 2;
    if (!items.length) {
      write("None recorded.", "italic");
      return;
    }
    items.forEach((item, index) => write(`${index + 1}.  ${item}`, "body"));
    y += 6;
  };

  numbered(
    "1. Discussion",
    minutes.discussion.map((item) => item.text.trim()).filter(Boolean),
  );
  numbered(
    "2. Decisions",
    minutes.decisions.map((item) => item.text.trim()).filter(Boolean),
  );

  write("3. Action items", "h2");
  y += 2;
  const actions = minutes.actions.filter((item) => item.text.trim());
  if (!actions.length) {
    write("None recorded.", "italic");
  } else {
    actions.forEach((item, index) => {
      const owners = actionOwnerLabel(item);
      const extra = [owners ? `Owner: ${owners}` : "", item.due ? `Due: ${item.due}` : ""]
        .filter(Boolean)
        .join("  |  ");
      write(`${index + 1}.  ${item.text.trim()}`, "body");
      if (extra) write(`    ${extra}`, "meta");
    });
  }
  y += 8;
  write("4. Additional notes", "h2");
  write(minutes.notes.trim() || "None recorded.", minutes.notes.trim() ? "body" : "italic");

  pdf.save(minutesFilename(title, dateLabel, "pdf"));
}
