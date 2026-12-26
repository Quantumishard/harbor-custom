import { preloadableView } from "@/lib/lazy-view";

export const StandardHome = preloadableView<
  Parameters<typeof import("@/views/spooktober/spooktober-home").SpooktoberHome>[0]
>(() => import("@/views/spooktober/spooktober-home").then((m) => m.SpooktoberHome));
