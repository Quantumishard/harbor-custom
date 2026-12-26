import { readActiveStremioAuthKey } from "./auth";
import { narrowMediaType } from "./cinemeta";
import { recentFailures } from "./recent-failures";
import { sendingInTurn } from "./send-waiting";
import { sendEpisodeMarks } from "./stremio-episode-watched";
import { unsentMarks, unsentMarksOf, type UnsentMarks } from "./stremio-unsent-marks";
import { sendWaitingMovie } from "./stremio-watched-sync";

const EVERY_MS = 60_000;

const inTurn = sendingInTurn(({ cid }: UnsentMarks) => cid);
const refused = recentFailures();
let sending = false;

async function sendAgain(): Promise<void> {
  const authKey = readActiveStremioAuthKey();
  if (sending || !authKey) return;
  sending = true;
  try {
    await inTurn(unsentMarks(), async ({ cid }) => {
      if (readActiveStremioAuthKey() !== authKey) return "stop";
      const title = unsentMarksOf(cid);
      // Meanwhile it was marked once more, and that got there.
      if (!title) return "done";
      const name = `${authKey} ${cid}`;
      if (refused.has(name)) return "skipped";
      const there =
        narrowMediaType(title.meta.type) === "movie"
          ? await sendWaitingMovie(authKey, title)
          : await sendEpisodeMarks(authKey, title, title, title.at);
      if (there) {
        title.sent();
        return "done";
      }
      refused.add(name);
      return "failed";
    });
  } finally {
    sending = false;
  }
}

/** Sends what was marked while the Stremio account did not answer. */
export function startMarksRetry(): () => void {
  const send = () => void sendAgain().catch(() => {});
  send();
  const timer = window.setInterval(send, EVERY_MS);
  window.addEventListener("online", send);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener("online", send);
  };
}
