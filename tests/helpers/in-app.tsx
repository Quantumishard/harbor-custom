import type { ReactNode } from "react";

const { SettingsProvider } = await import("@/lib/settings");
const { ProfilesProvider } = await import("@/lib/profiles");
const { ParentalProvider } = await import("@/lib/parental");
const { AuthProvider } = await import("@/lib/auth");
const { TogetherProvider } = await import("@/lib/together/provider");
const { ViewProvider } = await import("@/lib/view");
const { SearchProvider } = await import("@/lib/search-context");
const { TraktProvider } = await import("@/lib/trakt/provider");
const { AnilistProvider } = await import("@/lib/anilist/provider");
const { MalProvider } = await import("@/lib/mal/provider");
const { SimklProvider } = await import("@/lib/simkl/provider");

/** What a window asks of the app around it: the profile, the pages, the search, the accounts. */
export function inApp(page: ReactNode): ReactNode {
  const accounts = [TraktProvider, AnilistProvider, MalProvider, SimklProvider].reduceRight(
    (inner, Account) => <Account>{inner}</Account>,
    page,
  );
  return (
    <SettingsProvider>
      <ProfilesProvider>
        <AuthProvider>
          <ParentalProvider>
            <TogetherProvider>
              <ViewProvider>
                <SearchProvider>{accounts}</SearchProvider>
              </ViewProvider>
            </TogetherProvider>
          </ParentalProvider>
        </AuthProvider>
      </ProfilesProvider>
    </SettingsProvider>
  );
}
