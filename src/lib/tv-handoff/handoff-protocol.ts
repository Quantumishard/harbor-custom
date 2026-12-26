/** Wire contract inside the encrypted TV setup mailbox. */

export const HANDOFF_MSG = "harborSetup";
export const HANDOFF_PROTO = 1;

/** Matches the Trakt device flow's shape: long enough to finish, short enough to be safe. */
export const HANDOFF_TTL_MS = 10 * 60 * 1000;

/** Nothing has connected by now: the TV says why and moves focus to its own path. */
export const HANDOFF_STALL_MS = 45_000;

/** Wrong-token attempts before the offer is burned and reminted. */
export const HANDOFF_MAX_FAILED_CLAIMS = 8;

export type HandoffStepId = "harbor" | "stremio" | "tmdb";

export const HANDOFF_STEPS: readonly HandoffStepId[] = ["harbor", "stremio", "tmdb"];

// Only these public names can appear in the encrypted summary.
export const SETUP_KEY_NAMES = {
  omdbKey: "OMDb",
  rpdbKey: "RPDB",
  fanartKey: "Fanart.tv",
  tvdbKey: "TVDB",
  tvdbPin: "TVDB",
  rdKey: "Real-Debrid",
  tbKey: "TorBox",
  adKey: "AllDebrid",
  pmKey: "Premiumize",
  dlKey: "Debrid-Link",
  seekrApiKey: "Seekr",
  mdblistKey: "MDBList",
  auddKey: "AudD",
  auddApiKey: "AudD",
  songIdAiKey: "Gemini",
  aiSearchKey: "OpenRouter",
  aiGroqKey: "Groq",
  jinaKey: "Jina Reader",
  keenableKey: "Keenable",
  opensubtitlesApiKey: "OpenSubtitles",
  wyzieApiKey: "Wyzie",
  theIntroDbKey: "The Intro DB",
  jimakuToken: "Jimaku",
  subdlApiKey: "SubDL",
  subsourceApiKey: "SubSource",
  nytKey: "New York Times",
  sportsApiKey: "Sports",
} as const;

const SETUP_SERVICES = [
  "Trakt",
  "AniList",
  "MyAnimeList",
  "Simkl",
  ...new Set(Object.values(SETUP_KEY_NAMES)),
] as const;
type SetupService = (typeof SETUP_SERVICES)[number];
export type HandoffProgress = {
  done: HandoffStepId[];
  bringing: boolean;
  services: SetupService[];
};

/** Credential payloads only travel inside a frame encrypted for the TV. */
export type HandoffPayload =
  | { step: "tmdb"; key: string }
  | { step: "stremio"; authKey: string; label?: string | null }
  | { step: "harbor"; session: string; handle: string; refresh?: string | null };

export type HandoffOfferState = "open" | "claimed" | "complete" | "expired";

/** TV to phone. Correlate offers without echoing the token. */
export type HandoffOffer = {
  offerId: string;
  state: HandoffOfferState;
  expiresAt: number;
  bringing?: boolean;
  services?: SetupService[];
  pending: HandoffStepId[];
  done: HandoffStepId[];
};

export type HandoffReject =
  | "badProto"
  | "noOffer"
  | "badToken"
  | "expired"
  | "notBound"
  | "boundElsewhere"
  | "stepUnknown"
  | "stepDone"
  | "lockedOut"
  | "badPayload"
  | "applyFailed";

export type HandoffAck = {
  nonce: string;
  ok: boolean;
  reason: HandoffReject | null;
};

export type HandoffServerMessage = {
  t: typeof HANDOFF_MSG;
  proto: number;
  offer: HandoffOffer | null;
  ack?: HandoffAck;
  /** The bound phone’s claim nonce. Older clients ignore offers without an ack. */
  updateFor?: string;
};

export type HandoffClientCommand =
  | { kind: "hello" }
  | { kind: "claim"; token: string }
  | { kind: "deliver"; token: string; payload: HandoffPayload }
  | { kind: "finish"; token: string }
  | { kind: "abandon"; token: string };

export type HandoffClientMessage = {
  t: typeof HANDOFF_MSG;
  proto: number;
  nonce: string;
  cmd: HandoffClientCommand;
};

export type HandoffResult = { ok: true } | { ok: false; reason: HandoffReject };

const TOKEN_RE = /^[0-9A-Z]{8,32}$/;
const NONCE_RE = /^[0-9A-Za-z]{4,32}$/;
const ID_RE = /^[0-9A-Za-z]{4,32}$/;

/** Alphanumeric only: the key is later spliced into TMDB query strings. */
const TMDB_KEY_RE = /^[A-Za-z0-9]{8,128}$/;
const AUTH_KEY_RE = /^[A-Za-z0-9._~+/=-]{8,512}$/;
const SESSION_RE = /^[A-Za-z0-9._~+/=-]{8,4096}$/;
/** Wider than a username field: existing Harbor handles carry dots and dashes. */
const HANDLE_RE = /^[a-zA-Z0-9._-]{2,40}$/;
const LABEL_MAX = 64;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function str(v: unknown, re: RegExp): string | null {
  return typeof v === "string" && re.test(v) ? v : null;
}

/** Untrusted input. Every field is shape-checked and length-capped. */
export function parseHandoffPayload(v: unknown): HandoffPayload | null {
  if (!isRecord(v)) return null;
  if (v.step === "tmdb") {
    const key = str(v.key, TMDB_KEY_RE);
    return key ? { step: "tmdb", key } : null;
  }
  if (v.step === "stremio") {
    const authKey = str(v.authKey, AUTH_KEY_RE);
    if (!authKey) return null;
    const label = typeof v.label === "string" && v.label.length <= LABEL_MAX ? v.label : null;
    return { step: "stremio", authKey, label };
  }
  if (v.step === "harbor") {
    const session = str(v.session, SESSION_RE);
    const handle = str(v.handle, HANDLE_RE);
    if (!session || !handle) return null;
    return { step: "harbor", session, handle, refresh: str(v.refresh, SESSION_RE) };
  }
  return null;
}

function parseCommand(v: unknown): HandoffClientCommand | null {
  if (!isRecord(v)) return null;
  if (v.kind === "hello") return { kind: "hello" };
  const token = str(v.token, TOKEN_RE);
  if (!token) return null;
  if (v.kind === "claim") return { kind: "claim", token };
  if (v.kind === "finish") return { kind: "finish", token };
  if (v.kind === "abandon") return { kind: "abandon", token };
  if (v.kind === "deliver") {
    const payload = parseHandoffPayload(v.payload);
    return payload ? { kind: "deliver", token, payload } : null;
  }
  return null;
}

/**
 * A frame addressed to us whose command did not survive validation. Kept
 * distinct from "not our frame" so the host can answer `badPayload` instead of
 * dropping it, which used to leave the phone waiting out an ack timeout with no
 * idea that the shape of the value it typed was the problem.
 */
export type HandoffEnvelope =
  | { ok: true; msg: HandoffClientMessage }
  | { ok: false; nonce: string };

export function parseHandoffEnvelope(raw: string): HandoffEnvelope | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.t !== HANDOFF_MSG) return null;
  if (typeof parsed.proto !== "number") return null;
  const nonce = str(parsed.nonce, NONCE_RE);
  if (!nonce) return null;
  const cmd = parseCommand(parsed.cmd);
  if (!cmd) return { ok: false, nonce };
  return { ok: true, msg: { t: HANDOFF_MSG, proto: parsed.proto, nonce, cmd } };
}

function parseStepList(v: unknown): HandoffStepId[] {
  if (!Array.isArray(v)) return [];
  return v.filter((s): s is HandoffStepId => HANDOFF_STEPS.includes(s as HandoffStepId));
}

function parseOffer(v: unknown): HandoffOffer | null {
  if (!isRecord(v)) return null;
  const offerId = str(v.offerId, ID_RE);
  const state = v.state;
  const valid =
    state === "open" || state === "claimed" || state === "complete" || state === "expired";
  if (!offerId || !valid || typeof v.expiresAt !== "number") return null;
  return {
    offerId,
    state,
    expiresAt: v.expiresAt,
    pending: parseStepList(v.pending),
    done: parseStepList(v.done),
    bringing: v.bringing === true,
    services: SETUP_SERVICES.filter((s) => Array.isArray(v.services) && v.services.includes(s)),
  };
}

export function parseHandoffServerMessage(raw: string): HandoffServerMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.t !== HANDOFF_MSG) return null;
  if (typeof parsed.proto !== "number") return null;
  const offer = parsed.offer == null ? null : parseOffer(parsed.offer);
  const msg: HandoffServerMessage = { t: HANDOFF_MSG, proto: parsed.proto, offer };
  const updateFor = str(parsed.updateFor, NONCE_RE);
  if (updateFor) msg.updateFor = updateFor;
  if (isRecord(parsed.ack)) {
    const nonce = str(parsed.ack.nonce, NONCE_RE);
    if (nonce && typeof parsed.ack.ok === "boolean") {
      const reason = typeof parsed.ack.reason === "string" ? parsed.ack.reason : null;
      msg.ack = { nonce, ok: parsed.ack.ok, reason: reason as HandoffReject | null };
    }
  }
  return msg;
}
