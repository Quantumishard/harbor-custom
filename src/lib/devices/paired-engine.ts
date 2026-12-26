// Media elements cannot add an Authorization header. The processor grants a
// short-lived URL over the paired channel. Keep it out of synced preferences.
let endpoint = "";
let selection = "";
let legacy = true;
export const legacyServerEnabled = () => legacy;
export function selectEngine(
  mode: string,
  peers: readonly string[],
  engines: readonly { id: string; url: string }[],
  native: boolean,
  allowLegacy = true,
) {
  legacy = allowLegacy;
  selection = mode;
  const available =
    mode === "auto" && !native
      ? peers.map((id) => engines.find((e) => e.id === id)).find(Boolean)
      : engines.find((e) => e.id === mode);
  endpoint = available?.url ?? "";
}
export function pairedEngineUrl() {
  return endpoint;
}
export function pinnedEngine() {
  return !!selection && selection !== "auto";
}
