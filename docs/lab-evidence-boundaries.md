# Lab evidence boundaries — production finding and correction

The post-merge implementation review found an unreachable reason-based gate and a negation false positive. Both are corrected in the follow-up described in `lab-supported-observations.md`; specific locations are separate from documented causes. The historical implementation description below is superseded where it describes gate eligibility.

During the 2026-12-15 production audit, the full-history AI response converted an absence of a clear phase pattern into "timing ... is not a primary issue" and "reduces likelihood that round phase is a key factor". That inference was unsupported by sparse, unrepresentative logs. This is a release-blocking finding, not a passing AI test.

## Deterministic eligibility and scope

The engine now separates specific observations from broad Technical/Tactical/Mental/Target difficulty/Fatigue labels and from unknown causes. The December fixture has 122 records representing 123 missed clays: 106 unknown and 17 with broad labels, with no specific technical observation. A shared per-clay reader preserves explicit unknown first/second causes instead of filling them from a shared label. A self-reported Fatigue label is not technical diagnostic detail.

A technical test direction requires at least six specific recorded observations and a same-discipline specific category repeated at least three times across two sessions. This is a minimum gate for investigating a repeatable observation, not proof of a cause or a target-type weakness. Sparse position data cannot establish round-phase conclusions. Mixed discipline/programme comparisons no longer supply aggregate training/competition percentages to the model. Unsupported exposure groups and phase distributions are withheld from inference rather than offered as tempting denominators.

When the gate is not met, Lab and Coach brief produce a deterministic observation plan from selected counts and the relevant recorded discipline/category. It asks for complete comparable blocks, every presented/hit/missed clay, and actual observations, retaining unknown when appropriate. No model request or AI usage is recorded for this path. The UI labels it as a saved-data next step/brief, separately from AI output. Optional field enrichment is skipped for this path. Supported repeated specific observations retain the existing AI route and explicit hypothesis framing.

The response validator also rejects the causal exclusions observed in production and explicit causal-proof claims. This does not establish that arbitrary model prose is formally entailed by every source; production sampling remains required. The primary protection is the deterministic eligibility/scope boundary, not a prompt-only warning.

The older single-session miss analyzer now uses the same cause semantics. Raw position/presentation counts do not prescribe a technique fix or become "caused by" claims. Where specific observations are too sparse it asks for a complete comparable round; repeated documented observations can justify a controlled observation test.

## Regression evidence

- Original 65-session/122-record/123-clay fixture preserves weighted counts and identifies 106 unknown / 17 broad labels.
- The fixture cannot enable technical AI, round-phase conclusions or target-specific denominators.
- One-session repetition and broad labels do not enable technical AI; a specific repeated observation across two sessions can enable a test direction.
- The live causal-exclusion phrases are rejected.
- Low-detail Lab and Coach requests return a deterministic plan without calling the model; richer test fixtures still exercise schema, auth, entitlement, timeout and malformed-output handling.
- Both-clay records retain separate known/unknown values.

No database migration or score mutation. What's new v9.12.26. Social: candidate for a later evidence-quality roundup after production validation, no publishing.
