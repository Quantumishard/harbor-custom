import { useNewServiceAvatar } from "@/lib/account/service-avatar";
import { useMal } from "@/lib/mal/provider";

export function MalAvatarSync() {
  const { userName, avatar } = useMal();
  useNewServiceAvatar("mal", userName, avatar);
  return null;
}
