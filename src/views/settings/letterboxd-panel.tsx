import { useState } from "react";
import { useT } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { useView } from "@/lib/view";
import { openUrl } from "@/lib/window";
import { requestAddonsTab } from "@/views/addons";
import { ExternalLink } from "./icons";
import { SettingRow } from "./kit";
import { Section, ToggleRow } from "./shared";
import { SButton } from "./ui";

export function LetterboxdPanel() {
  const t = useT();
  const { settings, update } = useSettings();
  const { setView } = useView();
  const lb = settings.letterboxd;
  const [username, setUsername] = useState(lb.username);

  const saveUsername = () => {
    const next = username.trim();
    if (next !== lb.username) update({ letterboxd: { ...lb, username: next } });
  };

  return (
    <Section
      title={t("Letterboxd")}
      subtitle={t(
        "Shows Letterboxd reviews on film pages, and your friends' reviews once you add your username.",
      )}
    >
      <ToggleRow
        label={t("Show Letterboxd reviews")}
        value={lb.enabled}
        onChange={(on) => update({ letterboxd: { ...lb, enabled: on } })}
      />

      {lb.enabled && (
        <>
          <SettingRow
            wide
            label={t("Letterboxd username")}
            desc={t("Optional. Adds a filter for reviews from people you follow.")}
          >
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              onBlur={saveUsername}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveUsername();
              }}
              placeholder="your-name"
              spellCheck={false}
              autoComplete="off"
              className="h-11 w-full max-w-[520px] min-w-0 rounded-[10px] border border-edge-soft bg-elevated px-4 text-[16.5px] text-ink outline-none placeholder:text-ink-subtle/55 focus-visible:border-edge focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
          </SettingRow>
          <ToggleRow
            label={t("Blur comments and reviews by default")}
            sub={t(
              "Comments and reviews on detail pages stay blurred until you reveal them, even when they are not tagged as spoilers. This one switch covers Trakt and Letterboxd.",
            )}
            value={!!settings.blurComments}
            onChange={(on) => update({ blurComments: on })}
          />
        </>
      )}

      <SettingRow
        label={t("Your watchlist and lists")}
        desc={t(
          "Get your own address at stremboxd.com, then paste it on Harbor's Addons page like any other addon.",
        )}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <SButton onClick={() => openUrl("https://stremboxd.com")}>
            stremboxd.com
            <ExternalLink size={16} />
          </SButton>
          <SButton
            onClick={() => {
              requestAddonsTab("installed");
              setView("addons");
            }}
          >
            {t("Open Addons")}
          </SButton>
        </div>
      </SettingRow>
    </Section>
  );
}
