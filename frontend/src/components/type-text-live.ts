function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/** Type text into a controlled React field one character at a time. */
export async function typeTextLive(
  write: (value: string) => void,
  text: string,
  opts?: { clearFirst?: boolean; baseMs?: number },
) {
  const clearFirst = opts?.clearFirst ?? true;
  const baseMs = opts?.baseMs ?? 34;
  if (clearFirst) {
    write("");
    await sleep(100);
  }
  for (let i = 0; i < text.length; i++) {
    write(text.slice(0, i + 1));
    const ch = text[i];
    const pause = baseMs + Math.random() * 36 + (ch === " " ? 70 : 0) + (ch === "-" ? 36 : 0);
    await sleep(pause);
  }
  await sleep(160);
}
