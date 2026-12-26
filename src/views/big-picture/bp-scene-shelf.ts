import type { BpRowLead } from "./bp-row-header";

type Leads = ReadonlyMap<string, BpRowLead>;

export function seeAllKey(key: string) {
  return `bp-lead:see-all:${key}`;
}

export function seeAllLabel(title: string, action: string) {
  return `${title}, ${action}`;
}

export function currentLead(host: HTMLElement | null, fallback: string, leads: Leads) {
  return leads.get(host?.dataset.sceneShelf ?? fallback);
}

// The rail owns one reusable native link. Keep its accessibility and
// focus identity synchronous with the GL selection. React still owns
// changes to the visible action, tab destination and footer.
export function observeSceneShelf(
  host: HTMLElement,
  initial: string,
  displayed: string,
  select: (key: string) => void,
  leads?: Leads,
) {
  const face = leads?.get(displayed);
  const row = face?.action ? host.closest<HTMLElement>("[data-bp-row]") : null;
  const button = row?.querySelector<HTMLElement>("[data-bp-row-see-all]");
  let requested = displayed;
  function changed() {
    const key = host.dataset.sceneShelf ?? initial;
    const next = leads?.get(key);
    let target = key;
    if (
      row &&
      button &&
      face &&
      next?.action &&
      next.action === face.action &&
      next.tab === face.tab &&
      !!next.open === !!face.open
    ) {
      row.dataset.bpRowKey = next.rowKey;
      button.dataset.bpRestoreKey = seeAllKey(next.rowKey);
      button.setAttribute("aria-label", seeAllLabel(next.title, next.action));
      target = displayed;
    }
    if (target === requested) return;
    requested = target;
    select(target);
  }
  changed();
  host.addEventListener("harbor:scene-shelf", changed);
  return () => host.removeEventListener("harbor:scene-shelf", changed);
}
