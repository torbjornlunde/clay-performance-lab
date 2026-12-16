type SourceRow = { result_source_provider?: string | null; result_source_url?: string | null; leirdue_result_url?: string | null; import_metadata?: Record<string,unknown> | null; import_log?: string | null; notes?: string | null };
/** Source provenance is separate from personal notes; notes are a legacy fallback only. */
export function resultImportProvider(row: SourceRow): "clayarena" | "leirdue_net" | null {
  for (const provider of [row.result_source_provider,row.import_metadata?.provider]) {
    if (provider === "clayarena") return "clayarena";
    if (provider === "leirdue_net" || provider === "leirdue") return "leirdue_net";
  }
  for (const raw of [row.result_source_url,row.leirdue_result_url]) {
    if (!raw) continue;
    try { const host = new URL(raw).hostname.toLowerCase().replace(/^www\./,""); if (host === "clayarena.com") return "clayarena"; if (host === "leirdue.net") return "leirdue_net"; } catch { /* A malformed source cannot prove its provider. */ }
  }
  const legacy = row.import_log || row.notes || "";
  if (/(?:^|\.\s*)source:\s*clayarena(?:\.|\s|$)/i.test(legacy)) return "clayarena";
  if (/(?:^|\.\s*)source:\s*leirdue_net(?:\.|\s|$)/i.test(legacy) || /leirdue import/i.test(legacy)) return "leirdue_net";
  return null;
}

export function originalResultUrl(row: SourceRow) {
  const provider = resultImportProvider(row);
  if (!provider) return null;
  for (const raw of [row.result_source_url,row.import_metadata?.sourceUrl,row.leirdue_result_url]) {
    if (typeof raw !== "string") continue;
    try {
      const url = new URL(raw), host = url.hostname.toLowerCase().replace(/^www\./,"");
      if (["https:","http:"].includes(url.protocol) && host === (provider === "clayarena" ? "clayarena.com" : "leirdue.net")) return url.href;
    } catch { /* Preserve malformed source data without offering an unsafe navigation. */ }
  }
  return null;
}
