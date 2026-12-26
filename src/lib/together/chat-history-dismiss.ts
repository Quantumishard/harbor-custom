// Non-modal chat panels close as one step of the player's dismissal order, most recently opened first.
const closers: (() => void)[] = [];

export function registerChatHistoryDismiss(close: () => void): () => void {
  closers.push(close);
  return () => {
    const i = closers.lastIndexOf(close);
    if (i >= 0) closers.splice(i, 1);
  };
}

export function dismissChatHistory(): boolean {
  const close = closers.pop();
  if (!close) return false;
  close();
  return true;
}
