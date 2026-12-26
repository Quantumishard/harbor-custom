// A token refresh is the only operation allowed to transfer this ownership
// marker. Signing in again, disconnecting, or loading another profile creates
// an independent owner, even if the display username happens to match.
const owners = new WeakMap<object, object>();
export function malSessionOwner(session: object): object {
  let owner = owners.get(session);
  if (!owner) {
    owner = {};
    owners.set(session, owner);
  }
  return owner;
}
export function inheritMalSessionOwner(previous: object, next: object): void {
  owners.set(next, malSessionOwner(previous));
}
export function sameMalSession(previous: object | null, current: object | null): boolean {
  return (
    previous != null && current != null && malSessionOwner(previous) === malSessionOwner(current)
  );
}
