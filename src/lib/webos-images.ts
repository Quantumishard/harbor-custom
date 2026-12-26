// On the LG, Blink keeps an offscreen lazy image pending after React
// removes it. One such image can pin an entire discarded page indefinitely.
function release(image: HTMLImageElement) {
  if (image.complete || image.currentSrc || image.getAttribute("loading") !== "lazy") return;
  image.removeAttribute("srcset");
  image.removeAttribute("src");
}

export function watchRemovedImages(root: HTMLElement) {
  const observer = new root.ownerDocument.defaultView!.MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.removedNodes) {
        // Reorders and canvas handoffs can remove and reinsert a subtree
        // during the same commit. Only visit elements that stayed detached.
        if (node.nodeType !== 1 || node.isConnected) continue;
        const element = node as Element;
        if (element.localName === "img") release(element as HTMLImageElement);
        else if (element.firstElementChild) {
          for (const image of element.getElementsByTagName("img")) release(image);
        }
      }
    }
  });
  observer.observe(root, { childList: true, subtree: true });
  return () => observer.disconnect();
}
