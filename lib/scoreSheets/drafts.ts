import { isScoreSheetKind, isTrainingScoreSheetKind, type ScoreSheetKind } from "./kind";

export const LEGACY_TRAINING_DRAFT_PREFIX = "training_score_sheet_draft:";
export const OLDEST_TRAINING_DRAFT_PREFIX = "training-score-sheet:";
const SHARED_DRAFT_PREFIX = "score_sheet_draft:";

export function scoreSheetDraftKey(kind: ScoreSheetKind, sheetId: string) {
  // Preserve the canonical Training key so existing drafts and list views keep working.
  if (kind === "training" || kind === "shared_training") return `${LEGACY_TRAINING_DRAFT_PREFIX}${sheetId}`;
  return `${SHARED_DRAFT_PREFIX}${kind}:${sheetId}`;
}

export function legacyTrainingDraftKey(sheetId: string) {
  return `${OLDEST_TRAINING_DRAFT_PREFIX}${sheetId}:autosave`;
}

export function scoreSheetDraftLookupKeys(kind: ScoreSheetKind, sheetId: string) {
  const canonical = scoreSheetDraftKey(kind, sheetId);
  return kind === "training" || kind === "shared_training"
    ? [canonical, legacyTrainingDraftKey(sheetId)]
    : [canonical];
}

export function scoreSheetKindFromDraft(value: unknown): ScoreSheetKind | null {
  if (value === undefined) return "training";
  return isScoreSheetKind(value) ? value : null;
}

export function canRestoreDraftInTraining(value: unknown) {
  const kind = scoreSheetKindFromDraft(value);
  return kind !== null && isTrainingScoreSheetKind(kind);
}

export function migrateLegacyTrainingDraft<T>(storage: Pick<Storage, "getItem" | "setItem" | "removeItem">, sheetId: string, parse: (raw: string | null) => T | null) {
  const canonical = scoreSheetDraftKey("training", sheetId);
  const current = parse(storage.getItem(canonical));
  if (current) return current;
  const legacyKey = legacyTrainingDraftKey(sheetId);
  const legacy = parse(storage.getItem(legacyKey));
  if (legacy) {
    storage.setItem(canonical, JSON.stringify(legacy));
    storage.removeItem(legacyKey);
  }
  return legacy;
}

export const COMPETITION_DRAFT_PREFIX = "score_sheet_draft:competition:";

export type StoredScoreSheetDraftState = {
  version?: unknown;
  ownerUserId?: unknown;
  sheetId?: unknown;
  scoreSheetId?: unknown;
  sessionType?: unknown;
  synced?: unknown;
  dirty?: unknown;
  updatedAt?: unknown;
};

export function scoreSheetDraftKindFromKey(key: string): ScoreSheetKind | null {
  if (key.startsWith(LEGACY_TRAINING_DRAFT_PREFIX)) return "training";
  if (key.startsWith(COMPETITION_DRAFT_PREFIX)) return "competition";
  return null;
}


export function parseStoredScoreSheetDraft(raw: string | null): StoredScoreSheetDraftState | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as StoredScoreSheetDraftState;
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

export function draftHasPendingRecovery(raw: string | null, expectedKind: ScoreSheetKind) {
  const draft = parseStoredScoreSheetDraft(raw);
  if (!draft || scoreSheetKindFromDraft(draft.sessionType) !== expectedKind) return false;
  return draft.synced === false || draft.dirty === true;
}

export function shouldAgeOutSyncedDraft(key: string, raw: string | null, now: number, maxAgeMs: number) {
  const keyKind = scoreSheetDraftKindFromKey(key);
  const draft = parseStoredScoreSheetDraft(raw);
  if (!keyKind || !draft || draft.synced !== true || draft.dirty === true || typeof draft.updatedAt !== "string") return false;
  const storedKind = scoreSheetKindFromDraft(draft.sessionType);
  if (storedKind && (keyKind === "competition" ? storedKind !== "competition" : !isTrainingScoreSheetKind(storedKind))) return false;
  const updatedAt = Date.parse(draft.updatedAt);
  return Number.isFinite(updatedAt) && now - updatedAt > maxAgeMs;
}

// The browser can be shared by multiple accounts. An unbound legacy copy
// stays on the device, but cannot be displayed or adopted by a later login.
type DraftStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function newDraftPointer(kind: ScoreSheetKind, owner: string) {
  return `${kind}_score_sheet_new_local_draft_id:${owner}`;
}

export function ownedDraftKey(kind: ScoreSheetKind, sheetId: string, owner: string) {
  return `${scoreSheetDraftKey(kind, sheetId)}:owner:${owner}`;
}

export function isOwnedDraft(raw: string | null, kind: ScoreSheetKind, sheetId: string, owner: string) {
  const draft = parseStoredScoreSheetDraft(raw);
  if (!owner || !sheetId || !draft || draft.ownerUserId !== owner || draft.sheetId !== sheetId || draft.version !== 1) return false;
  if (!sheetId.startsWith("new:") && draft.scoreSheetId && draft.scoreSheetId !== sheetId) return false;
  return kind === "competition" ? draft.sessionType === "competition" : canRestoreDraftInTraining(draft.sessionType);
}

export function readOwnedDraft(storage: DraftStore, kind: ScoreSheetKind, id: string, owner: string) {
  for (const key of [ownedDraftKey(kind, id, owner), ...scoreSheetDraftLookupKeys(kind, id)]) {
    const raw = storage.getItem(key);
    if (raw !== null && isOwnedDraft(raw, kind, id, owner)) return { key, raw };
  }
  return null;
}

export function removeOwnedDraft(storage: DraftStore, kind: ScoreSheetKind, id: string, owner: string) {
  for (const key of [ownedDraftKey(kind, id, owner), ...scoreSheetDraftLookupKeys(kind, id)]) {
    if (isOwnedDraft(storage.getItem(key), kind, id, owner)) storage.removeItem(key);
  }
}

export function getNewDraftId(storage: DraftStore, kind: ScoreSheetKind, owner: string) {
  if (!owner) throw new Error("A signed-in account is required for score sheet recovery.");
  const pointer = newDraftPointer(kind, owner);
  const current = storage.getItem(pointer);
  if (current && readOwnedDraft(storage, kind, `new:${current}`, owner)) return current;
  const old = storage.getItem(`${kind}_score_sheet_new_local_draft_id`);
  const next = old && readOwnedDraft(storage, kind, `new:${old}`, owner) ? old : crypto.randomUUID();
  storage.setItem(pointer, next);
  return next;
}

// Keep an existing, verified slot for the same account. This avoids a
// second stale legacy copy resurfacing when a newer synced copy expires.
export function draftWriteKey(storage: DraftStore, kind: ScoreSheetKind, id: string, owner: string) {
  if (!owner) throw new Error("Cannot save a draft without an account.");
  return readOwnedDraft(storage, kind, id, owner)?.key ?? ownedDraftKey(kind, id, owner);
}
