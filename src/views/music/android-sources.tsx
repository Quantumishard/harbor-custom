import { useState } from "react";
import { playMusic } from "@/lib/music/player";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { spotifyEmbed } from "@/lib/music/phone-sources";
import { Play, Plus, ExternalLink } from "lucide-react";
import { useT } from "@/lib/i18n";

function LocalMusic() {
  const t = useT();
  const [files, setFiles] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const title = (uri: string, index: number) => {
    try {
      const name = decodeURIComponent(uri).split("/").pop();
      if (name && name.includes(".")) return name;
    } catch {
      /* Some providers only supply an opaque document id. */
    }
    return t("Track") + " " + (index + 1);
  };
  async function choose() {
    setBusy(true);
    setError("");
    try {
      const selected = await open({
        multiple: true,
        filters: [
          { name: t("Music"), extensions: ["mp3", "m4a", "flac", "ogg", "opus", "wav", "aac"] },
        ],
      });
      if (selected?.length) setFiles((current) => [...new Set([...current, ...selected])]);
    } catch {
      setError(t("Could not open the file picker."));
    } finally {
      setBusy(false);
    }
  }
  async function play(url: string) {
    setBusy(true);
    setError("");
    try {
      const queue = files.map((uri, i) => ({
        connectorId: "local",
        sourceId: uri,
        id: "local:" + uri,
        title: title(uri, i),
        artist: "",
        artwork: "",
        durationSeconds: 0,
        durationLabel: "",
      }));
      const track = queue.find((item) => item.sourceId === url);
      if (track) await playMusic(track, queue, new Set(), false, false, true);
    } catch {
      setError(t("Unable to play this stream."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <p className="my-4 text-sm leading-6 text-ink-muted">
        {t("Choose audio files on this device to play with mpv.")}
      </p>
      <button
        className="mb-5 flex items-center gap-2 rounded-full bg-ink px-5 py-3 font-semibold text-canvas"
        disabled={busy}
        onClick={() => void choose()}
      >
        <Plus size={18} />
        {t("Choose audio files")}
      </button>
      {error && <p role="alert">{error}</p>}
      {files.map((uri, index) => (
        <button
          key={uri}
          disabled={busy}
          onClick={() => void play(uri)}
          className="flex min-h-14 w-full items-center gap-4 border-b border-edge-soft py-3 text-start"
        >
          <Play size={18} className="shrink-0 text-accent" />
          <span className="truncate">{title(uri, index)}</span>
        </button>
      ))}
    </>
  );
}

const field =
  "min-h-12 w-full min-w-0 rounded-xl bg-elevated border border-edge-soft px-4 text-base text-ink";
const primary =
  "inline-flex items-center justify-center gap-2 min-h-12 rounded-full bg-ink text-canvas px-5 font-semibold disabled:opacity-50";

function SpotifyLinks() {
  const t = useT();
  const [input, setInput] = useState("");
  const [embed, setEmbed] = useState<string | null>(null);
  const [error, setError] = useState("");
  return (
    <div className="grid gap-4">
      <p className="text-sm leading-6 text-ink-muted">
        {t(
          "Paste a Spotify track, album, artist or playlist link. Playback may be limited to previews.",
        )}
      </p>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const url = spotifyEmbed(input);
          setEmbed(url);
          setError(url ? "" : t("Check the link and try again."));
        }}
      >
        <input
          className={field}
          required
          type="url"
          aria-label={t("Link")}
          placeholder="https://open.spotify.com/…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button className={primary}>
          <Play size={16} />
          {t("Load player")}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {embed && (
        <iframe
          className="w-full rounded-2xl"
          height={352}
          title="Spotify"
          referrerPolicy="no-referrer"
          src={embed}
          allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
        />
      )}
      <button
        className="flex items-center justify-center gap-2 min-h-12 text-ink-muted"
        onClick={() =>
          void openUrl(
            embed && spotifyEmbed(input) === embed
              ? input.trim()
              : "https://open.spotify.com/search",
          ).catch(() => setError(t("Could not open link.")))
        }
      >
        <ExternalLink size={16} />
        Spotify
      </button>
    </div>
  );
}

export default function AndroidSources({ local = false }: { local?: boolean }) {
  const t = useT();
  return (
    <div className="space-y-3">
      {(["local", "Spotify"] as const).map((source) => (
        <details
          key={source}
          open={(source === "local" && local) || undefined}
          className="rounded-2xl bg-elevated p-4"
        >
          <summary className="font-semibold">
            {source === "local" ? t("On this device") : source}
          </summary>
          <div className="mt-4">{source === "local" ? <LocalMusic /> : <SpotifyLinks />}</div>
        </details>
      ))}
    </div>
  );
}
