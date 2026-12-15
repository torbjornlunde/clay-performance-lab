# Result-save validation — 2026-12-15

Quick score used zero for empty course entries and clamped entered scores to the target count. In misses mode this could turn empty fields into a full house. The draft now preserves unknown hits/misses, validates whole numbers and course assignment, and creates a submission only when every course is complete. A genuine zero remains valid when entered explicitly. Nonstandard lengths and start-course orders remain supported; course rendering is bounded at 200 to prevent malformed input from expanding an unbounded list. Displayed totals and persisted metadata use the same validated draft.

The post-merge #351 P2 found an incomplete cache-proof binding: if background ingestion refreshed a legacy 72/187 row to 72/75, URL/name existence at the new version could authorize the old tab's numeric values. Proof now identifies the actual cached snapshot (source, name, parser version, parsed timestamp, score, target count, winner and series), is issued with the candidate, and is re-created from stored rows at save. The submitted original parsed values must match it. Reviewed changes may differ from those originals and remain recorded as user corrections. An old tab has no matching snapshot key; a current key with old original values also fails. This is consistency evidence, not a secret or an authorization credential.

The mandatory cache-refresh message now directs the user to Refresh original result rather than suggesting that editing a number can bypass the gate. No database migration or automatic change to saved shooting records.

Tests cover missing/partial entries, explicit zero, full houses, both modes, out-of-range/negative/fractional values, uneven course targets, unusual lengths, start order and 120-course cards. Cache save tests reproduce background refresh behind an old tab, mismatched key/originals and valid reviewed corrections. Existing duplicate regressions include excluded Test/Demo source identities.

Actual production checks on #351: year search returned 32 unverified previews with unknown target/winner values and disabled selection. Refresh original result for XXL Cup fetched 72/75, winner 73 and placement 2 from the live source, then retained the possible-duplicate pause. Quick score entered 23+25+24 / 75 for the same date/discipline and paused at the existing record before insertion. No duplicate was saved.

What's new v13.12.26. Social: a later reliability roundup candidate, nothing published. No unrelated feature or v1 signoff. Final deployment checks remain required for this follow-up.
