import { useEffect, useState } from "react";
import { discordCardChoice, useDiscordCardOn } from "@/lib/discord/account-link";
import { useDiscordLink } from "@/lib/discord/use-discord-link";
import { useSettings } from "@/lib/settings";
import { useBpT } from "./bp-i18n";
import { onOff } from "./bp-settings-catalog";
import { BpActionRow, BpOptionRow } from "./bp-settings-parts";

/** The Discord card on the TV: approve it on a phone, no typing with the remote. */
export function BpDiscordRows() {
  const t = useBpT();
  const { settings, update } = useSettings();
  const on = useDiscordCardOn(settings);
  const discord = useDiscordLink();
  const { phase, name, request } = discord;
  const [code, setCode] = useState("");

  useEffect(() => {
    setCode("");
    if (!request) return;
    let live = true;
    void import("qrcode")
      .then(({ default: qr }) => qr.toDataURL(request.url, { width: 360, margin: 4 }))
      .then((src) => {
        if (live) setCode(src);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [request]);

  const status = !discord.signedIn
    ? t("Sign in to your Harbor account to link Discord once for all your devices.")
    : phase === "failed"
      ? t("Discord didn't link. Try again.")
      : name
        ? t("Linked as {username}", { username: name })
        : undefined;

  const press = () => {
    if (request) discord.cancel();
    else if (name) void discord.unlink();
    else
      void discord.link().then((next) => {
        if (next) update(discordCardChoice(true));
      });
  };

  return (
    <>
      <BpOptionRow
        index={0}
        label={t("Show on Discord")}
        value={on ? "on" : "off"}
        options={onOff(t)}
        autofocus
        onPick={(value) => update(discordCardChoice(value === "on"))}
        status={status}
      />
      {discord.signedIn && (
        <BpActionRow
          index={1}
          label={request ? t("Cancel") : name ? t("Unlink") : t("Link Discord")}
          autofocus={false}
          flush
          onPress={press}
        />
      )}
      {request && (
        <div className="flex shrink-0 items-center gap-[clamp(14px,1.6vw,28px)]">
          {code && (
            <img alt={t("QR code")} className="w-[clamp(150px,24vh,280px)] rounded-xl" src={code} />
          )}
          <div className="min-w-0 flex-1 text-[clamp(13px,1.8vh,18px)] text-ink-muted">
            <p>{t("Scan this with your phone, or open the address and enter the code.")}</p>
            <p dir="ltr" className="mt-2 text-ink">
              discord.com/activate
            </p>
            <p
              dir="ltr"
              className="mt-1 text-[clamp(18px,2.8vh,30px)] font-bold tracking-[0.12em] text-ink"
            >
              {request.userCode}
            </p>
          </div>
        </div>
      )}
    </>
  );
}
