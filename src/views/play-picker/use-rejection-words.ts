import { useT } from "@/lib/i18n";

/** The reasons of `groupRejections` in the language of the app. */
export function useRejectionWords(): (label: string) => string {
  const t = useT();
  return (label) => {
    switch (label) {
      case "sketchy files":
        return t("sketchy files");
      case "cam rips":
        return t("cam rips");
      case "tiny stubs":
        return t("tiny stubs");
      case "oversized":
        return t("oversized");
      case "year mismatch":
        return t("year mismatch");
      case "wrong episode":
        return t("wrong episode");
      case "season packs":
        return t("season packs");
      case "scam metadata":
        return t("scam metadata");
      case "dead torrents":
        return t("dead torrents");
      case "language":
        return t("language");
      case "trailers/extras":
        return t("trailers/extras");
      case "stub files":
        return t("stub files");
      case "wrong title":
        return t("wrong title");
      default:
        return label;
    }
  };
}
