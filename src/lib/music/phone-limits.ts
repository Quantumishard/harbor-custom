import { usesAndroidMpv } from "@/lib/platform";

const phone = usesAndroidMpv();

/** The phone player has no music video view. */
export const musicVideosAvailable = !phone;

/** Signing in borrows a session from the desktop YouTube Music window. */
export const youtubeSignInAvailable = !phone;

/** The levels and visualizer read the desktop engine's sound meter. */
export const soundMeterAvailable = !phone;

/** The phone build of libmpv has no FFmpeg filters: no equalizer, pitch, reverb or balance. */
export const soundFiltersAvailable = !phone;
