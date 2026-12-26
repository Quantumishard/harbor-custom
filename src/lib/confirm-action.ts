export type ConfirmActionOptions = {
  title?: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
  /** Something to read, with nothing to decide. */
  notice?: boolean;
};

export type ConfirmActionState = ConfirmActionOptions & { open: boolean };

const closed: ConfirmActionState = {
  open: false,
  message: "",
};

let state = closed;
let resolveCurrent: ((confirmed: boolean) => void) | null = null;
const listeners = new Set<() => void>();

function publish(next: ConfirmActionState): void {
  state = next;
  for (const listener of listeners) listener();
}

export function confirmAction(options: ConfirmActionOptions): Promise<boolean> {
  const previous = resolveCurrent;
  resolveCurrent = null;
  previous?.(false);
  publish({ open: true, ...options });
  return new Promise<boolean>((resolve) => {
    resolveCurrent = resolve;
  });
}

export function resolveConfirmAction(confirmed: boolean): void {
  if (!state.open) return;
  const resolve = resolveCurrent;
  resolveCurrent = null;
  publish(closed);
  resolve?.(confirmed);
}

export function getConfirmActionState(): ConfirmActionState {
  return state;
}

/** Whether this window has a dialog that would show the question. Companion windows have none. */
export function canConfirmAction(): boolean {
  return listeners.size > 0;
}

export function subscribeConfirmAction(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
