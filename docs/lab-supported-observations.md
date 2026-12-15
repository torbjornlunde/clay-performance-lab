# Supported miss observations and qualified uncertainty

Follow-up to the two post-merge #347 review findings. The logger stores supported specific locations in `where_miss` and per-clay equivalents. Its supported reason choices are broad categories. The previous AI gate required specific `main_reason` values that ordinary users could not create.

The corrected evidence packet separates per-clay recorded locations (`repeatedMissObservations`) from documented cause labels (`repeatedMissCategories`). At least six known location observations in the same discipline, Training/Competition type, total-target length and shooting-format group, with a location repeated at least three times across two sessions, allow an exploratory test. Unknown discipline/length does not qualify. Causes, exposure, confidence and rates are not fabricated. Per-clay explicit unknowns do not inherit a shared location. First/second fields remain tied to the logged shooting order, including reversed pairs.

Older forms preselected Behind/Technical/Normal. New and missing edit values now start Not sure/Unknown/Unknown; existing saved values are preserved. Historical location patterns are explicitly described as self-recorded and potentially affected by those old defaults. Fresh comparable observation is required before choosing a technique change. No bulk reinterpretation of historic user data is safe from these fields alone.

The causal-exclusion guard now permits explicit negations such as “do not rule out timing” and “cannot conclude the cause is fatigue”, including the deterministic fallback's own uncertainty text. It continues rejecting the actual unsupported production timing claim and affirmative causal exclusions. This text check is a supplementary guard, not a proof of natural-language entailment.

Regression coverage uses actual supported UI fields, not a fabricated Behind cause. It tests rich and sparse evidence, double misses, explicit unknowns, incompatible scopes, original 122/123 fixtures, packet propagation and both route paths. Automated tests do not replace production interaction checks.

What's new: v10.12.26. Social: candidate for a later reliability roundup, no separate post prepared or published. No database change or unrelated feature.
