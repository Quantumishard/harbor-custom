import { useCallback, useEffect, useMemo, useState } from "react";
import { AnchoredMenu } from "@/components/anchored-menu";
import { HarborAccountDialog } from "@/views/account/harbor-account-dialog";
import { ParentalPinModal } from "@/components/parental-pin-modal";
import { verifyProfilePassword } from "@/lib/profile-password";
import { subscribeAccountMenuOpen, type AccountMenuAnchor } from "@/lib/social/account-menu-open";
import { useView } from "@/lib/view";
import { AccountMenuPanel } from "./account-menu-panel";
import { useAccountMenu } from "./use-account-menu";

export function AccountMenuFloating() {
  const ctrl = useAccountMenu();
  const { setView } = useView();
  const [anchor, setAnchor] = useState<AccountMenuAnchor | null>(null);
  const anchorRef = useMemo(() => ({ current: anchor }), [anchor]);
  const {
    menuOpen,
    setMenuOpen,
    pendingSwitch,
    setPendingSwitch,
    selectProfile,
    activeProfile,
    authReturnFocus,
  } = ctrl;

  useEffect(
    () =>
      subscribeAccountMenuOpen((a) => {
        authReturnFocus.current =
          a.opener ??
          (document.activeElement instanceof HTMLElement ? document.activeElement : null);
        setAnchor(a);
        setMenuOpen(true);
      }),
    [authReturnFocus, setMenuOpen],
  );

  const close = useCallback(() => setMenuOpen(false), [setMenuOpen]);

  return (
    <>
      <AnchoredMenu
        anchorRef={anchorRef}
        open={menuOpen}
        onClose={close}
        width={256}
        align="end"
        backdrop={false}
      >
        <div ref={ctrl.ref} className="flex min-h-0 flex-col">
          <AccountMenuPanel
            ctrl={ctrl}
            positionClass="relative overflow-y-auto"
            showHeader
            showSettings
            onOpenSettings={() => setView("settings")}
          />
        </div>
      </AnchoredMenu>
      {ctrl.authOpen && (
        <HarborAccountDialog
          onClose={() => ctrl.setAuthOpen(false)}
          returnFocus={authReturnFocus.current}
        />
      )}
      {pendingSwitch && activeProfile?.kid?.parentPinHash && (
        <ParentalPinModal
          mode={{
            kind: "unlock",
            onUnlock: () => {
              const target = pendingSwitch;
              setPendingSwitch(null);
              // The parent PIN clears the kid lock on the profile being LEFT, not the
              // target's own lock. Without this branch selectProfile refuses and the
              // press silently does nothing.
              if (target.passwordHash) ctrl.openPicker({ kind: "unlock", profileId: target.id });
              else selectProfile(target.id);
            },
            onCancel: () => setPendingSwitch(null),
          }}
          verify={(pin) => verifyProfilePassword(pin, activeProfile.kid!.parentPinHash!)}
          kids
        />
      )}
    </>
  );
}
