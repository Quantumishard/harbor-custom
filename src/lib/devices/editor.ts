import type { Settings } from "../settings/types";
import type { DeviceLink } from "./channel";
import { preferencePatch, readPreferences, type DevicePreferences } from "./preferences";

// The target supplies only reviewed preferences. Never merge into this machine's live profile.
function decode(defaults: Settings, raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error("preferences");
  const settings = { ...defaults };
  const supported = new Set<string>();
  for (const [key, value] of Object.entries(raw)) {
    const patch = preferencePatch(settings, key, value);
    if (!patch) continue;
    Object.assign(settings, patch);
    supported.add(key);
  }
  if (!supported.size) throw Error("preferences");
  return { settings, supported };
}

export type EditorState = {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  saving: boolean;
};

// Serialize writes per peer. A slider may produce many values in one round trip.
// Reapply pending edits over each acknowledgement so a slow reply cannot rewind the UI.
export function editPreferences(
  peer: Pick<DeviceLink, "request">,
  defaults: Settings,
  show: (state: EditorState | null) => void,
) {
  let attached = true;
  let current: ReturnType<typeof decode> | undefined;
  let saving = false;
  const pending = new Map<string, DevicePreferences[string]>();
  const publish = () => {
    if (attached && current) show({ settings: current.settings, update, saving });
  };
  const fail = () => {
    current = undefined;
    pending.clear();
    if (attached) show(null);
  };
  async function flush() {
    if (saving || !current) return;
    saving = true;
    publish();
    try {
      while (pending.size) {
        const [key, value] = pending.entries().next().value!;
        pending.delete(key);
        const next = decode(defaults, await peer.request("set", { key, value }));
        if (!next.supported.has(key) || readPreferences(next.settings)[key] !== value)
          throw Error("setting");
        for (const [k, v] of pending)
          Object.assign(next.settings, preferencePatch(next.settings, k, v));
        current = next;
      }
      saving = false;
      publish();
    } catch {
      fail();
    }
  }
  function update(patch: Partial<Settings>) {
    if (!attached || !current) return;
    const before = readPreferences(current.settings);
    const after = readPreferences({ ...current.settings, ...patch });
    for (const [key, value] of Object.entries(after)) {
      if (before[key] === value) continue;
      if (!current.supported.has(key)) {
        fail();
        return;
      }
      pending.set(key, value);
      current.settings = { ...current.settings, ...preferencePatch(current.settings, key, value) };
    }
    if (saving) publish();
    else if (pending.size) void flush();
  }
  void peer
    .request("preferences")
    .then((raw) => {
      if (!attached) return;
      current = decode(defaults, raw);
      publish();
    })
    .catch(fail);
  return () => {
    attached = false;
  };
}
