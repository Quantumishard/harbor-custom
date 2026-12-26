import { useDiscordLink } from "@/lib/discord/use-discord-link";
import { useT } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { discordCardChoice } from "@/lib/discord/account-link";
import { openUrl } from "@/lib/window";
import { SettingRow } from "../kit";

const BUTTON = "min-h-11 shrink-0 rounded-full px-4 text-sm";

export function DiscordAccountRow() {
  const t = useT();
  const { update } = useSettings();
  const discord = useDiscordLink();
  const { phase, name, request } = discord;
  const start = async () => {
    const next = await discord.link();
    if (!next) return;
    update(discordCardChoice(true));
    openUrl(next.url);
  };
  const promise = t(
    "Link Discord once and it works on every device signed in to your Harbor account. Harbor's server keeps the permission, encrypted, until you unlink.",
  );
  if (!discord.signedIn)
    return (
      <SettingRow
        label={t("Link Discord")}
        desc={t("Sign in to your Harbor account to link Discord once for all your devices.")}
      />
    );
  if (request)
    return (
      <SettingRow
        wide
        label={t("Link Discord")}
        desc={t(
          "Approve Harbor on the Discord page that opened. If it asks for a code, enter this one:",
        )}
      >
        <div className="flex flex-wrap items-center gap-3">
          <span
            dir="ltr"
            className="me-auto select-text text-[20px] font-semibold tracking-[0.12em] text-ink"
          >
            {request.userCode}
          </span>
          <button
            type="button"
            className={`${BUTTON} bg-ink font-semibold text-canvas`}
            onClick={() => openUrl(request.url)}
          >
            {t("Open Discord")}
          </button>
          <button
            type="button"
            className={`${BUTTON} bg-elevated text-ink`}
            onClick={discord.cancel}
          >
            {t("Cancel")}
          </button>
        </div>
      </SettingRow>
    );
  if (name)
    return (
      <SettingRow label={t("Linked as {username}", { username: name })} desc={promise}>
        <button
          type="button"
          className={`${BUTTON} bg-elevated text-ink`}
          disabled={phase === "busy"}
          onClick={() => void discord.unlink()}
        >
          {t("Unlink")}
        </button>
      </SettingRow>
    );
  return (
    <SettingRow
      label={t("Link Discord")}
      desc={promise}
      warn={phase === "failed" ? t("Discord didn't link. Try again.") : undefined}
    >
      <button
        type="button"
        className={`${BUTTON} bg-ink font-semibold text-canvas`}
        disabled={phase === "busy"}
        onClick={() => void start()}
      >
        {t("Link Discord")}
      </button>
    </SettingRow>
  );
}
