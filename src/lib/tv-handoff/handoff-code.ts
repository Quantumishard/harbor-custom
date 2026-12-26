/**
 * Crockford base32: no I, L, O or U. The same value is scanned from a QR and
 * read aloud off a TV across a room, so the alphabet has to survive both.
 * 32 symbols divide 256 evenly, so a raw byte modulo is unbiased.
 */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export const HANDOFF_TOKEN_LEN = 16;
export const HANDOFF_ID_LEN = 8;
const GROUP = 4;

function mint(len: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let s = "";
  for (let i = 0; i < len; i += 1) s += ALPHABET[bytes[i] % ALPHABET.length];
  return s;
}

export function mintHandoffToken(): string {
  return mint(HANDOFF_TOKEN_LEN);
}

/** Public correlation id. Broadcast downstream, so deliberately not the token. */
export function mintHandoffId(): string {
  return mint(HANDOFF_ID_LEN);
}

export function mintHandoffNonce(): string {
  return mint(HANDOFF_ID_LEN);
}

/**
 * Accepts what a person actually types: lower case, spaces, dashes, and the
 * three glyph confusions the alphabet was chosen to absorb.
 */
export function normalizeHandoffCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
}

/** Grouped for reading at ten feet. Strip before comparing. */
export function formatHandoffCode(code: string): string {
  const clean = normalizeHandoffCode(code);
  const parts: string[] = [];
  for (let i = 0; i < clean.length; i += GROUP) parts.push(clean.slice(i, i + GROUP));
  return parts.join(" ");
}

export function isHandoffCode(input: string): boolean {
  const code = normalizeHandoffCode(input);
  return code.length === HANDOFF_TOKEN_LEN && !code.includes("U");
}

export const SETUP_ADDRESS = "harborcommunity.site/themes/api/tv";
export const SETUP_PAGE = `https://${SETUP_ADDRESS}`;

export function handoffUrl(token: string): string {
  return `${SETUP_PAGE}#${token}`;
}

export function readHandoffCodeFromLocation(): string | null {
  const { hash, pathname } = window.location;
  if (!hash) return null;
  window.history.replaceState(null, "", pathname);
  const code = normalizeHandoffCode(hash.slice(1));
  return isHandoffCode(code) ? code : null;
}
