import { useState } from "react";
import { useT } from "@/lib/i18n";
import { isWindowsDesktop } from "@/lib/platform";
import { ensureSmartPacks } from "@/lib/player/smart-packs";
import { smartRestReason, type SmartRest } from "@/lib/player/smart-picture";
import { useSettings, type Settings } from "@/lib/settings";
import { ROW_ACTION, SettingGroup, SettingRow } from "../kit";
import { ChoiceBlock, Tag } from "../player-panel/choice";
import { ExtLink, ROW_DESC, Section, ToggleRow } from "../shared";

export function SmartPictureSection({ paired = false }: { paired?: boolean } = {}) {
  const { settings, update } = useSettings();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const on = settings.playerSmartPicture;
  const resting = on && !paired ? smartRestReason(settings, isWindowsDesktop()) : null;
  const rests: Record<SmartRest, string> = {
    profile: t("Resting: the mpv profile is set to Smooth on weak PCs."),
    "external-player": t("Resting: videos open in an external player."),
    "rtx-vsr": t("Resting: RTX Video Super Resolution is on and upscales the video itself."),
  };
  // That profile's scalers and deband are no keys the user typed, so Smart's go over them.
  const overProfile =
    on && !resting && settings.mpvQuality === "quality"
      ? t(
          "With the mpv profile Maximum quality, Smart picture uses its own scalers and deband while it runs.",
        )
      : undefined;
  const stepped = Object.values(settings.playerSmartStepDown ?? {}).some((n) => n > 0);
  const looks: Array<{ id: Settings["playerSmartLook"]; label: string; sub: string }> = [
    {
      id: "faithful",
      label: t("Faithful"),
      sub: t("Keeps the drawing as it is: a neural upscaler, a gentle restore and thinner lines."),
    },
    {
      id: "stylized",
      label: t("Stylized"),
      sub: t(
        "Hands anime to Anime4K, with the preset chosen under Anime Shaders. Sharper and more processed.",
      ),
    },
  ];
  // Their own texts: the plain Light, Balanced and Maximum belong to other screens (the reader's
  // light theme, the poster quality), where many languages say them in another sense or gender.
  const strengths: Array<{ id: Settings["playerSmartStrength"]; label: string; sub: string }> = [
    {
      id: "light",
      label: t("shaders.strength.light"),
      sub: t("No neural upscaler. For laptops and older graphics cards."),
    },
    {
      id: "balanced",
      label: t("shaders.strength.balanced"),
      sub: t("A lighter neural upscaler. Runs on most graphics cards."),
    },
    {
      id: "max",
      label: t("shaders.strength.max"),
      sub: t("The full chain. Needs a strong graphics card."),
    },
  ];

  const toggle = async (next: boolean) => {
    if (paired) {
      update({ playerSmartPicture: next });
      return;
    }
    if (busy) return;
    setError(null);
    if (!next) {
      update({ playerSmartPicture: false });
      return;
    }
    setBusy(true);
    try {
      // Smart picture only counts as on once every file it can name is there:
      // mpv drops a missing shader without a word.
      const packs = await ensureSmartPacks();
      if (packs.failed.length > 0) {
        setError(packs.error ?? t("Download failed. Check your connection and try again."));
        return;
      }
      update({ playerSmartPicture: true, playerSmartDirs: packs.dirs });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Section
        title={t("Smart picture")}
        subtitle={t(
          "Harbor picks the shaders for each video by itself: one set for anime, one for films and series, matched to the video's resolution.",
        )}
      >
        <ToggleRow
          label={t("Enable Smart picture")}
          sub={t(
            "Downloads the shader files it needs once. Your own Anime4K and shader choices rest while this is on.",
          )}
          note={
            busy ? t("Downloading the shader files...") : resting ? rests[resting] : overProfile
          }
          warn={error ?? undefined}
          value={on || busy}
          onChange={(v) => void toggle(v)}
        />
      </Section>

      {on && (
        <>
          <SettingGroup label={t("Anime look")}>
            {looks.map((o) => (
              <ChoiceBlock
                key={o.id}
                selected={settings.playerSmartLook === o.id}
                onClick={() => update({ playerSmartLook: o.id })}
                label={o.label}
                sub={o.sub}
                tags={o.id === "faithful" ? <Tag accent text={t("Recommended")} /> : undefined}
              />
            ))}
          </SettingGroup>

          <SettingGroup label={t("Strength")}>
            {strengths.map((o) => (
              <ChoiceBlock
                key={o.id}
                selected={settings.playerSmartStrength === o.id}
                onClick={() => update({ playerSmartStrength: o.id })}
                label={o.label}
                sub={o.sub}
                tags={o.id === "balanced" ? <Tag accent text={t("Recommended")} /> : undefined}
              />
            ))}
            <SettingRow
              label={t("Automatic step-down")}
              desc={
                stepped
                  ? t(
                      "Playback stuttered before, so Smart picture now runs lighter for that kind of video on this computer.",
                    )
                  : t(
                      "If a video stutters, Smart picture runs lighter for that kind of video and remembers it.",
                    )
              }
            >
              <button
                type="button"
                className={ROW_ACTION}
                disabled={!stepped}
                onClick={() => update({ playerSmartStepDown: {} })}
              >
                {t("Reset")}
              </button>
            </SettingRow>
          </SettingGroup>

          <SettingGroup label={t("Finishing")}>
            <ToggleRow
              label={t("Sharpen")}
              sub={t("Adaptive sharpening, tuned for each resolution.")}
              value={settings.playerSmartSharpen}
              onChange={(v) => update({ playerSmartSharpen: v })}
            />
            <ToggleRow
              label={t("Thinner anime lines")}
              sub={t("Makes line art finer after upscaling. Anime only, with the faithful look.")}
              value={settings.playerSmartLineThinner}
              onChange={(v) => update({ playerSmartLineThinner: v })}
            />
          </SettingGroup>
        </>
      )}

      <p className={`max-w-[70ch] ${ROW_DESC}`}>
        {t("The choices follow mpv-anime-build by Chinna95P, and its tuned shader files are used.")}{" "}
        <ExtLink href="https://github.com/Chinna95P/mpv-anime-build">
          Chinna95P/mpv-anime-build
        </ExtLink>
      </p>
    </>
  );
}
