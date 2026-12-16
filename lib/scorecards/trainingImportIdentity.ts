// Stable for the same uploaded bytes and normalized candidate identity, including
// a fresh page/analysis. It is a retry identity, not a credential or numeric proof.
export async function trainingScorecardImportKey(imageFingerprint: string, candidateId: string) {
  if (!/^[a-f0-9]{64}$/i.test(imageFingerprint) || !candidateId) throw new Error("Re-analyze the selected scorecard before saving.");
  const bytes = new TextEncoder().encode(JSON.stringify([imageFingerprint.toLowerCase(), candidateId]));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}
