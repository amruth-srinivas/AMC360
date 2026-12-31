const EMOJI_RE =
  /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*/gu;

export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢"];

export const PICKER_EMOJIS = [
  "😀", "😁", "😂", "🤣", "😊", "😍", "😘", "😜", "🤗", "🤔",
  "😐", "😴", "😭", "😤", "😱", "👍", "👎", "👏", "🙏", "💪",
  "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "🔥", "✨",
  "🎉", "🎊", "✅", "❌", "⭐", "💯", "👀", "🤝", "📌", "📎",
];

function toCodePoints(emoji: string): string {
  return [...emoji].map((char) => char.codePointAt(0)!.toString(16)).join("-");
}

export function appleEmojiUrl(emoji: string): string {
  return `https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64/${toCodePoints(emoji)}.png`;
}

export function splitEmoji(text: string): Array<{ type: "text" | "emoji"; value: string }> {
  const parts: Array<{ type: "text" | "emoji"; value: string }> = [];
  let last = 0;
  for (const match of text.matchAll(EMOJI_RE)) {
    const index = match.index ?? 0;
    if (index > last) parts.push({ type: "text", value: text.slice(last, index) });
    parts.push({ type: "emoji", value: match[0] });
    last = index + match[0].length;
  }
  if (last < text.length) parts.push({ type: "text", value: text.slice(last) });
  return parts;
}

export function composerPlainText(root: HTMLElement): string {
  let text = "";
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.textContent ?? "";
      return;
    }
    if (node instanceof HTMLImageElement && node.dataset.emoji) {
      text += node.dataset.emoji;
      return;
    }
    if (node instanceof HTMLBRElement) {
      text += "\n";
      return;
    }
    node.childNodes.forEach(walk);
  };
  root.childNodes.forEach(walk);
  return text.replace(/\u00a0/g, " ");
}

export function insertEmojiImage(root: HTMLElement, emoji: string) {
  const img = document.createElement("img");
  img.src = appleEmojiUrl(emoji);
  img.alt = emoji;
  img.dataset.emoji = emoji;
  img.className = "chat-emoji";
  img.draggable = false;
  const selection = window.getSelection();
  if (selection && selection.rangeCount && root.contains(selection.anchorNode)) {
    const range = selection.getRangeAt(0);
    range.deleteContents();
    range.insertNode(img);
    range.setStartAfter(img);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  } else {
    root.appendChild(img);
  }
}
