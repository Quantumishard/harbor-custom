// Only attribute selectors belong here. Visibility and geometry are always
// evaluated live because CSS and animations can change them without DOM edits.
const surfaces = {
  scope: "[data-tv-focus-scope]",
  modal: '[role="dialog"], [aria-modal="true"]',
  context: "[data-harbor-context-layer],[data-harbor-image-viewer]",
  reader: '[data-reader-keyboard-active="true"]',
  overlay: "[data-bp-overlay],[data-harbor-context-layer]",
  dialog: "[data-bp-dialog]",
  bar: "[data-bp-top-bar]",
  hints: "[data-bp-hint-bar]",
  root: "[data-bp-root]",
};
export const modalSelector = surfaces.modal;
type Surface = keyof typeof surfaces;
const attributes = [
  ...new Set(
    Object.values(surfaces).flatMap((selector) =>
      Array.from(selector.matchAll(/\[([\w-]+)/g), (m) => m[1]!),
    ),
  ),
];

function observe(root: Document | HTMLElement, Observer: typeof MutationObserver) {
  const queries = new Map<Surface, NodeListOf<HTMLElement>>();
  const invalidate = (records: MutationRecord[]) => {
    for (const record of records) {
      if (
        record.type === "attributes" ||
        hasElement(record.addedNodes) ||
        hasElement(record.removedNodes)
      ) {
        queries.clear();
        return;
      }
    }
  };
  const observer = new Observer(invalidate);
  observer.observe(root, { subtree: true, childList: true, attributeFilter: attributes });
  return { queries, observer, invalidate };
}
function hasElement(nodes: NodeList) {
  for (const node of nodes) if (node.nodeType === 1) return true;
  return false;
}
const roots = new WeakMap<Document | HTMLElement, ReturnType<typeof observe>>();

export function navigationSurfaces(kind: Surface, root: Document | HTMLElement = document) {
  const Observer = document.defaultView?.MutationObserver;
  if (!Observer) return root.querySelectorAll<HTMLElement>(surfaces[kind]);
  let state = roots.get(root);
  if (!state) {
    state = observe(root, Observer);
    roots.set(root, state);
  }
  // Focus can move immediately after opening a portal, before the observer callback.
  state.invalidate(state.observer.takeRecords());
  let matches = state.queries.get(kind);
  if (!matches) {
    matches = root.querySelectorAll<HTMLElement>(surfaces[kind]);
    state.queries.set(kind, matches);
  }
  return matches;
}
