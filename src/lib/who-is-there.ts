import { createElement, useSyncExternalStore, type ComponentType, type ReactElement } from "react";
import { whoIsThere } from "@/lib/active-profile-id";

const PERSON_EVENTS = [
  "harbor:active-profile-changed",
  "harbor:nuvio-profile-changed",
  "harbor:nuvio-state-changed",
  "harbor:account-provider-changed",
];

/** Tells when somebody else may be there. The events also come when nobody has changed. */
export function onPersonEvent(tell: () => void): () => void {
  for (const event of PERSON_EVENTS) window.addEventListener(event, tell);
  return () => {
    for (const event of PERSON_EVENTS) window.removeEventListener(event, tell);
  };
}

/** Tells as soon as somebody else is there, and only then. */
export function onAnotherPerson(tell: () => void): () => void {
  let person = whoIsThere();
  return onPersonEvent(() => {
    const now = whoIsThere();
    if (now === person) return;
    person = now;
    tell();
  });
}

export function useWhoIsThere(): string {
  return useSyncExternalStore(onPersonEvent, whoIsThere, whoIsThere);
}

/** A page that begins anew for everybody: what one opened or chose there is not for the next one. */
export function ofEachPerson<Props extends object>(
  Page: ComponentType<Props>,
): (props: Props) => ReactElement {
  return function OfEachPerson(props) {
    return createElement(Page, { ...props, key: useWhoIsThere() });
  };
}
