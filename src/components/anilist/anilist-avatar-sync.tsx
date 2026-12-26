import { useNewServiceAvatar } from "@/lib/account/service-avatar";
import { useAnilist } from "@/lib/anilist/provider";

export function AnilistAvatarSync() {
  const { userName, avatar } = useAnilist();
  useNewServiceAvatar("anilist", userName, avatar);
  return null;
}
