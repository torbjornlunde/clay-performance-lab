import { isStatisticalSession } from "../results/provenance";
import { postTargetUnitLabel } from "../disciplines";
import { normalizeLeirdueDisciplineLabel } from "../leirdue/normalize";
import { scoreFromMisses, totalMisses } from "../misses/scoring";
import { competitionContextTagLabel, normalizeCompetitionContextTags } from "../competitionContext";
import { currentAcceptedReflectionEvidence, type ReflectionEvidenceSource, type ReviewableReflectionEvidence } from "../ai/currentReflectionEvidence";
import { acceptedEvidenceSentence } from "../ai/reflectionEvidence";

export type AnalysisSession = {
  data_origin?: string | null;
  id: string;
  name?: string | null;
  discipline?: string | null;
  session_type?: string | null;
  own_score?: number | null;
  winning_score?: number | null;
  total_targets?: number | null;
  post_count?: number | null;
  targets_per_post?: number | null;
  created_at?: string | null;
  competition_date?: string | null;
  leirdue_result_url?: string | null;
};

export type AnalysisMiss = {
  id?: string;
  course_number: number | null;
  target_position?: number | null;
  target_number: number | null;
  target_label?: string | null;
  target_type?: string | null;
  direction?: string | null;
  where_miss?: string | null;
  main_reason?: string | null;
  first_main_reason?: string | null;
  second_main_reason?: string | null;
  is_reversed_order?: boolean | null;
  target_read?: string | null;
  missed_target?: string | null;
  created_at?: string | null;
};

export type PostTargetAnalysisRow = {
  post_number: number | null;
  target_position: number | null;
  presentation_number?: number | null;
  presentation_type?: string | null;
  position_in_presentation?: number | null;
  target_label?: string | null;
  target_type?: string | null;
  direction?: string | null;
  angle?: string | null;
  speed?: string | null;
  distance?: string | null;
  difficulty?: string | null;
  notes?: string | null;
};

export type PrivateSessionAnalysisNote = {
  id?: string;
  updated_at?: string;
  note_scope: "session" | "post";
  post_number?: number | null;
  body?: string | null;
  context_tags?: string[] | null;
};

export type ScorecardImportSummary = {
  reviewed_total_targets: number;
  reviewed_hits: number;
  reviewed_misses: number;
  inserted_misses?: number | null;
  skipped_duplicates?: number | null;
  created_at?: string | null;
};

export const ANALYSIS_THRESHOLDS = {
  dominantShare: 0.4,
  repeatedCount: 3,
  concentrationShare: 0.5,
  closePercentagePoints: 3,
  recentHistoryLimit: 10,
  smallSample: 3,
};

const PLACEHOLDERS = new Set([
  "",
  "unknown",
  "not sure",
  "notsure",
  "details not added",
  "detail not added",
  "not added",
  "n/a",
  "na",
  "none",
  "null",
  "-",
]);

export function isMissingAnalyticalValue(value: unknown) {
  if (value === null || value === undefined) return true;
  return PLACEHOLDERS.has(String(value).trim().toLowerCase());
}

function pct(n: number) { return `${n.toFixed(1).replace(/\.0$/, "")}%`; }
function hitPct(score: number, total: number) { return total > 0 ? (score / total) * 100 : null; }
function key(value: unknown) { return isMissingAnalyticalValue(value) ? null : String(value).trim(); }
function count<T extends string | number>(values: Array<T | null | undefined>) {
  const out = new Map<string, number>();
  for (const value of values) {
    if (value === null || value === undefined || value === "") continue;
    const k = String(value);
    out.set(k, (out.get(k) || 0) + 1);
  }
  return [...out.entries()].sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0]));
}
function topSupported(entries: [string, number][], total: number, min = ANALYSIS_THRESHOLDS.repeatedCount) {
  const first = entries[0];
  if (!first) return null;
  if (first[1] >= min || first[1] / Math.max(1,total) >= ANALYSIS_THRESHOLDS.dominantShare) return first;
  return null;
}
function normalizeDiscipline(value?: string | null) { return normalizeLeirdueDisciplineLabel(value).discipline; }
function sessionDateValue(s: AnalysisSession) {
  const value = s.competition_date || s.created_at;
  if (!value) return null;
  const dateOnly = String(value).slice(0, 10);
  const parsed = Date.parse(`${dateOnly}T00:00:00Z`);
  return Number.isFinite(parsed) ? parsed : null;
}
function sortDateValue(s: AnalysisSession) { return sessionDateValue(s) ?? 0; }
function average(nums: number[]) { return nums.length ? nums.reduce((a,b)=>a+b,0)/nums.length : null; }
function median(nums: number[]) { if(!nums.length) return null; const s=[...nums].sort((a,b)=>a-b); const mid=Math.floor(s.length/2); return s.length%2?s[mid]:(s[mid-1]+s[mid])/2; }
function compare(current: number, avg: number | null) { if(avg === null) return null; const diff=current-avg; const close=ANALYSIS_THRESHOLDS.closePercentagePoints; return diff > close ? "above" : diff < -close ? "below" : "close to"; }

export type ClayAtom = {
  postNumber: number;
  targetPosition: number;
  presentationNumber: number | null;
  positionInPresentation: number | null;
  setup?: PostTargetAnalysisRow;
  source: "target_position" | "presentation";
  shotPosition?:number|null;
};

function targetRowsForPresentation(targets: PostTargetAnalysisRow[], post: number, presentation: number | null | undefined) {
  return targets
    .filter(t => Number(t.post_number) === post && Number(t.presentation_number) === Number(presentation))
    .sort((a,b)=>Number(a.target_position)-Number(b.target_position));
}

function atomFromRow(row: PostTargetAnalysisRow | undefined, source: ClayAtom["source"]): ClayAtom | null {
  if (!row || !row.post_number || !row.target_position) return null;
  return { postNumber: Number(row.post_number), targetPosition: Number(row.target_position), presentationNumber: row.presentation_number ?? null, positionInPresentation: row.position_in_presentation ?? null, setup: row, source };
}

export function expandMissToClayAtoms(miss: AnalysisMiss, targets: PostTargetAnalysisRow[]) {
  const post = Number(miss.course_number || 0);
  if (!post) return { atoms: [] as ClayAtom[], ambiguous: true };
  if (miss.target_position && !String(miss.missed_target || "").toLowerCase().includes("both")) {
    const setup = targets.find(t => Number(t.post_number) === post && Number(t.target_position) === Number(miss.target_position));
    return {
      atoms: [{ postNumber: post, targetPosition: Number(miss.target_position), presentationNumber: setup?.presentation_number ?? miss.target_number ?? null, positionInPresentation: setup?.position_in_presentation ?? null, shotPosition: setup?.position_in_presentation ? (miss.is_reversed_order ? 3-setup.position_in_presentation : setup.position_in_presentation) : null, setup, source: "target_position" as const }],
      ambiguous: false,
    };
  }
  const positioned=miss.target_position ? targets.find(t=>t.post_number===post && t.target_position===miss.target_position) : null;
  const rows = targetRowsForPresentation(targets, post, positioned?.presentation_number ?? miss.target_number);
  const missed = String(miss.missed_target || "").toLowerCase();
  if (missed.includes("both")) {
    const first = rows.find(r => r.position_in_presentation === 1);
    const second = rows.find(r => r.position_in_presentation === 2);
    const atoms = [first && atomFromRow(first, "presentation"), second && atomFromRow(second, "presentation")].filter(Boolean) as ClayAtom[];
    return { atoms:atoms.map(atom=>({...atom,shotPosition:miss.is_reversed_order ? 3-atom.positionInPresentation! : atom.positionInPresentation})), ambiguous: atoms.length !== 2 };
  }
  if (missed.includes("first")) {
    const atom = atomFromRow(rows.find(r => r.position_in_presentation === (miss.is_reversed_order ? 2 : 1)) as PostTargetAnalysisRow, "presentation");
    return { atoms: atom ? [{...atom,shotPosition:1}] : [], ambiguous: !atom };
  }
  if (missed.includes("second")) {
    const atom = atomFromRow(rows.find(r => r.position_in_presentation === (miss.is_reversed_order ? 1 : 2)) as PostTargetAnalysisRow, "presentation");
    return { atoms: atom ? [{...atom,shotPosition:2}] : [], ambiguous: !atom };
  }
  if (missed.includes("single")) {
    const row = rows.length === 1 ? rows[0] : rows.find(r => r.presentation_type === "single");
    const atom = atomFromRow(row as PostTargetAnalysisRow, "presentation");
    return { atoms: atom ? [atom] : [], ambiguous: !atom };
  }
  return { atoms: [] as ClayAtom[], ambiguous: true };
}

function uniqueClayAtoms(expanded: Array<{ atoms: ClayAtom[]; ambiguous: boolean }>) {
  const unique = new Map<string, ClayAtom>();
  let duplicateCount = 0;
  let ambiguousRows = 0;
  for (const item of expanded) {
    if (item.ambiguous) ambiguousRows++;
    for (const atom of item.atoms) {
      const key = `${atom.postNumber}:${atom.targetPosition}`;
      if (unique.has(key)) duplicateCount++;
      else unique.set(key, atom);
    }
  }
  return { atoms: [...unique.values()], duplicateCount, ambiguousRows };
}

/** One reason per missed clay, retaining unknown causes and double-miss detail. */
export function missCauseValues(miss:AnalysisMiss) {
  const shared=key(miss.main_reason);
  if(miss.missed_target==="Both targets in pair") return [key(miss.first_main_reason)||shared,key(miss.second_main_reason)||shared];
  return [key(miss.missed_target==="Second target in pair" ? miss.second_main_reason : miss.first_main_reason)||shared];
}

/** Failure rates require reconciled missed clays and reviewed complete exposure. */
export function buildTargetExposure(input:{total:number|null;score:number|null;misses:AnalysisMiss[];targets:PostTargetAnalysisRow[];reviewedComplete:boolean}) {
  const mapping=uniqueClayAtoms(input.misses.map(miss=>expandMissToClayAtoms(miss,input.targets)));
  const coordinates=new Set(input.targets.map(row=>`${row.post_number}:${row.target_position}`));
  const posts=new Map<number,number[]>();
  for(const row of input.targets) if(row.post_number && row.target_position){const positions=posts.get(row.post_number)||[];positions.push(row.target_position);posts.set(row.post_number,positions);}
  const contiguous=[...posts.values()].every(positions=>positions.reduce((max, position)=>Math.max(max,position),0)===positions.length) && posts.size===[...posts.keys()].reduce((max,post)=>Math.max(max,post),0);
  const completeSetup=input.total!==null && input.total>0 && input.targets.length===input.total && coordinates.size===input.total && contiguous && input.targets.every(row=>Number.isInteger(row.post_number)&&Number(row.post_number)>0&&Number.isInteger(row.target_position)&&Number(row.target_position)>0);
  const expected=input.score!==null && input.total!==null ? input.total-input.score : null;
  const completeMissLog=expected!==null && Number.isInteger(expected) && expected>=0 && expected===totalMisses(input.misses) && mapping.atoms.length===expected && mapping.ambiguousRows===0 && mapping.duplicateCount===0;
  const groups=new Map<string,{targetType:string;programmed:number;recordedMisses:number}>();
  let classified=0;
  for(const row of input.targets){const label=key(row.target_type);if(!label)continue;classified++;const group=groups.get(label)||{targetType:label,programmed:0,recordedMisses:0};group.programmed++;groups.set(label,group);}
  for(const atom of mapping.atoms){const label=key(atom.setup?.target_type);if(label && groups.has(label))groups.get(label)!.recordedMisses++;}
  const ratesSupported=completeSetup && completeMissLog && classified===input.total && input.reviewedComplete;
  return {programmedTargets:input.targets.length,classifiedTargets:classified,unknownCharacteristics:input.targets.length-classified,completeSetup,completeMissLog,ratesSupported,
    groups:[...groups.values()].map(group=>({...group,presented:ratesSupported?group.programmed:null,missRate:ratesSupported?group.recordedMisses/group.programmed:null}))};
}

export function buildDeterministicSessionAnalysis(input: {
  session: AnalysisSession;
  misses: AnalysisMiss[];
  scorecardImport?: ScorecardImportSummary | null;
  postTargets?: PostTargetAnalysisRow[];
  history?: AnalysisSession[];
  privateNotes?: PrivateSessionAnalysisNote[];
  reflectionEvidence?: ReviewableReflectionEvidence[];
  reflectionEvidenceSources?: ReflectionEvidenceSource[];
  includePrivateNotes?: boolean;
}) {
  const postTargets = input.postTargets || [];
  const weightedMisses = totalMisses(input.misses);
  const totalTargets = input.scorecardImport?.reviewed_total_targets ?? input.session.total_targets ?? null;
  const rawScore = input.scorecardImport?.reviewed_hits ?? input.session.own_score;
  const score = typeof rawScore === "number" && Number.isFinite(rawScore) && rawScore >= 0 && (totalTargets === null || rawScore <= totalTargets) ? rawScore : null;
  const calculatedMisses = score !== null && totalTargets !== null ? totalTargets - score : null;
  const missTotal = input.scorecardImport?.reviewed_misses ?? calculatedMisses ?? weightedMisses;
  const missLogCoverage = calculatedMisses === null ? "unknown" : weightedMisses === calculatedMisses ? "complete" : weightedMisses < calculatedMisses ? "partial" : "inconsistent";
  const currentPct = score !== null ? hitPct(score, totalTargets || 0) : null;
  const findings: string[] = [];
  const missingData: string[] = [];
  const recommendations: Array<{title:string;evidence:string}> = [];
  const notesBasedContext = input.includePrivateNotes ? summarizePrivateNotesContext(input.privateNotes || []) : null;
  const acceptedReflectionEvidence = input.includePrivateNotes
    ? currentAcceptedReflectionEvidence(input.reflectionEvidence || [], input.reflectionEvidenceSources || [])
    : [];
  const reflectionContext = acceptedReflectionEvidence.map((item) => ({
    basis: item.evidence_basis,
    category: item.category,
    normalizedValue: item.normalized_value,
    sentence: acceptedEvidenceSentence(item),
  }));
  const unitLabel = postTargetUnitLabel(input.session.discipline).toLowerCase();

  findings.push(`Score: ${score ?? "unknown"}/${totalTargets ?? "unknown"}${currentPct === null ? "" : ` (${pct(currentPct)})`}.`);
  findings.push(`Registered missed clays: ${weightedMisses}. Missed clays from final score: ${calculatedMisses ?? "unknown"}. Miss log coverage: ${missLogCoverage}.`);

  const expanded = input.misses.map(m => expandMissToClayAtoms(m, postTargets));
  const unique = uniqueClayAtoms(expanded);
  const atoms = unique.atoms;
  const mappedCount = atoms.length;
  const ambiguousClayCount = Math.max(0, missTotal - mappedCount);
  const inconsistentMapping = mappedCount > missTotal;
  const completeUniqueMapping = mappedCount === missTotal && ambiguousClayCount === 0 && unique.duplicateCount === 0 && unique.ambiguousRows === 0 && !inconsistentMapping;
  if (unique.duplicateCount > 0) missingData.push(`${unique.duplicateCount} duplicate mapped clay coordinate${unique.duplicateCount === 1 ? " was" : "s were"} deduplicated before analysis.`);
  if (inconsistentMapping) missingData.push(`Mapped clay coordinates (${mappedCount}) exceed reviewed misses (${missTotal}); post and target pattern conclusions are suppressed until the data is reconciled.`);
  const patternAtoms = inconsistentMapping ? [] : atoms;
  const patternMappedCount = inconsistentMapping ? 0 : mappedCount;
  const byPost = count(patternAtoms.map(a => a.postNumber));
  const topPost = topSupported(byPost, patternMappedCount, 2);
  if (topPost) findings.push(`${topPost[1]} mapped misses came on ${unitLabel} ${topPost[0]} (${patternMappedCount} of ${missTotal} reviewed misses mapped).`);
  if (byPost.length >= 2 && byPost[0][1] + byPost[1][1] >= Math.max(3, Math.ceil(patternMappedCount * ANALYSIS_THRESHOLDS.concentrationShare))) {
    findings.push(`Most mapped misses came on ${unitLabel}s ${byPost[0][0]} and ${byPost[1][0]} (${byPost[0][1] + byPost[1][1]} of ${patternMappedCount} mapped misses).`);
  }
  const postCount = Number(input.session.post_count || 0);
  const targetsPerPost = Number(input.session.targets_per_post || 0);
  const completeEqualPostStructure = postCount > 0 && targetsPerPost > 0 && typeof totalTargets === "number" && postCount * targetsPerPost === totalTargets;
  if (completeEqualPostStructure && completeUniqueMapping) {
    const postStats = Array.from({length: postCount}, (_,i)=>{ const post=i+1; const misses=atoms.filter(a=>a.postNumber===post).length; return {post, misses, hits: targetsPerPost-misses, missRate: misses/targetsPerPost}; });
    const best = Math.min(...postStats.map(p=>p.missRate));
    const worst = Math.max(...postStats.map(p=>p.missRate));
    const strongest = postStats.filter(p=>p.missRate===best).map(p=>p.post);
    const weakest = postStats.filter(p=>p.missRate===worst).map(p=>p.post);
    if (best === worst) {
      findings.push(`All ${unitLabel}s performed equally by mapped miss rate (${Math.round(best * targetsPerPost)} misses each).`);
    } else {
      findings.push(`Strongest ${strongest.length === 1 ? unitLabel : `${unitLabel}s`}: ${strongest.join(", ")} (${Math.round(best * targetsPerPost)} misses each).`);
      findings.push(`Weakest ${weakest.length === 1 ? unitLabel : `${unitLabel}s`}: ${weakest.join(", ")} (${Math.round(worst * targetsPerPost)} misses each).`);
    }
  } else if (completeEqualPostStructure && input.scorecardImport) {
    missingData.push(`Exact strongest and weakest ${unitLabel}s cannot be identified until every reviewed miss maps to one unique target coordinate.`);
  }
  if (input.misses.length && ambiguousClayCount > 0) missingData.push(`${ambiguousClayCount} reviewed misses could not be mapped to exact target positions from the available target setup.`);
  if (input.misses.length && mappedCount < missTotal) missingData.push("Target descriptions are missing for some imported misses, so target type, direction and pair-position patterns are limited.");
  const posEntries = count(patternAtoms.map(x => x.shotPosition === 1 ? "first target" : x.shotPosition === 2 ? "second target" : null));
  const topPos = topSupported(posEntries, patternMappedCount);
  if (topPos) findings.push(`${topPos[1]} mapped misses were on the ${topPos[0]} of a presentation.`);
  const label = topSupported(count(patternAtoms.map(x => key(x.setup?.target_label))), patternMappedCount);
  if (label) findings.push(`Target ${label[0]} was missed ${label[1]} times in mapped misses.`);
  const direction = topSupported(count(patternAtoms.map(x => key(x.setup?.direction))), patternMappedCount);
  if (direction) findings.push(`${direction[1]} mapped misses involved ${direction[0]} targets.`);
  const targetExposure=buildTargetExposure({total:totalTargets,score,misses:input.misses,targets:postTargets,reviewedComplete:Boolean(input.scorecardImport && input.scorecardImport.reviewed_hits===score && input.scorecardImport.reviewed_total_targets===totalTargets && input.scorecardImport.reviewed_hits+input.scorecardImport.reviewed_misses===input.scorecardImport.reviewed_total_targets)});
  for(const group of targetExposure.groups) if(group.missRate!==null) findings.push(`${group.targetType}: ${group.recordedMisses}/${group.presented} reviewed presented clays missed (${pct(group.missRate*100)}).`);
  const targetType = topSupported(count(patternAtoms.map(x => key(x.setup?.target_type))), patternMappedCount);
  if (targetType) findings.push(`${targetType[1]} mapped misses involved ${targetType[0]} targets.`);

  const reasonEntries = count(input.misses.flatMap(missCauseValues));
  const whereEntries = count(input.misses.map(m => key(m.where_miss)));
  const reason = topSupported(reasonEntries, weightedMisses);
  if (reason) findings.push(`Manual miss reason pattern: ${reason[0]} (${reason[1]} misses).`);
  const where = topSupported(whereEntries, input.misses.length);
  if (where) findings.push(`Manual miss location pattern: ${where[0]} (${where[1]} misses).`);
  if (!reasonEntries.length && !whereEntries.length && input.misses.length) missingData.push("Manual miss reasons have not been added; imported placeholder values are ignored instead of treated as findings.");

  if (topPost) recommendations.push({ title: `Recreate ${unitLabel} ${topPost[0]} first.`, evidence: `It contained ${topPost[1]} mapped misses from the reviewed scorecard.` });
  if (topPos && missLogCoverage === "complete") recommendations.push({ title: `Practise transitions into the ${topPos[0]}.`, evidence: `${topPos[1]} mapped misses occurred in that proven presentation position.` });
  if (!postTargets.length && input.misses.length) recommendations.push({ title: "Add target descriptions for the mapped scorecard positions.", evidence: "Without available target setup, direction, speed and target-type repeats cannot be proven." });
  if (!recommendations.length && input.misses.length) recommendations.push({ title: "Repeat the most common mapped presentations from this reviewed scorecard.", evidence: "The scorecard gives missed target positions, while incomplete manual miss details are treated as missing evidence." });
  const evidencePriority = [
    ...acceptedReflectionEvidence.filter((item) => item.evidence_basis === "self_report"),
    ...acceptedReflectionEvidence.filter((item) => item.evidence_basis === "ai_inference"),
  ];
  for (const item of evidencePriority) {
    if (recommendations.length >= 3) break;
    const strongerObservedEvidence =
      (item.category === "target_type" && Boolean(targetType)) ||
      (item.category === "direction" && Boolean(direction)) ||
      (item.category === "location" && Boolean(topPost || where)) ||
      (item.category === "possible_issue" && Boolean(reason));
    if (strongerObservedEvidence) continue;
    if (recommendations.some((recommendation) => `${recommendation.title} ${recommendation.evidence}`.toLowerCase().includes(item.normalized_value.toLowerCase()))) continue;
    recommendations.push(item.evidence_basis === "self_report"
      ? { title: `Use your reported ${item.label} as a cue in the next practice.`, evidence: `You reported ${item.label}; this is self-reported context, not a proven cause.` }
      : { title: `Investigate whether ${item.label} is repeatable.`, evidence: `A reviewed AI hypothesis is that ${item.label}; it may be worth investigating, but it is not a proven cause.` });
  }

  const normalized = normalizeDiscipline(input.session.discipline);
  const viewedDate = sessionDateValue(input.session);
  const history = (input.history || []).filter(isStatisticalSession)
    .filter(s => {
      if (s.id === input.session.id || normalizeDiscipline(s.discipline) !== normalized || typeof s.own_score !== "number" || typeof s.total_targets !== "number" || s.total_targets <= 0) return false;
      if (viewedDate === null) return true;
      const candidateDate = sessionDateValue(s);
      return candidateDate !== null && candidateDate < viewedDate;
    });
  if (viewedDate === null) missingData.push("The viewed session has no usable date, so comparison sessions are same-discipline results but are not described as earlier.");
  function comparison(type: "Competition" | "Training") {
    const rows = history.filter(s => s.session_type === type).sort((a,b)=>sortDateValue(b)-sortDateValue(a)).slice(0, ANALYSIS_THRESHOLDS.recentHistoryLimit);
    const pcts = rows.map(s => (Number(s.own_score) / Number(s.total_targets)) * 100);
    const avg = average(pcts), med = median(pcts);
    return { sessionType:type, sampleSize:rows.length, averagePercentage:avg, medianPercentage:med, result: currentPct === null ? null : compare(currentPct, avg), message: rows.length ? `${type}: current result is ${compare(currentPct || 0, avg)} your ${viewedDate === null ? "same-discipline" : "earlier"} average of ${pct(avg || 0)} (${rows.length} sessions).` : `${type}: no earlier comparable sessions found.` };
  }
  const competitionComparison = comparison("Competition");
  const trainingComparison = comparison("Training");
  if (competitionComparison.sampleSize < ANALYSIS_THRESHOLDS.smallSample) missingData.push("Too few earlier Competition sessions for a high-confidence comparison.");
  if (trainingComparison.sampleSize < ANALYSIS_THRESHOLDS.smallSample) missingData.push("Too few earlier Training sessions for a high-confidence comparison.");

  let winningScore = null as null | { pointsBehind: number; percentageOfWinning: number; message: string };
  if (score !== null && typeof input.session.winning_score === "number" && input.session.winning_score > 0) {
    const pointsBehind = input.session.winning_score - score;
    const percentageOfWinning = (score / input.session.winning_score) * 100;
    winningScore = { pointsBehind, percentageOfWinning, message: `${pointsBehind} points behind winning score; ${pct(percentageOfWinning)} of winning score.` };
  } else missingData.push("Winning score is missing, so points behind the winner cannot be shown.");

  return {
    summary: { score, totalTargets, registeredMisses: weightedMisses, calculatedMisses, missLogCoverage, hitPercentage: currentPct, misses: missTotal, mappedMisses: mappedCount, ambiguousMisses: ambiguousClayCount, duplicateMappedMisses: unique.duplicateCount, inconsistentMapping },
    findings,
    targetExposure,
    competitionComparison,
    trainingComparison,
    winningScore,
    recommendations: recommendations.slice(0,3),
    notesBasedContext,
    reflectionContext,
    missingData: [...new Set(missingData)],
    confidence: { smallSample: competitionComparison.sampleSize < ANALYSIS_THRESHOLDS.smallSample || trainingComparison.sampleSize < ANALYSIS_THRESHOLDS.smallSample, thresholds: ANALYSIS_THRESHOLDS },
  };
}


export const PRIVATE_NOTES_ANALYSIS_CONTEXT_INSTRUCTIONS = [
  "Observed score and miss data are observed facts.",
  "Explicit context tags and accepted self-report evidence are user-provided context, not proven facts.",
  "Accepted AI inference is a reviewed hypothesis, not a proven cause.",
  "Do not infer semantic themes from raw private note text.",
].join(" ");

export function summarizePrivateNotesContext(notes: PrivateSessionAnalysisNote[]) {
  const usable = notes
    .map((note) => ({ scope: note.note_scope, postNumber: note.post_number ?? null, body: String(note.body || "").trim(), contextTags: normalizeCompetitionContextTags(note.context_tags) }))
    .filter((note) => note.body.length > 0 || note.contextTags.length > 0);
  if (!usable.length) return null;
  const explicitTags = [...new Set(usable.flatMap((note) => note.contextTags))];
  const postNumbers = [...new Set(usable.filter((note) => note.scope === "post" && note.postNumber).map((note) => Number(note.postNumber)))].sort((a,b)=>a-b);
  const summary: string[] = [];
  if (explicitTags.length) summary.unshift(`You marked ${explicitTags.map(competitionContextTagLabel).join(", ")} as relevant context. These are self-reported observations, not proven causes.`);
  if (usable.some((note) => note.scope === "session")) summary.push("A private session reflection is saved. Its raw text is not interpreted as a coaching theme.");
  if (postNumbers.length) summary.push(`Specific post comments were present for post${postNumbers.length === 1 ? "" : "s"} ${postNumbers.join(", ")}.`);
  return {
    heading: "Reflection context",
    noteCount: usable.length,
    hasSessionNote: usable.some((note) => note.scope === "session"),
    hasPostNotes: usable.some((note) => note.scope === "post"),
    themes: [],
    explicitTags,
    summary,
    instructions: PRIVATE_NOTES_ANALYSIS_CONTEXT_INSTRUCTIONS,
  };
}
