import { loadNuvioState, saveNuvioState } from "../../src/lib/nuvio/nuvio-client.ts";
import { ACCOUNT, inNuvio } from "./addon-accounts";

type Row = { content_id: string; season: number | null; episode: number | null };
type Mark = Row & { content_type: string; title: string; watched_at: number };
type Stop = Row & { position: number; duration: number; last_watched: number };
type Person = {
  name: string;
  avatar_color_hex: string;
  avatar_id: string | null;
  avatar_url: string | null;
  uses_primary_addons: boolean;
  uses_primary_plugins: boolean;
};
type Profile = {
  about: Person;
  marks: Map<string, Mark>;
  stops: Map<string, Stop>;
  removed: Map<string, number>;
  listed: Map<string, object>;
  pin: string | null;
  named: boolean;
  id: string;
};

const webFetch = globalThis.fetch;
const MINUTE = 60_000;
const DURATION = 100 * MINUTE;

/** "tt1" for a film, "tt5_s1e2" for an episode, as the server writes it. */
const nameOf = ({ content_id, season, episode }: Row) =>
  season == null ? content_id : `${content_id}_s${season}e${episode}`;

function rowOf(name: string): Row {
  const [, content_id, season, episode] = /^(.+?)(?:_s(\d+)e(\d+))?$/.exec(name)!;
  return {
    content_id,
    season: season ? Number(season) : null,
    episode: episode ? Number(episode) : null,
  };
}

/** The server leaves out a resume point that is older than what the profile did since. */
function takeStop(profile: Profile, stop: Stop): void {
  const name = nameOf(stop);
  const held = profile.stops.get(name);
  const mark = profile.marks.get(name);
  const finished = stop.duration > 0 && stop.position >= stop.duration * 0.9;
  if (held && stop.last_watched < held.last_watched) return;
  if (!held && (profile.removed.get(name) ?? 0) >= stop.last_watched) return;
  if (!finished && mark && mark.watched_at >= stop.last_watched) return;
  const smallStep =
    held &&
    Math.abs(held.position - stop.position) < 15_000 &&
    stop.last_watched < held.last_watched + 30_000;
  if (!smallStep) profile.stops.set(name, stop);
  if (finished && !(mark && mark.watched_at >= stop.last_watched)) {
    const { position: _, duration: __, last_watched: watched_at, ...row } = stop;
    profile.marks.set(name, { content_type: "movie", title: "", ...row, watched_at });
  }
}

const done = () => new Response(null, { status: 204 });
const refused = (message: string) => Response.json({ message }, { status: 400 });

/**
 * Two people with one Nuvio account, One at place 1 and Two at place 2. Its server takes, refuses
 * and deletes like the real one (github.com/NuvioMedia/self-host, database/migrations).
 */
export function nuvioFamily(pins: { one?: string; two?: string } = {}) {
  inNuvio([], []);
  let made = 0;
  const empty = (name: string, pin?: string): Profile => ({
    about: {
      name,
      avatar_color_hex: "#1E88E5",
      avatar_id: null,
      avatar_url: null,
      uses_primary_addons: false,
      uses_primary_plugins: false,
    },
    marks: new Map(),
    stops: new Map(),
    removed: new Map(),
    listed: new Map(),
    pin: pin ?? null,
    named: true,
    id: `id-${++made}`,
  });
  const profiles: Record<number, Profile> = {
    1: empty("One", pins.one),
    2: empty("Two", pins.two),
  };
  const people = () =>
    Object.entries(profiles)
      .filter(([, { named }]) => named)
      .map(([place, { about, pin, id }]) => ({
        ...about,
        id,
        user_id: account,
        profile_index: Number(place),
        pin_enabled: pin !== null,
      }));
  let account = ACCOUNT;
  saveNuvioState({ ...loadNuvioState(), profiles: people() } as never);
  let key: string | null = "made-up";
  let renewedBy: string | null = "made-up";

  const asked: string[] = [];
  const pictures: string[] = [];
  const family = {
    /** Every request so far, by the name of its command. */
    asked,
    /** What was in every picture that the account's storage took. */
    pictures,
    /** Whether the server answers a request, counted from 1; "lost" is done all the same. */
    answers: (_request: number, _command: string): boolean | "lost" => true,
    /** Whether the server hears a command and says no. */
    refuses: (_command: string): boolean => false,
    /** Who has which place in the account. */
    get names() {
      return Object.fromEntries(people().map(({ profile_index, name }) => [profile_index, name]));
    },
    about: (place: number) => profiles[place].about,
    /** Somebody makes a profile on another device. */
    join(place: number, name: string) {
      profiles[place] = empty(name);
    },
    /** Somebody removes one there. */
    leave(place: number) {
      delete profiles[place];
    },
    /** Nobody wrote a profile yet: the account lists none, and keeps a history all the same. */
    unnamed() {
      for (const profile of Object.values(profiles)) profile.named = false;
      saveNuvioState({ ...loadNuvioState(), profiles: [] });
    },
    /** For a moment the account lists nobody, although it has them all. */
    showsNobody: false,
    /** The sign-in that this PC has runs out. */
    anHourLater() {
      const state = loadNuvioState();
      saveNuvioState({ ...state, session: { ...state.session, expires_at: 1 } } as never);
      key = null;
    },
    /** It runs out for good: the server takes the key of this PC no more. */
    endSignIn() {
      family.anHourLater();
      renewedBy = null;
    },
    /** From now on the server is asked by somebody with another account. */
    changeAccount(id: string) {
      account = id;
    },
    /** Whether this PC has the newest key to renew its sign-in; an older one soon signs it out. */
    knowsThisPc: () => loadNuvioState().session?.refresh_token === renewedBy,
    pin: (place: number) => profiles[place].pin,
    /** How often a wrong PIN was tried; the server closes the profile after five. */
    wrongPins: 0,
    /** Somebody chooses another PIN on another device. */
    choosePin(place: number, pin: string) {
      profiles[place].pin = pin;
    },
    /** Another device lets the first two change places, with all that is theirs. */
    exchange() {
      const [one, two] = [profiles[1], profiles[2]];
      [profiles[1], profiles[2]] = [
        { ...two, id: one.id },
        { ...one, id: two.id },
      ];
    },
    tick(place: number, name: string, hoursAgo: number) {
      const watched_at = Date.now() - hoursAgo * 60 * MINUTE;
      const row = { ...rowOf(name), content_type: "movie", title: name, watched_at };
      profiles[place].marks.set(name, row);
    },
    stop(place: number, name: string, minute: number, hoursAgo: number) {
      const last_watched = Date.now() - hoursAgo * 60 * MINUTE;
      const row = { ...rowOf(name), position: minute * MINUTE, duration: DURATION, last_watched };
      profiles[place].stops.set(name, row);
    },
    /** Somebody has a title in the watchlist. */
    list(place: number, content_id: string) {
      profiles[place].listed.set(content_id, { content_id, content_type: "movie" });
    },
    listed: (place: number) => [...profiles[place].listed.keys()].sort(),
    remove(place: number, name: string, hoursAgo: number) {
      profiles[place].removed.set(name, Date.now() - hoursAgo * 60 * MINUTE);
    },
    /** What somebody finds in a profile: what is ticked, and the minute at which something stopped. */
    of(place: number) {
      const { marks, stops } = profiles[place];
      return {
        watched: [...marks.keys()].sort(),
        stopped: Object.fromEntries(
          [...stops].map(([name, { position }]) => [name, position / MINUTE] as const).sort(),
        ),
      };
    },
    lastWatched: (place: number, name: string) => profiles[place].stops.get(name)?.last_watched,
    tickedAt: (place: number, name: string) => profiles[place].marks.get(name)?.watched_at,
  };

  const others = globalThis.fetch;
  const server = async (input: string, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(String(input), "http://localhost");
    const command = pathname.split("/").at(-1)!;
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    const place = Number(body.p_profile_id ?? searchParams.get("profile_id")?.slice("eq.".length));
    const profile = profiles[place];
    const rows = (of: Map<string, Row>) =>
      [...of].map(([progress_key, row]) => ({ ...row, progress_key, profile_id: place }));

    switch (command) {
      case "token":
        if (!body.password && renewedBy === null) return refused("Already Used");
        // For two minutes the key before it is as good, and gets the same answer.
        if (body.password || body.refresh_token === renewedBy) renewedBy = `${renewedBy} again`;
        key = renewedBy;
        return Response.json({
          access_token: key,
          refresh_token: key,
          expires_in: 3600,
          user: { id: account },
        });
      case "sync_pull_profiles":
        return Response.json(family.showsNobody ? [] : people());
      case "profiles":
        return Response.json(people().map((p) => ({ ...p, pin_hash: "a hash of the PIN" })));
      case "sync_push_profiles":
        for (const { profile_index, ...sent } of body.p_profiles) {
          profiles[profile_index] ??= empty("");
          profiles[profile_index].named = true;
          const avatar_url = sent.avatar_url || null;
          profiles[profile_index].about = {
            name: sent.name ?? "",
            avatar_color_hex: sent.avatar_color_hex ?? "#1E88E5",
            avatar_url,
            avatar_id: avatar_url ? null : (sent.avatar_id ?? null),
            uses_primary_addons: profile_index !== 1 && Boolean(sent.uses_primary_addons),
            uses_primary_plugins: profile_index !== 1 && Boolean(sent.uses_primary_plugins),
          };
        }
        return done();
      case "sync_delete_profile_data":
        delete profiles[place];
        return done();
      case "set_profile_pin":
      case "clear_profile_pin":
        if (profile.pin && body.p_current_pin !== profile.pin)
          return refused("Current PIN is required");
        profile.pin = body.p_pin ?? null;
        return done();
      case "verify_profile_pin":
        // Without a PIN every one is right.
        if (profile.pin && body.p_pin !== profile.pin) family.wrongPins += 1;
        return Response.json([
          { unlocked: !profile.pin || body.p_pin === profile.pin, retry_after_seconds: 0 },
        ]);
      case "sync_pull_watched_items":
        return Response.json(rows(profile.marks));
      case "sync_pull_watch_progress":
        return Response.json(rows(profile.stops));
      case "sync_push_watched_items":
        for (const mark of body.p_items) profile.marks.set(nameOf(mark), mark);
        return done();
      case "sync_push_watch_progress":
        for (const stop of body.p_entries) takeStop(profile, stop);
        return done();
      case "sync_delete_watched_items":
        for (const row of body.p_keys) profile.marks.delete(nameOf(row));
        return done();
      case "sync_delete_watch_progress":
        for (const name of body.p_keys)
          if (profile.stops.delete(name)) profile.removed.set(name, Date.now());
        return done();
      case "sync_pull_library":
        return Response.json(body.p_offset ? [] : [...profile.listed.values()]);
      case "sync_push_library_items":
        for (const item of body.p_items) profile.listed.set(item.content_id, item);
        return done();
      case "sync_delete_library_items":
        for (const { content_id } of body.p_keys) profile.listed.delete(content_id);
        return done();
      case "watched_items":
      case "watch_progress": {
        const table: Map<string, Row> =
          command === "watch_progress" ? profile.stops : profile.marks;
        if (init?.method === "POST") return refused('null value in column "user_id"');
        if (init?.method === "DELETE") {
          const is = (column: string) => searchParams.get(column)?.replace(/^(eq|is)\./, "");
          const season = is("season") === "null" ? null : Number(is("season"));
          const name = nameOf({
            content_id: is("content_id")!,
            season,
            episode: season === null ? null : Number(is("episode")),
          });
          if (table.delete(name) && table === profile.stops) profile.removed.set(name, Date.now());
          return done();
        }
        const all = rows(table);
        const range = all.length ? `0-${all.length - 1}/${all.length}` : "*/0";
        return Response.json(all, { headers: { "Content-Range": range } });
      }
    }
    return others(input, init);
  };
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const address = String(input);
    if (address.startsWith("data:")) return webFetch(address);
    const picture = address.includes("/storage/v1/object/avatars/");
    if (!picture && /\/avatars\/.+\.webp$/.test(address))
      return new Response("built in", { headers: { "Content-Type": "image/webp" } });
    const command = picture ? "picture" : new URL(address).pathname.split("/").at(-1)!;
    asked.push(command);
    const answers = family.answers(asked.length, command);
    if (!answers) return new Response("", { status: 503 });
    const signedIn = new Headers(init?.headers).get("Authorization") === `Bearer ${key}`;
    if (!signedIn && command !== "token") return new Response("", { status: 401 });
    if (family.refuses(command)) return refused("No");
    if (picture) pictures.push(await (init!.body as Blob).text());
    const answer = picture ? Response.json({}) : await server(address, init);
    if (answers === "lost") throw new TypeError("Failed to fetch");
    return answer;
  }) as typeof fetch;
  return family;
}
