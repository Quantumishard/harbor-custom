const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ldquo: "“",
  rdquo: "”",
  lsquo: "‘",
  rsquo: "’",
  ndash: "–",
  mdash: "—",
  hellip: "…",
};

const MARKS: Record<string, string> = {
  grave: "\u0300",
  acute: "\u0301",
  circ: "\u0302",
  tilde: "\u0303",
  uml: "\u0308",
  ring: "\u030a",
  cedil: "\u0327",
};

const windows = new TextDecoder("windows-1252");

/** "&eacute;" names a letter and the mark on it. Undefined when there is no such letter. */
function markedLetter(code: string): string | undefined {
  const mark = MARKS[code.slice(1)];
  const letter = mark && (code[0] + mark).normalize("NFC");
  return letter?.length === 1 ? letter : undefined;
}

/** Turns each code such as "&ldquo;" or "&#039;" into its letter, once. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const hex = code[1]?.toLowerCase() === "x";
      const value = parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
      // Old texts number the signs from 128 to 159 as Windows does.
      if (value >= 128 && value < 160) return windows.decode(Uint8Array.of(value));
      return value <= 0x10ffff ? String.fromCodePoint(value) : match;
    }
    const name = code.toLowerCase();
    return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : (markedLetter(code) ?? match);
  });
}

/** The words of a short HTML text. They can hold "<" again, so never put them into a page as HTML. */
export function htmlToText(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>|<\/p>/gi, " ").replace(/<[^>]*>/g, "")).trim();
}
