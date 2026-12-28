/**
 * Same rules as UniteHQ's lib/mdcTracking/safeUrl.ts.
 * What a page address may say in the visit log. Sign-in, invitation and reset links carry a private
 * key in their address, and until 2026-12-28 the whole address was saved and listed. Only the marketing
 * parts are kept: anything not named here is dropped, so a new private link is safe without a change.
 * Pure, no imports.
 */
const KEEP = /^(utm_(source|medium|campaign|content|term)|mdc_(landing|referrer|sid|ft)|o|game|from|ref)$/;
/** A long random piece of a path (an invitation key, an id) says nothing about marketing. */
const RANDOM = /^(?=.*\d)[A-Za-z0-9_-]{20,}$/;

export function safePath(path: string): string {
  const parts = path.split(/[?#]/)[0].split("/");
  return parts.map((part, i) => (RANDOM.test(part) || (part && /^(join|invite)$/.test(parts[i - 1] ?? "")) ? "[id]" : part)).join("/");
}

export function safeLandingUrl(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  let url: URL;
  try { url = new URL(value); } catch { return safePath(value) || undefined; }
  const kept = new URLSearchParams();
  for (const [name, text] of Array.from(url.searchParams)) {
    if (KEEP.test(name) && !/token|code=|@/i.test(text)) kept.append(name, text.slice(0, 120));
  }
  const query = kept.toString();
  return url.origin + safePath(url.pathname) + (query ? `?${query}` : "");
}
