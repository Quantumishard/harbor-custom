export function httpFailure(status: number) {
  switch (status) {
    case 401:
      return "credentials";
    case 403:
      return "blocked";
    case 404:
      return "missing";
    case 429:
      return "limited";
    case 503:
      return "unavailable";
    default:
      return "http";
  }
}

export function networkFailure(raw: string) {
  const lower = raw.toLowerCase();
  if (lower.includes("cancel") || lower.includes("abort")) return "timeout";
  if (lower.includes("dns") || lower.includes("resolve")) return "address";
  if (lower.includes("refused")) return "refused";
  if (lower.includes("reset")) return "reset";
  return "network";
}
