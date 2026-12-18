import { readOwnedDraft } from "./drafts";

// One previously approved, persisted sheet in this tab. This marker never
// authorizes a backend operation or contains a credential or user record.
const key = "cpl:offline-sheet:v1";
export function persistedSheet(path: string) {
  const match = /^\/(training|competition)-score-sheets\/([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/?$/i.exec(path);
  return match ? { kind: match[1] === "competition" ? "competition" as const : "training" as const, id: match[2] } : null;
}

type Session = { user: { id: string }; expires_at?: number; access_token: string };
export async function sheetMarker(path: string, session: Session | null) {
  if (!persistedSheet(path) || !session?.user.id || !session.access_token ||
      !session.expires_at || !Number.isFinite(session.expires_at) || session.expires_at * 1000 <= Date.now()) return null;
  const bytes = new TextEncoder().encode(JSON.stringify([path, session.user.id, session.access_token]));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

export function rememberSheet(marker: string | null) {
  try {
    if (marker) sessionStorage.setItem(key, marker);
    else sessionStorage.removeItem(key);
  } catch { /* Storage is optional while online. */ }
}

export async function offlineOwner(path: string, session: Session | null) {
  const sheet = persistedSheet(path);
  if (!sheet || !session) return null;
  try {
    const marker = await sheetMarker(path, session);
    if (!marker || sessionStorage.getItem(key) !== marker) return null;
    const owner = session.user.id;
    return readOwnedDraft(localStorage, sheet.kind, sheet.id, owner) ? owner : null;
  } catch {
    return null;
  }
}
