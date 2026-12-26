import { safeFetch } from "@/lib/safe-fetch";
import { authToken, captureSessionScope } from "@/lib/theme-auth";
import type { ProfileSummary } from "@/views/profile/profile-types";
import { HARBOR_API_BASE } from "@/lib/config/endpoints";
import { ownProfileWriteStart } from "./own-profile-sink";
import { publishProfileCardSummary } from "./profile-card-summary";

const ENDPOINT = `${HARBOR_API_BASE}/themes/api/social/me/profile`;

export async function setPrivate(next: boolean): Promise<ProfileSummary> {
  const isCurrent = captureSessionScope();
  const token = authToken();
  const started = ownProfileWriteStart();
  const res = await safeFetch(ENDPOINT, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ private: next }),
  });
  if (!res.ok) throw new Error(`privacy patch ${res.status}`);
  const summary = (await res.json()) as ProfileSummary;
  if (!isCurrent()) throw new Error("Account changed");
  publishProfileCardSummary(summary, started);
  return summary;
}
