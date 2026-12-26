import test from "node:test";
import { keepsTheKeys } from "./helpers/window-keys.tsx";

const { AuthProvider } = await import("@/lib/auth");
const { ProfilesProvider } = await import("@/lib/profiles");
const { AuthModal } = await import("@/components/auth-modal");
const { NuvioAuthModal } = await import("@/components/nuvio-auth-modal");

test("the sign-in to Stremio keeps the keys until Back closes it", () =>
  keepsTheKeys(
    (close) => (
      <ProfilesProvider>
        <AuthProvider>
          <AuthModal onClose={close} />
        </AuthProvider>
      </ProfilesProvider>
    ),
    "input",
  ));

test("the sign-in to Nuvio keeps the keys until Back closes it", () =>
  keepsTheKeys((close) => <NuvioAuthModal onClose={close} />, /Nuvio/));
