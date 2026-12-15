import { extractLeirdueSourceIdentifiers } from "./normalize";
/** Must stay byte-compatible with persisted identities and the database unique index. */
export function leirdueResultSourceIdentity(candidate:{leirdueUrl?:string|null;shooterName?:string|null;date?:string|null;discipline?:string|null}) {
  const ids=extractLeirdueSourceIdentifiers(candidate.leirdueUrl);
  return [ids.stevneId,ids.listeId,candidate.shooterName?.normalize("NFKC").toLowerCase().trim(),candidate.date,candidate.discipline].join(":");
}
