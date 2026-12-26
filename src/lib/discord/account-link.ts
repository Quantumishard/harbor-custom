import { useSyncExternalStore } from "react";
import { fetchMe } from "@/lib/account/identity";
import { postJson } from "@/lib/account/client";
import { usesAndroidMpv } from "@/lib/platform";
import type { Settings } from "@/lib/settings/types";
import {
  applyServerUser,
  currentAuthor,
  subscribeAuthor,
  type Author,
  type RawUser,
} from "@/lib/theme-auth";

/*
 * One Discord link per Harbor account. Harbor's server keeps the long-lived permission and
 * hands each signed-in device short-lived access, which stays in memory.
 */

type Choice = Pick<Settings, "discordRichPresence" | "discordPresenceOff">;

/** On when switched on here, or by default once the Harbor account has Discord linked. */
export function discordCardOn(settings: Choice, author: Author | null): boolean {
  if (settings.discordRichPresence) return true;
  return !settings.discordPresenceOff && !!author?.discordPresence;
}

export function discordCardChoice(on: boolean): Choice {
  return { discordRichPresence: on, discordPresenceOff: !on };
}

export function useHarborAuthor(): Author | null {
  return useSyncExternalStore(subscribeAuthor, currentAuthor, currentAuthor);
}

export function useDiscordCardOn(settings: Choice): boolean {
  return discordCardOn(settings, useHarborAuthor());
}

export type DiscordLinkRequest = {
  id: string;
  userCode: string;
  url: string;
  expiresIn: number;
  interval: number;
};

export async function startDiscordLink(): Promise<DiscordLinkRequest> {
  const request = await postJson<DiscordLinkRequest>(
    "/identity/api/discord/presence/start",
    {},
    { bearer: true },
  );
  if (!request.url?.startsWith("https://discord.com/")) throw new Error("Invalid Discord address");
  return request;
}

/** True once the account is linked. Throws when Discord refused or the code ran out. */
export async function pollDiscordLink(id: string): Promise<boolean> {
  const reply = await postJson<{ status: string; user?: RawUser }>(
    "/identity/api/discord/presence/poll",
    { id },
    { bearer: true },
  );
  if (reply.status !== "linked") return false;
  if (reply.user) applyServerUser(reply.user);
  return true;
}

export async function unlinkDiscord(): Promise<void> {
  const reply = await postJson<{ user: RawUser }>(
    "/identity/api/discord/presence/unlink",
    {},
    { bearer: true },
  );
  applyServerUser(reply.user);
}

const CHECK_MS = 60_000;
const ACCOUNT_CHECK_MS = 30 * 60_000;
const MAX_WAIT_MS = 15 * 60_000;
/** Fetch the next access token before the current one runs out. */
const RENEW_BEFORE_MS = 5 * 60_000;

async function giveToken(token: string | null): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");
  if (usesAndroidMpv()) {
    await invoke("android_discord", { request: { cmd: "discord_account", token: token ?? "" } });
  } else await invoke("discord_set_account", { token });
}

async function tokenRefused(): Promise<boolean> {
  const { invoke } = await import("@tauri-apps/api/core");
  if (!usesAndroidMpv()) return invoke<boolean>("discord_account_refused");
  const reply = await invoke<{ status: string; reason?: string }>("android_discord", {
    request: { cmd: "status" },
  });
  return reply.status === "error" && reply.reason === "gateway -1";
}

/** Keeps this device's Discord connection supplied while the account is linked. */
export function keepDiscordConnected(): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let renewAt = 0;
  let refused = false;
  let failures = 0;
  const again = (wait: number) => {
    if (!stopped) timer = setTimeout(() => void step(), wait);
  };
  const step = async () => {
    try {
      if (renewAt > Date.now() && !refused) {
        refused = await tokenRefused();
        if (!refused) {
          failures = 0;
          again(CHECK_MS);
          return;
        }
      }
      const reply = await postJson<{ accessToken: string; expiresIn: number }>(
        "/identity/api/discord/presence/token",
        refused ? { refused: true } : {},
        { bearer: true },
      );
      if (stopped) return;
      await giveToken(reply.accessToken);
      renewAt = Date.now() + Math.max(CHECK_MS, reply.expiresIn * 1000 - RENEW_BEFORE_MS);
      // A second refusal in a row waits longer, so a broken link cannot keep asking.
      failures = refused ? failures + 1 : 0;
      refused = false;
      again(Math.min(MAX_WAIT_MS, CHECK_MS * 2 ** failures));
    } catch (error) {
      if (stopped) return;
      const code = error instanceof Error ? error.message : "";
      if (code === "not_linked" || code === "relink_needed") {
        await fetchMe();
        return;
      }
      failures += 1;
      again(Math.min(MAX_WAIT_MS, CHECK_MS * 2 ** (failures - 1)));
    }
  };
  void step();
  return () => {
    stopped = true;
    clearTimeout(timer);
    void giveToken(null).catch(() => {});
  };
}

/** Notices a link made on another device. */
export function watchDiscordLink(): () => void {
  void fetchMe();
  const timer = setInterval(() => void fetchMe(), ACCOUNT_CHECK_MS);
  return () => clearInterval(timer);
}
