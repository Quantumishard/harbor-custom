import { activeProfileId } from "@/lib/active-profile-id";
import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { fastModel, plan, planModels, type PlanModel } from "@/lib/film-picks";
import { ToggleRow } from "./shared";

export function FilmPlanSettings() {
  const t = useT();
  const { settings, update } = useSettings();
  const [account, setAccount] = useState("");
  const [models, setModels] = useState<PlanModel[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function connect(action: "login" | "logout" | "status") {
    setBusy(true);
    setMessage("");
    try {
      const profile = activeProfileId();
      const email = await plan(action);
      if (profile !== activeProfileId()) return;
      setAccount(email);
      setModels([]);
      if (email) setModels(await planModels(profile));
    } catch (e) {
      if (e === "revoke") setAccount("");
      setMessage(
        e === "revoke"
          ? t("Signed out locally. Remove access in Manage usage.")
          : e === "permission"
            ? t("Allow plan usage during sign-in to get recommendations.")
            : e === "limit"
              ? t("ChatGPT limit reached. Check Manage usage.")
              : t("Could not connect to ChatGPT. Check your plan access and try again."),
      );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void connect("status");
  }, []);
  const button = "rounded-full bg-white/10 px-4 py-2 text-sm hover:bg-white/20 disabled:opacity-50";
  return (
    <div className="flex flex-col gap-3 py-3">
      <div className="font-semibold">{t("More Like This · ChatGPT")}</div>
      <p className="text-sm opacity-75">
        {t(
          "Sign in with your own ChatGPT account for this Harbor profile. Use separate Harbor profiles for different accounts. Check Manage usage to control credit access. Watched titles are filtered locally.",
        )}
      </p>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {account && <span>{account}</span>}
        <button
          type="button"
          className={button}
          disabled={busy}
          onClick={() => void connect("login")}
        >
          {busy ? t("Connecting…") : account ? t("Reconnect") : t("Continue with ChatGPT")}
        </button>
        {account && (
          <button
            type="button"
            className={button}
            disabled={busy}
            onClick={() => void connect("logout")}
          >
            {t("Sign out")}
          </button>
        )}
        <button
          type="button"
          className="underline"
          onClick={() => void plan("usage").catch(() => setMessage(t("Could not open browser.")))}
        >
          {t("Manage usage")}
        </button>
      </div>
      {message && (
        <p role="status" className="text-sm text-accent">
          {message}
        </p>
      )}
      {account && models.length > 0 && (
        <label className="flex flex-wrap items-center gap-3 text-sm">
          {t("Recommendation model")}
          <select
            className="rounded-lg bg-zinc-800 px-3 py-2 text-white"
            value={settings.filmModel}
            onChange={(e) => update({ filmModel: e.target.value })}
          >
            <option value="">
              {t("Automatic · Fast")} · {fastModel(models).id}
            </option>
            {settings.filmModel && !models.some((m) => m.id === settings.filmModel) && (
              <option disabled value={settings.filmModel}>
                {t("Unavailable")} · {settings.filmModel}
              </option>
            )}
            {models.map((m) => (
              <option value={m.id} key={m.id}>
                {m.name || m.id}
                {m.name && m.name !== m.id ? " · " + m.id : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      <ToggleRow
        label={t("Use AI picks by default")}
        sub={t(
          "Opening a movie or series automatically sends its title and year to ChatGPT. Saved picks are reused. Choose Classic to see Trakt recommendations.",
        )}
        value={settings.filmAuto}
        onChange={(v) => update({ filmAuto: v })}
      />
      <ToggleRow
        label={t("Free backup")}
        sub={t(
          "If ChatGPT is unavailable, send the selected title, refinements and exclusions to OpenRouter’s free models. Save an OpenRouter key below to enable this.",
        )}
        value={settings.filmBackup}
        onChange={(v) => update({ filmBackup: v })}
      />
      <ToggleRow
        label={t("Hide watched titles from AI picks")}
        value={settings.filmHideWatched}
        onChange={(v) => update({ filmHideWatched: v })}
      />
    </div>
  );
}
