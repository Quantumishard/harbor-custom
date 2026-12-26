import { useSettings } from "@/lib/settings";

/** Letterboxd reviews on film pages. The username only finds the reviews of people it follows. */
export function useLetterboxd(): { isActive: boolean; username: string } {
  const { enabled, username } = useSettings().settings.letterboxd;
  return { isActive: enabled, username: username.trim() };
}
