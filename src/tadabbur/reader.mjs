// The caller supplies the current pack after signature, rights and review checks.
// A route never grants access to an unpublished passage.
export function resolvePilotPassage(path, activePack) {
  const match = /^\/tadabbur\/1\/([1-7])\/?$/.exec(path);
  if (!match) return { status: 'unknown-route' };
  const anchor = '1:' + match[1];
  const passage = activePack?.get(anchor);
  if (!passage) return { status: 'unavailable', anchor };
  return { status: 'available', anchor, passage };
}
