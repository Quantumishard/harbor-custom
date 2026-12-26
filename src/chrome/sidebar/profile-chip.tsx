import { AccountMenu } from "@/chrome/account-menu/account-menu";

export function ProfileChip({
  collapsed = false,
  harborMenu = false,
}: { collapsed?: boolean; harborMenu?: boolean } = {}) {
  return (
    <AccountMenu
      trigger="row"
      placement="up"
      align="stretch"
      collapsed={collapsed}
      harborMenu={harborMenu}
    />
  );
}
