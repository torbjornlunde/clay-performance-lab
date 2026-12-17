"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { canonicalizeDiscipline, COMPAK_SPORTING, DISCIPLINE_OPTIONS, KOMPAKT_LEIRDUESTI, LEIRDUESTI } from "@/lib/disciplines";
import { supabase } from "@/lib/supabase/client";
import { recordAnalyticsEvent } from "@/lib/analytics";
import { normalizeDisciplines, prioritizedDisciplineOptions, shooterProfileDisplayName, type ShooterProfile } from "@/lib/profile";
import type { LeirdueCandidate, LeirdueDebugParseResult, LeirdueDuplicateMatch, LeirdueManualLinkParseResult, LeirdueSearchDebug } from "@/lib/leirdue/types";
import { extractLeirdueSourceIdentifiers, isStrongLeirdueIdentityMatch, leirdueDisciplineMatchesSelection, leirdueNameMatchReason, namesLikelyMatch, profileNameContainedInShooterText } from "@/lib/leirdue/normalize";
import { ContextualHelpCard } from "@/app/components/OnboardingHelp";
import { applyReviewedValue, candidateRenderIdentity, candidateSourceIdentity, correctedFieldNames, mergeReviewedCandidate, parsedValues, useReviewedSeriesTotal, validateLeirdueReviewedCandidate } from "@/lib/leirdue/review";
import { requestLeirdueDuplicateCheck } from "@/lib/leirdue/duplicateCheck";

const DEFAULT_DISCIPLINES = [COMPAK_SPORTING, KOMPAKT_LEIRDUESTI, LEIRDUESTI, "Sporting"];
// The initial/restart crawler alone has a 25s budget. Allow for authenticated
// reads and progress persistence too. Never schedule another request on failure.
const BATCH_TIMEOUT_MS = 60_000;

type EditableCandidate = LeirdueCandidate & { selected: boolean; localId: string; editorOpen?: boolean; duplicateNeedsRecheck?: boolean; saveStatus?: "saved" | "duplicate" | "error"; saveMessage?: string };
type CandidatePipelineDiagnostics = {
  backendCandidateCount: number;
  frontendReceivedCandidateCount: number;
  finalFilteredCandidateCount: number;
  renderedCardCount: number;
  confirmedRenderedCount: number;
  possibleRenderedCount: number;
  selectedRenderedCount: number;
  loadedFromCacheCandidateIds: string[];
  returnedByBackendCandidateIds: string[];
  receivedByFrontendCandidateIds: string[];
  afterFrontendDeduplicationCandidateIds: string[];
  afterStatusCategoryFilteringCandidateIds: string[];
  afterDisciplineFilteringCandidateIds: string[];
  afterVisibilityFilteringCandidateIds: string[];
  renderedCandidateIds: string[];
  lostBetweenCacheAndBackend: string[];
  lostBetweenBackendAndFrontend: string[];
  lostDuringFrontendFiltering: string[];
  lostDuringDeduplication: string[];
  lostDuringRendering: string[];
  exactLossReasonByCandidate: string[];
  duplicateReactKeys: string[];
  candidatesPerReactKey: string[];
  renderedUniqueKeyCount: number;
};

type SavedImportSummary = { id?: string; eventName: string; date: string | null; score: string };

type SaveResponse = {
  results?: { clientCandidateId?: string; candidate: LeirdueCandidate; status: "saved" | "duplicate" | "error"; id?: string; message?: string; duplicateMatches?: LeirdueDuplicateMatch[] }[];
  error?: string;
};

type SearchResponse = {
  candidates?: LeirdueCandidate[];
  debug?: LeirdueSearchDebug;
  continuationToken?: string | null;
  error?: string;
};

type DirectParseResponse = LeirdueDebugParseResult & { error?: string };
type LinkParseResponse = LeirdueManualLinkParseResult & { error?: string };
type ManualListChoice = LeirdueManualLinkParseResult["listChoices"][number];


function isLowQualitySummaryCandidate(candidate: LeirdueCandidate) {
  const text = `${candidate.name} ${candidate.listType || ""} ${candidate.notes}`.toLowerCase();
  const percentageHeavy = /\b\d{1,3}(?:[,.]\d+)?\s*%/.test(text) || /(percentageheavy|prosent|percentage)/.test(text);
  const summaryList = /(ranking|cup sammenlagt|sammenlagt premiering|klasseføring|klasseforing|sesong|season|multiEventSummary|cupSummary)/i.test(text);
  const missingUsableScore = candidate.ownScore === null || (candidate.totalTargets === null && !candidate.sourceRefreshRequired);
  return candidate.category === "control" || percentageHeavy || summaryList || missingUsableScore;
}

function candidateUsesMainResultList(candidate: LeirdueCandidate) {
  const listType = (candidate.listType || "").toLowerCase();
  if (listType === "overall list" || listType === "main result list") return true;
  if (listType === "class list") return false;
  const text = `${candidate.name} ${candidate.listType || ""} ${candidate.notes}`.toLowerCase();
  if (/(class list|klassedelt|klassevis|class\s+(?:a|b|c|d|e|junior|veteran)|klasse\s+(?:a|b|c|d|e|junior|veteran))/.test(text)) return false;
  return /(overall list|main result list|sammenlagt|total|totalt|resultat|resultater|alle|hovedliste|hovedresultat)/.test(text);
}

function candidateHasUsableSourceList(candidate: LeirdueCandidate) {
  const ids = candidateSourceIds(candidate);
  const listType = (candidate.listType || "").toLowerCase();
  return Boolean(ids.stevneId && ids.listeId && listType !== "class list");
}

function visibleImportCandidate(candidate: EditableCandidate) {
  if (candidate.sourceRefreshRequired) return candidate.category === "review" && candidate.ownScore !== null && !isLowQualitySummaryCandidate(candidate);
  if (isManualLinkCandidate(candidate)) return candidate.ownScore !== null && candidate.totalTargets !== null;
  if (candidate.category === "recommended") return !isLowQualitySummaryCandidate(candidate);
  if (candidate.category === "review") return candidate.ownScore !== null && candidate.totalTargets !== null && !isLowQualitySummaryCandidate(candidate);
  return false;
}

function isManualLinkCandidate(candidate: LeirdueCandidate) {
  return /Manual link import parsed row/i.test(candidate.notes || "");
}

function hasImportableResultScore(candidate: LeirdueCandidate) {
  return candidate.ownScore !== null && candidate.totalTargets !== null;
}

function candidateSelectedByDefault(candidate: LeirdueCandidate) {
  if (/Manual link import parsed row/i.test(candidate.notes || "")) return false;
  return candidate.category === "recommended" && candidate.confidence === "high" && candidate.importRecommended && hasImportableResultScore(candidate) && (candidateUsesMainResultList(candidate) || candidateHasUsableSourceList(candidate)) && candidate.duplicateStatus !== "exact" && !candidate.alreadyImported;
}

function manualLinkNameMatchStatus(parsedName: string | null | undefined, profileName: string) {
  if (!parsedName || !profileName) return null;
  if (namesLikelyMatch(parsedName, profileName)) return { status: "matched_to_you" as const, reason: leirdueNameMatchReason(parsedName, profileName) };
  if (profileNameContainedInShooterText(parsedName, profileName)) return { status: "matched_to_you" as const, reason: "partial/initial match" as const };
  return null;
}

function performance(candidate: EditableCandidate) {
  if (candidate.ownScore === null || !candidate.winningScore || candidate.winningScore <= 0) return null;
  return (Number(candidate.ownScore) / Number(candidate.winningScore)) * 100;
}

function toEditable(candidate: LeirdueCandidate, index: number): EditableCandidate {
  const sourceIds = candidateSourceIds(candidate);
  const localId = `${candidateSourceIdentity({ ...candidate, ...sourceIds })}|${index}`;
  return {
    ...candidate,
    ...sourceIds,
    warnings: candidate.warnings || [],
    seriesScores: candidate.seriesScores || [],
    reviewedSeriesScores: [...(candidate.seriesScores || [])],
    originalParsed: parsedValues(candidate),
    selected: candidateSelectedByDefault(candidate),
    localId,
    clientCandidateId: localId,
    duplicateStatus: candidate.duplicateStatus || "new",
    duplicateMatches: candidate.duplicateMatches || [],
    shooterMatchStatus: candidate.shooterMatchStatus || null,
  };
}

function candidateEventId(candidate: LeirdueCandidate) {
  try {
    return new URL(candidate.leirdueUrl).searchParams.get("stevne") || candidate.leirdueUrl;
  } catch {
    return candidate.leirdueUrl;
  }
}

function candidateSourceIds(candidate: LeirdueCandidate) {
  return {
    stevneId: candidate.stevneId || extractLeirdueSourceIdentifiers(candidate.leirdueUrl).stevneId,
    listeId: candidate.listeId || extractLeirdueSourceIdentifiers(candidate.leirdueUrl).listeId,
  };
}

function candidateIdentity(candidate: LeirdueCandidate) {
  return candidateSourceIdentity(candidate);
}

function candidateRenderKey(candidate: EditableCandidate) {
  return candidateRenderIdentity(candidate);
}

function leirdueUiScopeKey(name: string, selectedYear: string, selectedDisciplines: string[]) {
  return `${name.toLowerCase().replace(/\s+/g, " ").trim()}|${selectedYear}|${selectedDisciplines.map((discipline) => discipline.toLowerCase().trim()).sort().join(",")}`;
}

function duplicateLabel(candidate: EditableCandidate) {
  if (candidate.duplicateStatus === "exact" || candidate.alreadyImported) return "Already imported";
  if (candidate.duplicateStatus === "possible") return "Possible duplicate";
  return "New result";
}

function candidateWarnings(candidate: EditableCandidate) {
  const warnings = new Set(candidate.warnings || []);
  if (!candidate.discipline || candidate.discipline === "Other") warnings.add("Could not detect discipline.");
  if (!candidate.seriesScores || candidate.seriesScores.length === 0) warnings.add("Could not detect series breakdown.");
  if (candidate.duplicateStatus === "possible") warnings.add("Possible duplicate.");
  if (candidate.duplicateStatus === "exact" || candidate.alreadyImported) warnings.add("Already imported.");
  return Array.from(warnings);
}

function canSelectCandidate(candidate: EditableCandidate) {
  return validateLeirdueReviewedCandidate(candidate).valid && candidate.duplicateStatus !== "exact" && !candidate.alreadyImported && candidate.saveStatus !== "saved";
}

function candidateMergeKey(candidate: LeirdueCandidate) {
  return candidateIdentity(candidate);
}

function candidateQualityRank(candidate: LeirdueCandidate) {
  const importableScore = hasImportableResultScore(candidate);
  if ((candidate.duplicateStatus === "exact" || candidate.alreadyImported) && importableScore) return 4;
  if (candidate.category === "recommended" && candidate.confidence === "high" && importableScore) return 5;
  if (candidate.category === "recommended" && importableScore) return 4;
  if (candidate.category === "review" && importableScore) return 3;
  if (candidate.ownScore !== null || candidate.totalTargets !== null) return 2;
  return 1;
}

function candidateStatusRank(candidate: LeirdueCandidate) {
  if (candidate.duplicateStatus === "exact" || candidate.alreadyImported) return 2;
  if (candidate.category === "recommended") return 4;
  if (candidate.category === "review") return 3;
  return 1;
}

function candidateTime(candidate: LeirdueCandidate) {
  return candidate.date ? new Date(`${candidate.date}T00:00:00`).getTime() : Number.MAX_SAFE_INTEGER;
}

function sortCandidatesForReview(candidateList: EditableCandidate[], disciplinePreferences: string[] = []) {
  return [...candidateList].sort((a, b) => {
    const matchRank = (candidate: EditableCandidate) => candidate.shooterMatchStatus === "matched_to_you" ? 3 : candidate.shooterMatchStatus === "possible_match" ? 2 : 1;
    const matchDiff = matchRank(b) - matchRank(a);
    if (matchDiff !== 0) return matchDiff;
    const preferenceDiff = Number(leirdueDisciplineMatchesSelection(b.discipline, disciplinePreferences)) - Number(leirdueDisciplineMatchesSelection(a.discipline, disciplinePreferences));
    if (preferenceDiff !== 0) return preferenceDiff;
    const dateDiff = candidateTime(a) - candidateTime(b);
    if (dateDiff !== 0) return dateDiff;
    const statusDiff = candidateStatusRank(b) - candidateStatusRank(a);
    if (statusDiff !== 0) return statusDiff;
    const qualityDiff = candidateQualityRank(b) - candidateQualityRank(a);
    if (qualityDiff !== 0) return qualityDiff;
    return (a.name || "").localeCompare(b.name || "");
  });
}

function visibleCandidateCount(candidates: EditableCandidate[]) {
  return candidates.filter((candidate) => candidate.category !== "control").length;
}

function candidateReviewCounts(candidateList: EditableCandidate[], disciplinePreferences: string[] = []) {
  const sorted = sortCandidatesForReview(candidateList, disciplinePreferences);
  const confirmed = sorted.filter((candidate) => candidate.category === "recommended" && visibleImportCandidate(candidate) && candidate.duplicateStatus !== "exact" && !candidate.alreadyImported);
  const possible = sorted.filter((candidate) => (candidate.category === "review" || isManualLinkCandidate(candidate)) && candidate.category !== "recommended" && visibleImportCandidate(candidate) && candidate.duplicateStatus !== "exact" && !candidate.alreadyImported);
  const alreadyImported = sorted.filter((candidate) => candidate.duplicateStatus === "exact" || candidate.alreadyImported);
  const ignored = sorted.filter((candidate) => candidate.duplicateStatus !== "exact" && !candidate.alreadyImported && !visibleImportCandidate(candidate));
  const reviewable = confirmed.length + possible.length;
  const total = reviewable + alreadyImported.length + ignored.length;
  return { confirmed, possible, alreadyImported, ignored, confirmedCount: confirmed.length, possibleCount: possible.length, alreadyImportedCount: alreadyImported.length, ignoredFailedCount: ignored.length, reviewableCount: reviewable, totalCandidateCount: total };
}

function candidateIds(candidateList: LeirdueCandidate[]) {
  return candidateList.map(candidateIdentity);
}

function missingIds(source: string[], target: string[]) {
  const targetSet = new Set(target);
  return Array.from(new Set(source.filter((id) => !targetSet.has(id))));
}

function duplicateKeyDiagnostics(candidateList: EditableCandidate[]) {
  const byKey = new Map<string, string[]>();
  candidateList.forEach((candidate) => {
    const key = candidateRenderKey(candidate);
    byKey.set(key, [...(byKey.get(key) || []), candidateIdentity(candidate)]);
  });
  const duplicateReactKeys = Array.from(byKey.entries()).filter(([, ids]) => ids.length > 1).map(([key]) => key);
  const candidatesPerReactKey = Array.from(byKey.entries()).map(([key, ids]) => `${key}: ${ids.join(", ")}`);
  return { duplicateReactKeys, candidatesPerReactKey, renderedUniqueKeyCount: byKey.size };
}

function buildCandidatePipelineDiagnostics(input: {
  loadedFromCache: EditableCandidate[];
  backendCandidates: LeirdueCandidate[];
  frontendReceived: LeirdueCandidate[];
  afterDeduplication: EditableCandidate[];
  reviewedCandidates: EditableCandidate[];
  grouped: ReturnType<typeof candidateReviewCounts>;
}): CandidatePipelineDiagnostics {
  const rendered = [...input.grouped.confirmed, ...input.grouped.possible];
  const loadedFromCacheCandidateIds = candidateIds(input.loadedFromCache);
  const returnedByBackendCandidateIds = candidateIds(input.backendCandidates);
  const receivedByFrontendCandidateIds = candidateIds(input.frontendReceived);
  const afterFrontendDeduplicationCandidateIds = candidateIds(input.afterDeduplication);
  const afterStatusCategoryFilteringCandidateIds = candidateIds([...input.grouped.confirmed, ...input.grouped.possible, ...input.grouped.alreadyImported, ...input.grouped.ignored]);
  const afterDisciplineFilteringCandidateIds = afterStatusCategoryFilteringCandidateIds;
  const afterVisibilityFilteringCandidateIds = candidateIds(rendered);
  const renderedCandidateIds = candidateIds(rendered);
  const lostDuringDeduplication = missingIds(receivedByFrontendCandidateIds, afterFrontendDeduplicationCandidateIds);
  const lostDuringFrontendFiltering = missingIds(afterFrontendDeduplicationCandidateIds, afterVisibilityFilteringCandidateIds);
  const lostDuringRendering = missingIds(afterVisibilityFilteringCandidateIds, renderedCandidateIds);
  const ignoredById = new Map(input.grouped.ignored.map((candidate) => [candidateIdentity(candidate), candidateReason(candidate)]));
  const importedById = new Map(input.grouped.alreadyImported.map((candidate) => [candidateIdentity(candidate), "Already imported or exact duplicate."]));
  const exactLossReasonByCandidate = Array.from(new Set([...lostDuringDeduplication, ...lostDuringFrontendFiltering, ...lostDuringRendering])).map((id) => {
    const reason = ignoredById.get(id) || importedById.get(id) || (lostDuringDeduplication.includes(id) ? "Removed during frontend deduplication by stable event/list/result identity." : lostDuringRendering.includes(id) ? "Present after visibility filtering but not rendered." : "Filtered out before rendering.");
    return `${id} => ${reason}`;
  });
  const keyDiagnostics = duplicateKeyDiagnostics(rendered);
  return {
    backendCandidateCount: input.backendCandidates.length,
    frontendReceivedCandidateCount: input.frontendReceived.length,
    finalFilteredCandidateCount: rendered.length,
    renderedCardCount: rendered.length,
    confirmedRenderedCount: input.grouped.confirmed.length,
    possibleRenderedCount: input.grouped.possible.length,
    selectedRenderedCount: rendered.filter((candidate) => candidate.selected && canSelectCandidate(candidate) && (candidate.duplicateStatus !== "possible" || candidate.allowDuplicateSave)).length,
    loadedFromCacheCandidateIds,
    returnedByBackendCandidateIds,
    receivedByFrontendCandidateIds,
    afterFrontendDeduplicationCandidateIds,
    afterStatusCategoryFilteringCandidateIds,
    afterDisciplineFilteringCandidateIds,
    afterVisibilityFilteringCandidateIds,
    renderedCandidateIds,
    lostBetweenCacheAndBackend: missingIds(loadedFromCacheCandidateIds, returnedByBackendCandidateIds),
    lostBetweenBackendAndFrontend: missingIds(returnedByBackendCandidateIds, receivedByFrontendCandidateIds),
    lostDuringFrontendFiltering,
    lostDuringDeduplication,
    lostDuringRendering,
    exactLossReasonByCandidate,
    ...keyDiagnostics,
  };
}

function mergeCandidates(current: EditableCandidate[], incoming: LeirdueCandidate[]) {
  const merged = new Map(current.map((candidate) => [candidateMergeKey(candidate), candidate]));
  incoming.forEach((candidate, index) => {
    const key = candidateMergeKey(candidate);
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, toEditable(candidate, current.length + index));
      return;
    }
    if (candidateQualityRank(candidate) > candidateQualityRank(existing)) {
      merged.set(key, mergeReviewedCandidate(existing, candidate));
    }
  });
  return sortCandidatesForReview(Array.from(merged.values()));
}

function normalizeSaveError(response: SaveResponse) {
  return response.error || "Could not save selected Leirdue results.";
}

function hasLikelySelectedYearWork(debug?: LeirdueSearchDebug) {
  if (!debug) return true;
  return debug.pendingListeIdQueueRemaining > 0 || debug.confirmedSelectedYearEventsRemaining > 0 || debug.likelySelectedYearEventsRemaining > 0 || debug.unknownYearEventsRemaining > 0;
}

function estimatedSearchProgress(debug: LeirdueSearchDebug | undefined) {
  const cache = debug?.cacheDiagnostics;
  const processed = cache?.previouslyProcessedAfterBatch || cache?.previouslyProcessed || debug?.scannedEventTotal || null;
  const remaining = cache?.remainingWorkAfterBatch ?? cache?.remainingWork ?? null;
  if (cache?.userSearchLiveCrawlStarted === false && cache.requestMode === "initial") {
    cache.progressProcessedCount = null;
    cache.progressRemainingCount = null;
    cache.progressTotalCount = null;
    cache.calculatedProgressPercent = null;
    cache.rawOverallProgressPercent = null;
    cache.displayedProgressPercent = null;
    cache.progressCalculationSource = "shared-cache-only";
    cache.progressCappedReason = cache.ingestionComplete ? null : "sharedIndexIncomplete";
    return null;
  }
  if (cache) {
    const stageProcessed = debug?.listeIdsScannedThisBatch || debug?.eventMenusFetchedThisBatch || cache.processedThisBatch || 0;
    const stageRemaining = debug?.pendingListeIdQueueRemaining || debug?.remainingEventQueueCount || 0;
    cache.currentProgressStage = debug?.listeIdsScannedThisBatch ? "Checking result lists" : debug?.eventMenusFetchedThisBatch ? "Checking event result menus" : cache.cachedCandidatesLoaded ? "Showing cached results" : "Discovering events";
    cache.stageProcessed = stageProcessed;
    cache.stageRemaining = stageRemaining;
    cache.stageTotal = stageProcessed + stageRemaining;
    cache.newlyDiscoveredWorkThisBatch = Math.max(debug?.listeIdsQueuedThisBatch || 0, debug?.queuedThisBatch || 0);
  }
  if (processed === null || remaining === null || processed < 0 || remaining < 0) {
    if (cache) {
      cache.progressProcessedCount = processed;
      cache.progressRemainingCount = remaining;
      cache.progressTotalCount = null;
      cache.calculatedProgressPercent = null;
      cache.rawOverallProgressPercent = null;
      cache.displayedProgressPercent = null;
      cache.progressCalculationSource = "unknown-work-counts";
      cache.progressCappedReason = "unknownTotalWork";
    }
    return null;
  }
  const total = processed + remaining;
  const calculated = total > 0 ? (processed / total) * 100 : 0;
  const complete = Boolean(cache?.completionProof?.valid && cache.cacheScopeComplete);
  const capped = complete ? 100 : Math.min(calculated, 99);
  if (cache) {
    cache.progressProcessedCount = processed;
    cache.progressRemainingCount = remaining;
    cache.progressTotalCount = total;
    cache.calculatedProgressPercent = calculated;
    cache.rawOverallProgressPercent = calculated;
    cache.displayedProgressPercent = capped;
    cache.progressCalculationSource = "processed-over-processed-plus-remaining";
    cache.progressCappedReason = complete ? null : "notCompleteProofValid";
  }
  return Math.max(0, Math.round(capped));
}

function likelyResultsLabel(count: number) {
  return `${count} likely result${count === 1 ? "" : "s"}`;
}

function autoSearchIncompleteMessage(visibleCount: number, reason: string) {
  return `Search incomplete. Found ${likelyResultsLabel(visibleCount)}. Reason: ${reason}.`;
}

function autoSearchCompleteMessage(visibleCount: number) {
  return `Search complete. Found ${likelyResultsLabel(visibleCount)}. Please review the list before saving.`;
}

function searchCounterMessage(scannedListCount: number, foundCount: number) {
  return `Searching Leirdue.net… ${scannedListCount} result lists checked — ${foundCount} reviewable results found so far`;
}

function formatDate(date: string | null) {
  if (!date) return "Missing date";
  const [yyyy, mm, dd] = date.split("-");
  if (!yyyy || !mm || !dd) return date;
  return `${dd}.${mm}.${yyyy}`;
}

function confidenceLabel(candidate: EditableCandidate) {
  if (candidate.category === "control") return "No match";
  return `${candidate.confidence[0].toUpperCase()}${candidate.confidence.slice(1)} confidence`;
}

function reviewStatusLabel(candidate: EditableCandidate) {
  if (candidate.saveStatus === "saved") return "Imported";
  if (candidate.saveStatus === "error") return "Failed";
  if (candidate.duplicateStatus === "exact" || candidate.alreadyImported) return "Already imported";
  if (candidate.duplicateStatus === "possible") return "Possible duplicate";
  if (isManualLinkCandidate(candidate) && candidate.ownScore !== null && candidate.totalTargets !== null) return candidate.shooterMatchStatus === "matched_to_you" ? "Likely match" : "Selectable result";
  if (isLowQualitySummaryCandidate(candidate)) return `Not importable — ${shortBlockerReason(candidate)}`;
  if (candidate.category === "recommended") return "Confirmed match";
  if (candidate.category === "review") return candidate.shooterMatchStatus === "matched_to_you" ? "Review before import" : "Possible match";
  return "Ignored / not matched";
}

function statusBadgeClass(candidate: EditableCandidate) {
  if (candidate.saveStatus === "error") return "danger";
  if (candidate.duplicateStatus === "exact" || candidate.alreadyImported) return "badgeBlue";
  if (isManualLinkCandidate(candidate) && candidate.ownScore !== null && candidate.totalTargets !== null) return candidate.shooterMatchStatus === "matched_to_you" ? "badgeGreen" : "badgeGold";
  if (candidate.duplicateStatus === "possible" || candidate.category === "review") return "badgeGold";
  if (candidate.category === "recommended") return "badgeGreen";
  return "badgeBlue";
}

function confidenceBadgeClass(candidate: EditableCandidate) {
  if (candidate.category === "control") return "badgeBlue";
  return candidate.confidence === "high" ? "badgeGreen" : candidate.confidence === "medium" ? "badgeGold" : "badgeBlue";
}

function candidateReason(candidate: EditableCandidate) {
  if (candidate.duplicateStatus === "exact" || candidate.alreadyImported) return "Already imported from Leirdue.net or matching saved result.";
  if (candidate.duplicateStatus === "possible") return candidate.duplicateMatches?.[0]?.reason || "Possible duplicate.";
  if (isLowQualitySummaryCandidate(candidate)) return longBlockerReason(candidate);
  if (isManualLinkCandidate(candidate) && candidate.ownScore !== null && candidate.totalTargets !== null) return "Parsed from the pasted result list. Select it if this is your result.";
  if (candidate.shooterMatchStatus === "unmatched") return "Shooter name did not match.";
  if (candidate.shooterMatchStatus === "possible_match") return "Possible match — please review before importing.";
  if (!candidate.date) return "Missing date.";
  if (!candidate.discipline || candidate.discipline === "Other") return "Discipline not recognized.";
  if (candidate.ownScore === null) return "Could not identify a valid score.";
  if (candidate.totalTargets === null) return "Missing total target count.";
  if (candidate.category === "control") return longBlockerReason(candidate);
  if (candidate.confidence === "low" || candidate.category === "review") return "Possible match — please review before importing.";
  return "Ready for review.";
}

function shortBlockerReason(candidate: LeirdueCandidate) {
  const reason = longBlockerReason(candidate).toLowerCase();
  if (reason.includes("percentage") || reason.includes("ranking")) return "ranking/control data";
  if (reason.includes("outside")) return "outside selected year";
  if (reason.includes("discipline")) return "discipline is not selected";
  if (reason.includes("total target")) return "missing total targets";
  if (reason.includes("score")) return "no valid score";
  return "review details";
}

function longBlockerReason(candidate: LeirdueCandidate) {
  const text = `${candidate.name} ${candidate.listType || ""} ${candidate.notes} ${(candidate.warnings || []).join(" ")}`.toLowerCase();
  if (candidate.duplicateStatus === "exact" || candidate.alreadyImported) return "Duplicate of an existing imported result.";
  if (/(percentageheavy|prosent|percentage|\b\d{1,3}(?:[,.]\d+)?\s*%|ranking|klasseføring|klasseforing)/.test(text)) return "Score appears to come from percentage/ranking data, not target score.";
  if (/(control|cup sammenlagt|sammenlagt premiering|multieventsummary|cupsummary|flere stevner|sesong|season)/.test(text)) return "Appears to be a ranking/control list, not a competition result.";
  if (/outside selected year|outsideyear/.test(text)) return "Outside selected year.";
  if (/parsed discipline is not selected|discipline is not selected/.test(text)) return "Discipline is not selected.";
  if (candidate.ownScore === null) return "Could not identify a valid score.";
  if (candidate.totalTargets === null) return "Missing total target count.";
  if (/parser could not|score row parsed/.test(text)) return "Parser could not read a complete result row.";
  return candidate.warnings?.[0] || "Not enough reliable competition-result data to import automatically.";
}

function ReviewAction({ candidate, update }: { candidate: EditableCandidate; update: <Key extends keyof EditableCandidate>(key: Key, value: EditableCandidate[Key]) => void }) {
  const selectable = canSelectCandidate(candidate);
  if (candidate.duplicateStatus === "exact" || candidate.alreadyImported) {
    const existingId = candidate.duplicateMatches?.[0]?.id;
    return existingId ? <Link href={`/sessions/${existingId}`} className="button secondary smallButton">View existing</Link> : <span className="badge badgeBlue">Already imported</span>;
  }
  if (candidate.category === "control" || isLowQualitySummaryCandidate(candidate)) return <span className="badge badgeBlue">Not importable</span>;
  if (candidate.duplicateStatus === "possible" && !candidate.allowDuplicateSave) {
    return <button type="button" className="secondary smallButton" onClick={() => update("allowDuplicateSave", true)}>Review duplicate</button>;
  }
  return <button type="button" className={candidate.selected ? "smallButton selectedResultButton" : "secondary smallButton"} disabled={!selectable} onClick={() => update("selected", !candidate.selected)}>{candidate.selected ? "Selected" : "Select result"}</button>;
}

function CandidateCard({ candidate, shooterName, onChange }: { candidate: EditableCandidate; shooterName: string; onChange: (candidate: EditableCandidate) => void }) {
  const percent = performance(candidate);
  const warnings = candidateWarnings(candidate);
  const original = parsedValues(candidate);
  const validation = validateLeirdueReviewedCandidate(candidate);
  const corrected = correctedFieldNames(candidate);
  const nameMatchLabel = candidate.shooterMatchStatus === "matched_to_you" ? (candidate.category === "recommended" ? "Name match" : "Strong name match") : candidate.shooterMatchStatus === "possible_match" ? "Possible match" : null;
  const visibleReason = candidate.category === "control" || isLowQualitySummaryCandidate(candidate) ? candidateReason(candidate) : null;

  function update<Key extends keyof EditableCandidate>(key: Key, value: EditableCandidate[Key], duplicateRelevant = true) {
    const updated = duplicateRelevant ? applyReviewedValue(candidate, key, value) : { ...candidate, [key]: value };
    onChange({ ...updated, ...(duplicateRelevant ? { duplicateNeedsRecheck: true } : {}), saveStatus: undefined, saveMessage: undefined });
  }
  function reviewedNumber(key: "ownScore" | "totalTargets" | "winningScore", raw: string) {
    update(key, raw === "" ? null : Number(raw));
  }
  function reset() {
    onChange({ ...candidate, ...original, seriesScores: [...original.seriesScores], reviewedSeriesScores: [...original.seriesScores], seriesMismatchAcknowledged: false, duplicateStatus: "new", duplicateMatches: [], duplicateNeedsRecheck: true, allowDuplicateSave: false, saveStatus: undefined, saveMessage: undefined });
  }
  function skipAsNotMe() {
    onChange({ ...candidate, selected: false, shooterMatchStatus: "unmatched", warnings: Array.from(new Set([...(candidate.warnings || []), "Marked as not me."])) });
  }
  const errorFor = (key: keyof typeof validation.errors) => validation.errors[key];
  const changedBadge = (key: string) => corrected.includes(key) ? <span className="badge badgeGold">User corrected</span> : null;

  return (
    <article className={`candidateCard compactCandidateCard selectableResultCard ${candidate.selected ? "selectedResultCard" : ""} ${candidate.category === "control" ? "secondaryCandidateCard" : ""}`}>
      <div className="compactCandidateRow">
        <div className="compactCandidateMain">
          {nameMatchLabel ? <div className="compactCandidateLine"><span className={`badge ${candidate.shooterMatchStatus === "matched_to_you" ? "badgeGreen" : "badgeGold"}`}>{nameMatchLabel}</span></div> : null}
          <div className="compactCandidateLine resultShooterLine"><strong>{candidate.shooterName || shooterName || "Unknown shooter"}</strong></div>
          <div className="compactCandidateLine scoreLine"><strong>{candidate.ownScore ?? "?"}/{candidate.totalTargets ?? "?"}</strong><span>·</span><span>Winning score: {candidate.winningScore ?? "unknown"}</span></div>
          <div className="compactCandidateLine"><span>{candidate.placement ? `Place ${candidate.placement}` : "Placement unknown"}</span><span>·</span><span>{candidate.listType || "Unknown list"}</span></div>
          <div className="compactCandidateLine"><span>{candidate.shootingGround || "Club unknown"}</span><span>·</span><span>{candidate.discipline || "Unknown discipline"}</span><span>·</span><span>{formatDate(candidate.date)}</span></div>
        </div>
        <div className="compactCandidateBadges">
          <span className={`badge ${statusBadgeClass(candidate)}`}>{reviewStatusLabel(candidate)}</span>
          {candidate.duplicateNeedsRecheck ? <span className="badge badgeGold">Duplicate recheck needed</span> : candidate.duplicateStatus ? <span className={`badge ${candidate.duplicateStatus === "new" ? "badgeGreen" : candidate.duplicateStatus === "possible" ? "badgeGold" : "badgeBlue"}`}>{duplicateLabel(candidate)}</span> : null}
        </div>
        <div className="compactCandidateAction">
          {candidate.sourceRefreshRequired ? <a className="secondary smallButton" href={`/import/leirdue?url=${encodeURIComponent(candidate.leirdueUrl)}`}>Refresh original result</a> : null}
          <ReviewAction candidate={candidate} update={(key, value) => update(key, value, false)} />
          {candidate.category !== "control" && !isLowQualitySummaryCandidate(candidate) ? <button type="button" className="secondary smallButton" aria-expanded={Boolean(candidate.editorOpen)} onClick={() => update("editorOpen", !candidate.editorOpen, false)}>Review / edit result</button> : null}
        </div>
      </div>
      {visibleReason ? <p className="small muted compactCandidateReason"><strong>Reason:</strong> {visibleReason}</p> : null}

      {candidate.editorOpen ? <section className="leirdueResultEditor" aria-label="Review result values">
        <div className="reviewEditorHeading"><div><strong>Review result</strong><p className="small muted">Parsed: {original.ownScore ?? "?"}/{original.totalTargets ?? "?"} · Reviewed: {candidate.ownScore ?? "?"}/{candidate.totalTargets ?? "?"}</p></div><button type="button" className="secondary smallButton" onClick={reset}>Reset to parsed values</button></div>
        <div className="leirdueScoreGrid">
          {([ ["ownScore", "Own score"], ["totalTargets", "Total / max targets"], ["winningScore", "Winning score"] ] as const).map(([key, label]) => <div key={key}>
            <label htmlFor={`${candidate.localId}-${key}`}>{label} {changedBadge(key)}</label>
            <input id={`${candidate.localId}-${key}`} type="number" step="1" min={key === "totalTargets" ? 1 : 0} inputMode="numeric" value={candidate[key] ?? ""} aria-invalid={Boolean(errorFor(key))} aria-describedby={errorFor(key) ? `${candidate.localId}-${key}-error` : undefined} onChange={(event) => reviewedNumber(key, event.target.value)} />
            <span className="small muted">Parsed: {original[key] ?? "unknown"}</span>{errorFor(key) ? <span id={`${candidate.localId}-${key}-error`} className="fieldError">{errorFor(key)}</span> : null}
          </div>)}
        </div>
        {(candidate.reviewedSeriesScores?.length || 0) > 0 ? <div className="seriesReview" role="group" aria-labelledby={`${candidate.localId}-series-label`} aria-describedby={errorFor("seriesScores") ? `${candidate.localId}-series-error` : undefined}><strong id={`${candidate.localId}-series-label`}>Series / course scores</strong><div className="leirdueSeriesGrid">{candidate.reviewedSeriesScores?.map((score, index) => <div key={index}><label htmlFor={`${candidate.localId}-series-${index}`}>Series {index + 1}</label><input id={`${candidate.localId}-series-${index}`} type="number" step="1" min="0" inputMode="numeric" value={score ?? ""} aria-invalid={Boolean(errorFor("seriesScores"))} aria-describedby={errorFor("seriesScores") ? `${candidate.localId}-series-error` : undefined} onChange={(event) => { const slots = [...(candidate.reviewedSeriesScores || [])]; slots[index] = event.target.value === "" ? null : Number(event.target.value); update("reviewedSeriesScores", slots); }} /><span className="small muted">Parsed: {original.seriesScores[index] ?? "unknown"}</span></div>)}</div>
          <p className="small">{validation.series.partial ? `Known series subtotal: ${validation.series.knownSubtotal}` : `Series total: ${validation.series.knownSubtotal}`}</p>
          {errorFor("seriesScores") ? <p id={`${candidate.localId}-series-error`} className="fieldError">{errorFor("seriesScores")}</p> : null}
          {validation.completeMismatch && !candidate.seriesMismatchAcknowledged ? <div className="notice"><strong>Complete series total differs from own score.</strong><div className="btns"><button type="button" className="secondary smallButton" onClick={() => onChange({ ...useReviewedSeriesTotal(candidate), duplicateNeedsRecheck: true, saveStatus: undefined, saveMessage: undefined })}>Use series total</button><button type="button" className="secondary smallButton" onClick={() => update("seriesMismatchAcknowledged", true)}>Keep own score</button></div></div> : null}
          {validation.completeMismatch && candidate.seriesMismatchAcknowledged ? <p className="success small"><strong>Reviewed:</strong> own score intentionally kept as authoritative.</p> : null}
        </div> : null}
        <div className="row"><div><label htmlFor={`${candidate.localId}-date`}>Date {changedBadge("date")}</label><input id={`${candidate.localId}-date`} type="date" value={candidate.date || ""} aria-invalid={Boolean(errorFor("date"))} aria-describedby={errorFor("date") ? `${candidate.localId}-date-error` : undefined} onChange={(event) => update("date", event.target.value)} />{errorFor("date") ? <span id={`${candidate.localId}-date-error`} className="fieldError">{errorFor("date")}</span> : null}</div><div><label htmlFor={`${candidate.localId}-discipline`}>Discipline {changedBadge("discipline")}</label><select id={`${candidate.localId}-discipline`} value={candidate.discipline} aria-invalid={Boolean(errorFor("discipline"))} aria-describedby={errorFor("discipline") ? `${candidate.localId}-discipline-error` : undefined} onChange={(event) => update("discipline", event.target.value)}>{DISCIPLINE_OPTIONS.map((option) => <option key={option}>{option}</option>)}</select>{errorFor("discipline") ? <span id={`${candidate.localId}-discipline-error`} className="fieldError">{errorFor("discipline")}</span> : null}</div></div>
        <label htmlFor={`${candidate.localId}-name`}>Competition name {changedBadge("name")}</label><input id={`${candidate.localId}-name`} value={candidate.name} aria-invalid={Boolean(errorFor("name"))} aria-describedby={errorFor("name") ? `${candidate.localId}-name-error` : undefined} onChange={(event) => update("name", event.target.value)} />{errorFor("name") ? <span id={`${candidate.localId}-name-error`} className="fieldError">{errorFor("name")}</span> : null}
        <label htmlFor={`${candidate.localId}-ground`}>Shooting ground / organizer {changedBadge("shootingGround")}</label><input id={`${candidate.localId}-ground`} value={candidate.shootingGround || ""} onChange={(event) => update("shootingGround", event.target.value)} />
        {candidate.duplicateStatus === "possible" ? <label className="checkboxLabel"><input type="checkbox" checked={Boolean(candidate.allowDuplicateSave)} onChange={(event) => update("allowDuplicateSave", event.target.checked, false)} /><span>Save anyway after reviewing this possible duplicate</span></label> : null}
      </section> : null}
      {!validation.valid && !candidate.editorOpen ? <p className="error small"><strong>Cannot import:</strong> {candidate.sourceRefreshRequired ? "Use Refresh original result to read the current source before importing." : "Open Review / edit result to fix the highlighted fields."}</p> : null}

      <details className="candidateDetails"><summary>Result details</summary>
        <p className="small muted"><strong>Review reason:</strong> {candidateReason(candidate)}</p>
        <div className="metricsRow"><span className="metricChip"><strong>{candidate.shooterClass || "?"}</strong> class</span><span className="metricChip"><strong>{candidate.placement ?? "?"}</strong> placement</span>{percent !== null ? <span className="metricChip highlightMetric"><strong>{percent.toFixed(1)}%</strong> performance</span> : null}</div>
        {warnings.length ? <div className={candidate.duplicateStatus === "exact" ? "error" : "notice"}><strong>Import warnings</strong><ul>{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></div> : null}
        <p className="small muted">Source: <a href={candidate.leirdueUrl} target="_blank" rel="noreferrer">Open Leirdue link</a></p>
        {candidate.category !== "control" && canSelectCandidate(candidate) ? <button type="button" className="secondary smallButton" onClick={skipAsNotMe}>Mark as not me</button> : null}
      </details>
      {candidate.saveMessage ? <div className={candidate.saveStatus === "error" ? "error" : "notice"}>{candidate.saveMessage}</div> : null}
    </article>
  );
}

function ManualImportSummaryCard({ candidates, year }: { candidates: EditableCandidate[]; year: string }) {
  const visible = candidates.filter(visibleImportCandidate);
  if (visible.length === 0) return null;
  const first = visible[0];
  const likely = visible.find((candidate) => candidate.shooterMatchStatus === "matched_to_you") || visible.find((candidate) => candidate.shooterMatchStatus === "possible_match");
  return (
    <section className="card manualFoundSummary">
      <p className="eyebrow">Review step</p>
      <h2>We found this event</h2>
      <div className="manualFoundGrid">
        <span><strong>Event</strong>{first.name || "Unknown event"}</span>
        <span><strong>Date</strong>{formatDate(first.date)}</span>
        <span><strong>Discipline / list</strong>{first.discipline || first.listType || "Unknown list"}</span>
        <span><strong>Source</strong>Leirdue.net</span>
        <span><strong>Results found</strong>{visible.length}</span>
        <span><strong>Year</strong>{year}</span>
      </div>
      {likely ? (
        <div className={likely.shooterMatchStatus === "matched_to_you" ? "success likelyMatchCallout" : "notice likelyMatchCallout"}>
          <strong>{likely.shooterMatchStatus === "matched_to_you" ? "Likely match" : "Possible match"}:</strong>{" "}
          {likely.shooterName || "Unknown shooter"} — {likely.ownScore ?? "?"}/{likely.totalTargets ?? likely.maxScore ?? "?"}
        </div>
      ) : (
        <div className="notice likelyMatchCallout">
          <strong>Select your result below.</strong> We could not confidently pick one row, so choose the shooter row that belongs to you before importing.
        </div>
      )}
      <details className="candidateDetails">
        <summary>Source details</summary>
        <p className="small muted">Source URL: <a href={first.leirdueUrl} target="_blank" rel="noreferrer">{first.leirdueUrl}</a></p>
      </details>
    </section>
  );
}


export default function LeirdueImportPage() {
  const [shooterName, setShooterName] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [checkingDuplicates, setCheckingDuplicates] = useState(false);
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [disciplines, setDisciplines] = useState<string[]>(DEFAULT_DISCIPLINES);
  const [profileDisciplines, setProfileDisciplines] = useState<string[]>([]);
  const [shooterCountry, setShooterCountry] = useState("");
  const disciplineChoices = useMemo(() => prioritizedDisciplineOptions(DISCIPLINE_OPTIONS, profileDisciplines, shooterCountry), [profileDisciplines, shooterCountry]);
  const [candidates, setCandidates] = useState<EditableCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [linkError, setLinkError] = useState("");
  const [success, setSuccess] = useState("");
  const [debug, setDebug] = useState<LeirdueSearchDebug | null>(null);
  const [manualListChoices, setManualListChoices] = useState<ManualListChoice[]>([]);
  const [continuationToken, setContinuationToken] = useState<string | null>(null);
  const [searchProgress, setSearchProgress] = useState(0);
  const [searchStatus, setSearchStatus] = useState("");
  const [searchCounterText, setSearchCounterText] = useState("");
  const [leirdueBatchNumber, setLeirdueBatchNumber] = useState(0);
  const [leirdueVisibleCandidatesCount, setLeirdueVisibleCandidatesCount] = useState(0);
  const [leirdueTotalListeIdScanned, setLeirdueTotalListeIdScanned] = useState(0);
  const [savedImport, setSavedImport] = useState<SavedImportSummary | null>(null);
  const [manualReviewActive, setManualReviewActive] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const forwardedUrlRef = useRef<string | null>(null);
  const forwardedUrlLoadedRef = useRef(false);
  const [progressScopeKey, setProgressScopeKey] = useState("");
  const continuationRequestInFlightRef = useRef(false);
  const progressHighByScopeRef = useRef(new Map<string, number>());

  useEffect(() => {
    const sharedUrl = new URLSearchParams(window.location.search).get("url");
    if (sharedUrl) { forwardedUrlRef.current = sharedUrl; setSourceUrl(sharedUrl); }
  }, []);

  useEffect(() => {
    async function loadShooterName() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) { setProfileReady(true); return; }
      const { data } = await supabase
        .from("shooter_profiles")
        .select("shooter_name,first_name,last_name,country,my_disciplines")
        .eq("user_id", userData.user.id)
        .maybeSingle<Pick<ShooterProfile, "shooter_name" | "first_name" | "last_name" | "country" | "my_disciplines">>();
      const profileName = shooterProfileDisplayName(data);
      if (profileName) setShooterName((current) => current || profileName);
      setShooterCountry(data?.country || "");
      const preferredDisciplines = normalizeDisciplines(data?.my_disciplines)
        .map(canonicalizeDiscipline)
        .filter((discipline) => DISCIPLINE_OPTIONS.some((option) => option.toLowerCase() === discipline.toLowerCase()))
        .map((discipline) => DISCIPLINE_OPTIONS.find((option) => option.toLowerCase() === discipline.toLowerCase()) || discipline);
      setProfileDisciplines(preferredDisciplines);
      if (preferredDisciplines.length > 0) setDisciplines(preferredDisciplines);
      setProfileReady(true);
    }
    void loadShooterName().catch(() => {
      setError("Profile lookup failed. Enter your shooter name to search.");
      setProfileReady(true);
    });
  }, []);

  const groupedCandidates = useMemo(() => candidateReviewCounts(candidates, disciplines), [candidates, disciplines]);
  const renderedReviewCandidates = useMemo(() => [...groupedCandidates.confirmed, ...groupedCandidates.possible], [groupedCandidates]);
  const reviewableCount = groupedCandidates.reviewableCount;
  const hiddenFromNormalListCount = groupedCandidates.ignored.length;
  const hiddenControlCount = useMemo(() => candidates.filter((candidate) => candidate.category === "control").length, [candidates]);
  const manualReviewCandidates = useMemo(() => sortCandidatesForReview(candidates.filter((candidate) => isManualLinkCandidate(candidate) && visibleImportCandidate(candidate) && candidate.duplicateStatus !== "exact" && !candidate.alreadyImported)), [candidates]);
  const manualAlreadyImportedCandidates = useMemo(() => sortCandidatesForReview(candidates.filter((candidate) => isManualLinkCandidate(candidate) && (candidate.duplicateStatus === "exact" || candidate.alreadyImported))), [candidates]);
  const manualBestCandidate = manualReviewCandidates.find((candidate) => candidate.shooterMatchStatus === "matched_to_you") || manualReviewCandidates.find((candidate) => candidate.shooterMatchStatus === "possible_match") || manualReviewCandidates[0] || null;
  const manualOtherCandidates = manualBestCandidate ? manualReviewCandidates.filter((candidate) => candidate.localId !== manualBestCandidate.localId) : manualReviewCandidates;

  const selectedCount = candidates.filter((candidate) => candidate.selected && visibleImportCandidate(candidate) && canSelectCandidate(candidate) && (candidate.duplicateStatus !== "possible" || candidate.allowDuplicateSave)).length;
  const currentSearchScopeKey = useMemo(() => leirdueUiScopeKey(shooterName, year, disciplines), [shooterName, year, disciplines]);

  // An edited search must never continue or save the previous scope. Keep
  // unsaved review edits available if the shooter switches back.
  const scopeChangedSinceSearch = Boolean(progressScopeKey && progressScopeKey !== currentSearchScopeKey);
  const busy = searching || saving || checkingDuplicates;
  function startLinkReview() {
    setProgressScopeKey("");
    setContinuationToken(null);
    setSearchStatus("");
    setSearchCounterText("");
    setDebug(null);
    if (progressScopeKey) setCandidates([]);
  }

  function toggleDiscipline(discipline: string) {
    setDisciplines((current) => (current.includes(discipline) ? current.filter((item) => item !== discipline) : [...current, discipline]));
  }

  function applyShooterMatching(candidateList: EditableCandidate[]) {
    return candidateList.map((candidate) => {
      if (!candidate.shooterName || !shooterName) return candidate;
      const manualMatch = /Manual link import parsed row/i.test(candidate.notes || "") ? manualLinkNameMatchStatus(candidate.shooterName, shooterName) : null;
      if (manualMatch) return { ...candidate, shooterMatchStatus: manualMatch.status, shooterMatchReason: manualMatch.reason };
      const matchReason = leirdueNameMatchReason(candidate.shooterName, shooterName);
      if (isStrongLeirdueIdentityMatch(matchReason)) return { ...candidate, shooterMatchStatus: "matched_to_you" as const, shooterMatchReason: matchReason };
      if (namesLikelyMatch(candidate.shooterName, shooterName)) return { ...candidate, shooterMatchStatus: "possible_match" as const, shooterMatchReason: matchReason };
      if (profileNameContainedInShooterText(candidate.shooterName, shooterName)) return { ...candidate, shooterMatchStatus: "possible_match" as const, shooterMatchReason: "partial/initial match" as const };
      const parsedParts = candidate.shooterName.split(/\s+/).filter(Boolean);
      const searchedParts = shooterName.split(/\s+/).filter(Boolean);
      const possible = parsedParts.length >= 2 && searchedParts.length >= 2 && namesLikelyMatch(parsedParts.at(-1), searchedParts.at(-1));
      return { ...candidate, shooterMatchStatus: possible || matchReason === "fuzzy/possible match" ? "possible_match" as const : "unmatched" as const, shooterMatchReason: possible ? "partial/initial match" as const : matchReason };
    });
  }

  async function checkDuplicatesFor(candidateList: EditableCandidate[]) {
    const visible = candidateList.filter(visibleImportCandidate);
    if (visible.length === 0) return { ok: true as const, candidates: candidateList };
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) return { ok: false as const, candidates: candidateList, error: "Duplicate checking could not be completed. No result was imported. Retry is safe." };

    setCheckingDuplicates(true);
    try {
      const outcome = await requestLeirdueDuplicateCheck(visible, token);
      if (!outcome.ok) return { ok: false as const, candidates: candidateList, error: outcome.error };
      const updated = candidateList.map((candidate) => {
        const result = outcome.results.find((item) => item.clientCandidateId === candidate.localId);
        if (!result) return candidate;
        const exact = result.status === "exact";
        return {
          ...candidate,
          duplicateStatus: result.status,
          duplicateMatches: result.matches,
          duplicateNeedsRecheck: false,
          alreadyImported: exact || candidate.alreadyImported,
          selected: exact ? false : candidate.selected,
          warnings: result.status === "new" ? candidate.warnings : Array.from(new Set([...(candidate.warnings || []), result.status === "exact" ? "Already imported." : "Possible duplicate."])),
        };
      });
      return { ok: true as const, candidates: updated };
    } finally {
      setCheckingDuplicates(false);
    }
  }

  async function setReviewedCandidates(candidateList: EditableCandidate[]) {
    const matched = applyShooterMatching(candidateList);
    const duplicateCheck = await checkDuplicatesFor(matched);
    if (!duplicateCheck.ok) setError(duplicateCheck.error);
    const reviewed = sortCandidatesForReview(duplicateCheck.candidates);
    setCandidates(reviewed);
    return reviewed;
  }

  async function parseDirectUrl() {
    if (busy) return;
    setError("");
    setLinkError("");
    setSuccess("");
    setManualListChoices([]);
    if (!sourceUrl.trim()) {
      setLinkError("Paste a Leirdue.net result URL first.");
      return;
    }
    if (!shooterName.trim()) {
      setLinkError("Enter the shooter name to find in the Leirdue result list.");
      return;
    }
    setSearching(true);
    try {
      const response = await fetch("/api/leirdue/debug-parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: sourceUrl.trim(), shooterName: shooterName.trim(), year: Number(year), selectedDisciplines: disciplines }),
      });
      const data = (await response.json()) as DirectParseResponse;
      if (!response.ok || !data.candidate) {
        setLinkError("Could not import this Leirdue.net result. Try pasting a direct result list URL or save the result manually.");
        setDebug(null);
        return;
      }
      const candidate = toEditable({
        ...data.candidate,
        warnings: Array.from(new Set([...(data.candidate.warnings || []), ...data.parserNotes.filter((note) => /Could not|uncertain|review|Unsupported/i.test(note))])),
      }, candidates.length);
      startLinkReview();
      await setReviewedCandidates(mergeCandidates(progressScopeKey ? [] : candidates, [candidate]));
      setSuccess("Parsed one Leirdue result. Review the fields and duplicate status before saving.");
    } catch {
      setLinkError("Could not import this Leirdue.net result. Try pasting a direct result list URL or save the result manually.");
    } finally {
      setSearching(false);
    }
  }

  async function fetchManualLink(link = sourceUrl) {
    if (busy) return;
    setError("");
    setLinkError("");
    setSuccess("");
    setSavedImport(null);
    setManualListChoices([]);
    setManualReviewActive(false);
    if (!link.trim()) {
      setLinkError("Please paste a valid Leirdue.net result or event link.");
      return;
    }
    setSearching(true);
    setSearchStatus("Looking for results on the pasted Leirdue.net link...");
    setSearchProgress(20);
    try {
      const response = await fetch("/api/leirdue/parse-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: link.trim(), year: Number(year), selectedDisciplines: disciplines }),
      });
      const data = (await response.json()) as LinkParseResponse;
      if (!response.ok || !data.ok) {
        setLinkError(data.error || "We could not find a clear result from this link. Check that the link points to a Leirdue.net result page, or try another result list from the same event.");
        return;
      }
      if (data.listChoices.length > 0 && data.candidates.length === 0) {
        setSuccess(`This event has ${data.listChoices.length} result list${data.listChoices.length === 1 ? "" : "s"}. Open one and paste that result-list URL.`);
        startLinkReview();
        setManualListChoices(data.listChoices);
        setCandidates([]);
        setDebug(null);
        return;
      }
      const parsedCandidates = data.candidates.map((candidate, index) => ({
        ...toEditable(candidate, candidates.length + index),
        selected: shooterName.trim() ? candidateSelectedByDefault(candidate) : false,
        shooterMatchStatus: shooterName.trim() ? candidate.shooterMatchStatus : null,
        warnings: Array.from(new Set([...(candidate.warnings || []), "Manual link import: select the correct shooter row before saving."])),
      }));
      startLinkReview();
      await setReviewedCandidates(mergeCandidates(progressScopeKey ? [] : candidates, parsedCandidates));
      setManualReviewActive(true);
      setSuccess(`Found ${data.candidates.length} result row${data.candidates.length === 1 ? "" : "s"}. Select your result below.`);
    } catch {
      setLinkError("We could not find a clear result from this link. Check that the link points to a Leirdue.net result page, or try another result list from the same event.");
    } finally {
      setSearching(false);
      setSearchStatus("");
      setSearchProgress(100);
    }
  }

  useEffect(() => {
    const forwardedUrl = forwardedUrlRef.current;
    if (!profileReady || !forwardedUrl || forwardedUrlLoadedRef.current) return;
    forwardedUrlLoadedRef.current = true;
    void fetchManualLink(forwardedUrl);
  // The forwarded link is intentionally opened once after profile-based matching is ready.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileReady]);

  function updateCandidate(updated: EditableCandidate) {
    setCandidates((current) => current.map((candidate) => (candidate.localId === updated.localId ? updated : candidate)));
  }

  async function fetchSearchBatch(token: string | null, mode: "initial" | "continue" | "revalidateInvalidComplete", explicitContinue: boolean) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), BATCH_TIMEOUT_MS);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error("Sign in again to search Leirdue.net.");
      const response = await fetch("/api/leirdue/search", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ shooterName, year: Number(year), disciplines, continuationToken: token, sourceUrl: null, requestMode: mode, explicitContinue, buttonAction: explicitContinue ? "continue" : "search" }),
        signal: controller.signal,
      });
      const data = (await response.json()) as SearchResponse;
      return { response, data };
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  async function runSearchBatch(startToken: string | null, reset: boolean) {
    if (!profileReady || busy || continuationRequestInFlightRef.current || (!reset && scopeChangedSinceSearch)) return;
    if (reset) void recordAnalyticsEvent(supabase, "leirdue_search_started", { route: "/import/leirdue", feature: "leirdue_import", metadata: { year: Number(year), hasSourceUrl: false, selectedCount: disciplines.length } });
    continuationRequestInFlightRef.current = true;
    const activeScopeKey = currentSearchScopeKey;
    const scopeChanged = progressScopeKey !== activeScopeKey;
    if (scopeChanged || reset) {
      progressHighByScopeRef.current.set(activeScopeKey, 0);
      setProgressScopeKey(activeScopeKey);
    }

    setError("");
    setLinkError("");
    setSuccess("");
    setSearching(true);
    setSearchProgress(reset || scopeChanged ? 0 : Math.max(progressHighByScopeRef.current.get(activeScopeKey) || 0, 15));
    setSearchStatus(reset ? "Loading shared cached results..." : "Continuing with one short batch...");
    setSearchCounterText("");
    if (reset) {
      setSavedImport(null);
      setManualListChoices([]);
      setLeirdueBatchNumber(0);
      setLeirdueVisibleCandidatesCount(0);
      setLeirdueTotalListeIdScanned(0);
      setCandidates([]);
      setDebug(null);
      setContinuationToken(null);
      setManualReviewActive(false);
    }

    let currentCandidates = reset ? [] : candidates;
    const candidatesBeforeMerge = currentCandidates;

    try {
      const mode = reset ? "initial" : "continue";
      const explicitContinue = !reset;
      const { response, data } = await fetchSearchBatch(startToken, mode, explicitContinue);
      const responseDebug = data.debug || null;
      if (responseDebug?.cacheDiagnostics) {
        responseDebug.cacheDiagnostics.frontendContinuationMode = "manual-single-batch";
        responseDebug.cacheDiagnostics.sentRequestMode = mode;
        responseDebug.cacheDiagnostics.sentExplicitContinue = explicitContinue;
        responseDebug.cacheDiagnostics.buttonAction = explicitContinue ? "continue" : "search";
        responseDebug.cacheDiagnostics.continuationRequestInFlight = continuationRequestInFlightRef.current;
        responseDebug.cacheDiagnostics.progressScopeKey = activeScopeKey;
        responseDebug.cacheDiagnostics.progressGenerationId = `${activeScopeKey}:${responseDebug.batchNumber || 0}`;
        responseDebug.cacheDiagnostics.persistedHighestProgress = progressHighByScopeRef.current.get(activeScopeKey) ?? null;
        responseDebug.cacheDiagnostics.progressResetReason = reset ? "newSearch" : scopeChanged ? "scopeChanged" : null;
        responseDebug.cacheDiagnostics.progressScopeMatch = !scopeChanged;
      }
      setDebug(responseDebug);

      if (!response.ok) {
        setSearchStatus("Search paused");
        setError(data.error || "Could not fetch Leirdue results right now.");
        setContinuationToken(response.status === 401 ? null : startToken);
        return;
      }

      const backendCandidates = data.candidates || [];
      currentCandidates = mergeCandidates(currentCandidates, backendCandidates);
      const reviewedCandidates = await setReviewedCandidates(currentCandidates);
      const reviewedCounts = candidateReviewCounts(reviewedCandidates);
      const pipelineDiagnostics = buildCandidatePipelineDiagnostics({
        loadedFromCache: candidatesBeforeMerge,
        backendCandidates,
        frontendReceived: backendCandidates,
        afterDeduplication: currentCandidates,
        reviewedCandidates,
        grouped: reviewedCounts,
      });
      if (data.debug?.cacheDiagnostics) {
        data.debug.cacheDiagnostics.frontendReviewableCount = reviewedCounts.reviewableCount;
        data.debug.cacheDiagnostics.candidatePipelineReconciled = pipelineDiagnostics.lostDuringDeduplication.length === 0 && pipelineDiagnostics.lostDuringFrontendFiltering.length === 0 && pipelineDiagnostics.lostDuringRendering.length === 0 && (data.debug.cacheDiagnostics.backendReviewableCount || pipelineDiagnostics.frontendReceivedCandidateCount) === reviewedCounts.reviewableCount;
        data.debug.cacheDiagnostics.renderedCandidateCountMatchesBackend = pipelineDiagnostics.renderedCardCount === reviewedCounts.reviewableCount && (data.debug.cacheDiagnostics.backendReviewableCount || pipelineDiagnostics.frontendReceivedCandidateCount) === reviewedCounts.reviewableCount;
        data.debug.cacheDiagnostics.uniqueCandidateKeysValid = pipelineDiagnostics.duplicateReactKeys.length === 0 && pipelineDiagnostics.renderedUniqueKeyCount === pipelineDiagnostics.renderedCardCount;
      }
      setDebug(data.debug || responseDebug);

      const nextToken = data.continuationToken || null;
      const likelyWorkRemains = hasLikelySelectedYearWork(data.debug);
      const apiAllowsContinuation = data.debug?.continuationAvailable !== false;
      const shouldContinue = Boolean(nextToken && apiAllowsContinuation && likelyWorkRemains);
      setContinuationToken(shouldContinue ? nextToken : null);
      const cacheOnlyInitialSearch = Boolean(data.debug?.cacheDiagnostics?.userSearchLiveCrawlStarted === false && data.debug.cacheDiagnostics.requestMode === "initial");
      const nextProgress = estimatedSearchProgress(data.debug);
      const completeProgress = Boolean(data.debug?.cacheDiagnostics?.completionProof?.valid && data.debug.cacheDiagnostics.cacheScopeComplete);
      const previousProgress = reset || scopeChanged ? 0 : progressHighByScopeRef.current.get(activeScopeKey) ?? 0;
      const displayedProgress = cacheOnlyInitialSearch ? (completeProgress ? 100 : 0) : nextProgress === null ? Math.max(previousProgress, 15) : completeProgress ? nextProgress : Math.min(Math.max(previousProgress, nextProgress), 99);
      progressHighByScopeRef.current.set(activeScopeKey, displayedProgress);
      if (data.debug?.cacheDiagnostics) {
        data.debug.cacheDiagnostics.highestDisplayedProgressPercent = displayedProgress;
        data.debug.cacheDiagnostics.displayedProgressPercent = displayedProgress;
        data.debug.cacheDiagnostics.currentSessionHighestProgress = displayedProgress;
        data.debug.cacheDiagnostics.progressScopeKey = activeScopeKey;
        data.debug.cacheDiagnostics.progressGenerationId = `${activeScopeKey}:${data.debug.batchNumber || 0}`;
        data.debug.cacheDiagnostics.persistedHighestProgress = previousProgress || null;
        data.debug.cacheDiagnostics.progressResetReason = reset ? "newSearch" : scopeChanged ? "scopeChanged" : null;
        data.debug.cacheDiagnostics.progressScopeMatch = !scopeChanged;
        data.debug.cacheDiagnostics.progressHeldReason = nextProgress !== null && displayedProgress > nextProgress ? "newlyDiscoveredWorkIncreasedDenominator" : null;
      }
      setSearchProgress(displayedProgress);
      setLeirdueBatchNumber(data.debug?.batchNumber || 1);
      setLeirdueVisibleCandidatesCount(reviewedCounts.reviewableCount);
      setLeirdueTotalListeIdScanned(data.debug?.scannedListeIdTotal || 0);
      setSearchCounterText(cacheOnlyInitialSearch
        ? `${reviewedCounts.reviewableCount} result${reviewedCounts.reviewableCount === 1 ? "" : "s"} ready to review.`
        : `${data.debug?.cacheDiagnostics?.completionProof?.valid && data.debug.cacheDiagnostics.cacheScopeComplete ? "Search complete." : "Checking event result lists…"} Found ${reviewedCounts.reviewableCount} reviewable result${reviewedCounts.reviewableCount === 1 ? "" : "s"}.${(data.debug?.cacheDiagnostics?.newlyDiscoveredWorkThisBatch || 0) > 0 ? ` ${data.debug?.cacheDiagnostics?.newlyDiscoveredWorkThisBatch} more result lists were discovered.` : ""}`);

      const provenComplete = Boolean(data.debug?.cacheDiagnostics?.completionProof?.valid && data.debug.cacheDiagnostics.cacheScopeComplete);
      if (cacheOnlyInitialSearch && !shouldContinue) {
        setSearchStatus("Search complete");
        setSuccess(reviewedCounts.reviewableCount === 0 && reset ? "No matching results found for this name and year. Check the name, try a direct Leirdue.net result link, or add the result manually." : `Found ${reviewedCounts.reviewableCount} result${reviewedCounts.reviewableCount === 1 ? "" : "s"} to review.`);
      } else if (shouldContinue) {
        setSearchStatus("More Leirdue.net work remains. Use Continue search to run another short batch.");
        setSuccess(`${reviewedCounts.reviewableCount} cached or found reviewable result${reviewedCounts.reviewableCount === 1 ? "" : "s"} loaded. More results may still be available.`);
      } else if (provenComplete) {
        setSearchStatus("Search complete");
        setSuccess(reviewedCounts.reviewableCount === 0 && reset ? "No candidates found. Try broader filters or add a result manually." : `Search complete. Found ${reviewedCounts.reviewableCount} reviewable result${reviewedCounts.reviewableCount === 1 ? "" : "s"}. Please review the list before saving.`);
      } else {
        setSearchStatus("Search paused");
        setSuccess(reviewedCounts.reviewableCount === 0 && reset ? "No candidates found yet. Try broader filters or add a result manually." : `Found ${reviewedCounts.reviewableCount} reviewable result${reviewedCounts.reviewableCount === 1 ? "" : "s"}. More results may still be available.`);
      }
      if (reset) void recordAnalyticsEvent(supabase, "leirdue_search_completed", { route: "/import/leirdue", feature: "leirdue_import", metadata: { candidateCount: reviewedCounts.reviewableCount, completed: !shouldContinue } });
    } catch (requestError) {
      setSearchStatus("Search paused");
      if (requestError instanceof DOMException && requestError.name === "AbortError") {
        const visibleCount = visibleCandidateCount(currentCandidates);
        if (visibleCount > 0) setSuccess(autoSearchIncompleteMessage(visibleCount, "request timeout"));
        else setError("The Leirdue search took too long before finding candidates. Try again or choose a narrower year.");
      } else if (requestError instanceof Error && requestError.message === "Sign in again to search Leirdue.net.") {
        setContinuationToken(null);
        setError(requestError.message);
      } else {
        setError("Could not fetch Leirdue results right now.");
      }
    } finally {
      continuationRequestInFlightRef.current = false;
      setSearching(false);
    }
  }

  async function continueSearch(event?: React.MouseEvent<HTMLButtonElement>) {
    event?.preventDefault();
    event?.stopPropagation();
    if (!continuationToken) return;
    await runSearchBatch(continuationToken, false);
  }

  async function search(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runSearchBatch(null, true);
  }

  async function saveSelected() {
    if (busy || scopeChangedSinceSearch) return;
    try {
      await saveReviewedBatch();
    } catch {
      setError("Import could not be confirmed. Check Results before retrying. Duplicate checks will run again.");
    } finally {
      setSaving(false);
    }
  }

  async function saveReviewedBatch() {
    setError("");
    setLinkError("");
    setSuccess("");
    setSavedImport(null);
    const chosen = candidates.filter((candidate) => candidate.selected && visibleImportCandidate(candidate));
    if (chosen.length === 0) {
      setError("Select at least one candidate to save.");
      return;
    }

    setSaving(true);
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) {
      setSaving(false);
      setError("You must be logged in to import Leirdue results.");
      return;
    }

    const duplicateCheck = await checkDuplicatesFor(candidates);
    if (!duplicateCheck.ok) {
      setSaving(false);
      setError(duplicateCheck.error);
      return;
    }
    const recheckedCandidates = duplicateCheck.candidates;
    setCandidates(recheckedCandidates);
    const selected = recheckedCandidates.filter((candidate) => candidate.selected && visibleImportCandidate(candidate) && canSelectCandidate(candidate) && (candidate.duplicateStatus !== "possible" || candidate.allowDuplicateSave));
    if (selected.length !== chosen.length) {
      setSaving(false);
      setError("Review the updated duplicate or validation status before importing.");
      return;
    }
    const response = await fetch("/api/leirdue/save", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(BATCH_TIMEOUT_MS),
      body: JSON.stringify({ candidates: selected }),
    });
    const data = (await response.json()) as SaveResponse;
    setSaving(false);

    if (!response.ok || !Array.isArray(data.results)) {
      setError(normalizeSaveError(data));
      return;
    }

    setCandidates((current) =>
      current.map((candidate) => {
        const result = data.results?.find((item) => item.clientCandidateId === candidate.localId);
        if (!result) return candidate;
        return {
          ...candidate,
          selected: result.status === "error",
          alreadyImported: result.status === "duplicate" || candidate.alreadyImported,
          saveStatus: result.status,
          duplicateStatus: result.candidate.duplicateStatus || candidate.duplicateStatus,
          duplicateMatches: result.duplicateMatches || result.candidate.duplicateMatches || candidate.duplicateMatches,
          saveMessage: result.message || (result.status === "saved" ? "Saved as a result-only session." : result.status === "duplicate" ? "Duplicate skipped" : "Could not save this candidate."),
        };
      }),
    );

    const saved = data.results.filter((result) => result.status === "saved").length;
    const duplicates = data.results.filter((result) => result.status === "duplicate").length;
    const errors = data.results.filter((result) => result.status === "error").length;
    const firstSaved = data.results.find((result) => result.status === "saved");
    if (saved === 1 && firstSaved) {
      setSavedImport({
        id: firstSaved.id,
        eventName: firstSaved.candidate.name,
        date: firstSaved.candidate.date,
        score: `${firstSaved.candidate.ownScore ?? "?"}/${firstSaved.candidate.totalTargets ?? firstSaved.candidate.maxScore ?? "?"}`,
      });
    }
    if (saved === 0 && errors > 0) {
      setError(data.results.find((result) => result.status === "error")?.message || "The results could not be saved.");
      return;
    }
    void recordAnalyticsEvent(supabase, "leirdue_import_saved", { route: "/import/leirdue", feature: "leirdue_import", metadata: { savedCount: saved, duplicateCount: duplicates, errorCount: errors } });
    setSuccess(`${saved} result${saved === 1 ? "" : "s"} imported. ${duplicates} duplicate${duplicates === 1 ? "" : "s"} skipped.${errors ? ` ${errors} could not be saved; review and retry them.` : ""}`);
  }

  return (
    <main>
      <div className="card">
        <p className="eyebrow"><Link href="/import">Import</Link> / Leirdue.net</p>
        <h2>Import from Leirdue.net</h2>
        <p>Paste an event or result-list link. We will find the available results for you to review.</p>
        <section className="manualImportMethodCard manualLinkImportPanel">
          <label htmlFor="leirdue-link">Leirdue.net link</label>
          <input disabled={busy} id="leirdue-link" type="url" inputMode="url" value={sourceUrl} onChange={(event) => { setSourceUrl(event.target.value); setLinkError(""); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void fetchManualLink(); } }} placeholder="https://www.leirdue.net/?stevne=..." />
          <div className="btns">
            <button type="button" disabled={busy || !sourceUrl.trim()} onClick={() => void fetchManualLink()}>{searching ? "Finding..." : "Find result"}</button>
          </div>
          {linkError ? <div className="error" role="alert">{linkError}</div> : null}
          {linkError && sourceUrl.trim() && shooterName.trim() ? <details><summary>Having trouble with this link?</summary><button type="button" className="secondary smallButton" disabled={busy} onClick={parseDirectUrl}>Try another result parser</button></details> : null}
        </section>
        <p className="small muted">Leirdue.net import is in beta. Review scores and shooter names before saving; some results may be missing.</p>

        <details className="manualImportMethodCard detailAccordion">
          <summary>Search older Leirdue.net results</summary>
          <form className="detailAccordionBody" onSubmit={search}>
          <h3>Search Leirdue.net</h3>
          <p className="small muted">Use this when you do not have a link or want to check your earlier competitions.</p>
          <label>Shooter name</label>
          <input disabled={busy} aria-label="Shooter name" value={shooterName} onChange={(event) => setShooterName(event.target.value)} placeholder="Enter shooter name" required />

          <label>Year</label>
          <input disabled={busy} aria-label="Year" value={year} onChange={(event) => setYear(event.target.value)} type="number" min="1990" max={new Date().getFullYear() + 1} required />

          <fieldset disabled={busy} className="checkboxGroup">
            <legend>Discipline preferences (optional)</legend>
            <p className="small muted">Preferred disciplines appear first. The search still checks all disciplines.</p>
            <div className="checkboxGrid">
              {disciplineChoices.map((discipline) => (
                <label key={discipline} className="checkboxLabel">
                  <input type="checkbox" checked={disciplines.includes(discipline)} onChange={() => toggleDiscipline(discipline)} />
                  <span>{discipline === "Other" ? "Other / unknown" : discipline}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="btns">
            <button disabled={!profileReady || busy}>{searching ? "Searching..." : "Search Leirdue.net"}</button>
            {continuationToken && !scopeChangedSinceSearch ? <button type="button" className="secondary" disabled={busy || continuationRequestInFlightRef.current} onClick={continueSearch}>{searching ? "Continuing..." : "Continue search"}</button> : null}
          </div>
          </form>
        </details>
        <ContextualHelpCard storageKey="leirdue-import">Check your shooter row and result before importing. This adds a result, not target-by-target misses or scorecard photos.</ContextualHelpCard>

        {error && !scopeChangedSinceSearch ? <div className="error" role="alert">{error}{error === "Sign in again to search Leirdue.net." ? <> <Link href="/login">Sign in</Link></> : null}</div> : null}
        {savedImport ? (
          <div className="success importSuccessCard">
            <strong>Result imported</strong>
            <p>{savedImport.eventName} · {formatDate(savedImport.date)} · {savedImport.score}</p>
            <div className="btns compactDetailActions">
              {savedImport.id ? <Link className="button smallButton" href={`/sessions/${savedImport.id}?context=1#competition-context`}>Open result</Link> : null}
              <Link className="button secondary smallButton" href="/results">Back to results</Link>
              <button type="button" className="secondary smallButton" onClick={() => { setSourceUrl(""); setCandidates([]); setSavedImport(null); setSuccess(""); }}>Import another Leirdue link</button>
            </div>
          </div>
        ) : success && !scopeChangedSinceSearch ? <div className="success">{success} {success.includes("saved") ? <Link href="/stats">Open Stats</Link> : null}</div> : null}
        {!scopeChangedSinceSearch && (searching || searchStatus) ? (
          <div className="searchProgressPanel" aria-live="polite">
            {debug?.cacheDiagnostics?.userSearchLiveCrawlStarted === false && debug.cacheDiagnostics.requestMode === "initial" ? (
              <>
                {searchStatus ? <p className="small muted">{searchStatus}</p> : null}
                {searchCounterText ? <p className="small muted">{searchCounterText}</p> : null}
              </>
            ) : (
              <>
                {searching ? <p className="small">This request runs one short batch. Cached results stay visible while it finishes.</p> : null}
                <div className="progressHeader">
                  <span>Estimated search progress</span>
                  <strong>{debug?.cacheDiagnostics?.displayedProgressPercent === null ? "Checking remaining results..." : `${Math.round(searchProgress)}%`}</strong>
                </div>
                <progress value={searchProgress} max={100} />
                {searchStatus ? <p className="small muted">{searchStatus}</p> : null}
                {searching ? <p className="small muted">{searchCounterMessage(leirdueTotalListeIdScanned || debug?.scannedListeIdTotal || 0, leirdueVisibleCandidatesCount || reviewableCount)}</p> : null}
                {searchCounterText ? <p className="small muted">{searchCounterText}</p> : null}
              </>
            )}
          </div>
        ) : null}

        {manualListChoices.length > 0 ? (
          <div className="notice small manualListChoices">
            <strong>Result lists found</strong>
            <p>Choose the list with your result.</p>
            <div className="btns compactDetailActions">
              {manualListChoices.map((choice) => (
                <button key={choice.url} type="button" className="secondary smallButton" disabled={busy} onClick={() => { setSourceUrl(choice.url); void fetchManualLink(choice.url); }}>
                  {choice.label || `Result list ${choice.listeId || ""}`}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <p className="small muted"><Link href="/results">Back to results</Link> · <Link href="/results/new">Add result manually</Link></p>
      </div>

      {scopeChangedSinceSearch ? <p className="notice" role="status">Search again for these settings or restore the previous settings to review those results.</p> : (
      <div style={{ display: "contents" }} inert={busy}>
      {manualReviewActive ? <ManualImportSummaryCard candidates={[...groupedCandidates.confirmed, ...groupedCandidates.possible]} year={year} /> : null}

      {candidates.length > 0 ? (
        <div className="card importSummaryCard">
          <div className="sectionHeader">
            <div>
              <p className="eyebrow">Leirdue.net import — {year}</p>
              <h2>Review candidates</h2>
              <p className="small muted">Season results are sorted earliest to latest. Review any uncertain values before importing.</p>
            </div>
            <span className="countPill">{checkingDuplicates ? "Checking duplicates… · " : ""}{selectedCount} selected</span>
          </div>
          <div className="compactSummaryGrid" aria-label="Import summary">
            <span><strong>{groupedCandidates.confirmedCount}</strong> Confirmed</span>
            <span><strong>{groupedCandidates.possibleCount}</strong> Possible</span>
            <span><strong>{groupedCandidates.alreadyImportedCount}</strong> Already imported</span>
            <span><strong>{groupedCandidates.ignoredFailedCount}</strong> Ignored/failed</span>
          </div>
          <div className="btns">
            <button onClick={saveSelected} disabled={busy || selectedCount === 0}>{saving ? "Importing..." : manualReviewActive && selectedCount === 1 ? "Import this result" : selectedCount === 1 ? "Import selected result" : "Import selected results"}</button>
            <Link href="/stats" className="button secondary">Stats</Link>
          </div>
        </div>
      ) : null}

      {!scopeChangedSinceSearch && reviewableCount === 0 && !manualReviewActive && !searching && (error || success) ? (
        <div className="card">
          <h3>No importable results found</h3>
          <p>We did not find confirmed or possible matches for {year}. Try a direct Leirdue result list URL, check the shooter-name spelling, broaden the discipline filters, or add the result manually.</p>
          <div className="btns">
            <Link className="button secondary" href="/results/new">Add result manually</Link>
          </div>
        </div>
      ) : null}

      {manualReviewActive && manualBestCandidate ? (
        <section className="sessionGroup">
          <div className="groupHeader">
            <div>
              <h3>{manualBestCandidate.shooterMatchStatus === "matched_to_you" ? "Likely match" : "Best result from this link"}</h3>
              <p className="small muted">Review this row, then choose Import this result when it is correct.</p>
            </div>
            <span className="countPill">1 result</span>
          </div>
          <CandidateCard candidate={manualBestCandidate} shooterName={shooterName} onChange={updateCandidate} />
        </section>
      ) : null}

      {manualReviewActive && manualOtherCandidates.length > 0 ? (
        <details className="sessionGroup ignoredCandidatesGroup">
          <summary className="groupHeader">
            <div>
              <h3>Other results from this list</h3>
              <p className="small muted">Open if the highlighted row is not your result.</p>
            </div>
            <span className="countPill">{manualOtherCandidates.length}</span>
          </summary>
          {manualOtherCandidates.map((candidate) => (
            <CandidateCard key={candidateRenderKey(candidate)} candidate={candidate} shooterName={shooterName} onChange={updateCandidate} />
          ))}
        </details>
      ) : null}

      {manualReviewActive && manualAlreadyImportedCandidates.length > 0 ? (
        <details className="sessionGroup ignoredCandidatesGroup">
          <summary className="groupHeader">
            <div>
              <h3>Already imported results from this list</h3>
              <p className="small muted">These rows appear to already exist in your results and are not included in the import action.</p>
            </div>
            <span className="countPill">{manualAlreadyImportedCandidates.length}</span>
          </summary>
          {manualAlreadyImportedCandidates.map((candidate) => (
            <CandidateCard key={candidateRenderKey(candidate)} candidate={candidate} shooterName={shooterName} onChange={updateCandidate} />
          ))}
        </details>
      ) : null}

      {!manualReviewActive && ([
        { key: "confirmed", title: "Confirmed matches", description: "High-quality matches that are safe to scan and are checked by default." },
        { key: "possible", title: "Possible matches", description: "Medium/low confidence matches for review. Import only if this is your result." },
        { key: "alreadyImported", title: "Already imported", description: "Existing or exact duplicate results remain visible but are not normal import actions." },
      ] as const).map((section) => (
        groupedCandidates[section.key].length > 0 ? (
          <section key={section.key} className="sessionGroup">
            <div className="groupHeader">
              <div>
                <h3>{section.title}</h3>
                <p className="small muted">{section.description}</p>
              </div>
              <span className="countPill">{groupedCandidates[section.key].length}</span>
            </div>
            {groupedCandidates[section.key].map((candidate) => (
              <CandidateCard key={candidateRenderKey(candidate)} candidate={candidate} shooterName={shooterName} onChange={updateCandidate} />
            ))}
          </section>
        ) : null
      ))}

      {!manualReviewActive && groupedCandidates.ignored.length > 0 ? (
        <details className="sessionGroup ignoredCandidatesGroup">
          <summary className="groupHeader">
            <div>
              <h3>Ignored / failed candidates</h3>
              <p className="small muted">Lists that were checked but not recommended. Open only when you want to inspect low-confidence or unsupported rows.</p>
            </div>
            <span className="countPill">{hiddenFromNormalListCount}</span>
          </summary>
          {groupedCandidates.ignored.map((candidate) => (
            <CandidateCard key={candidateRenderKey(candidate)} candidate={candidate} shooterName={shooterName} onChange={updateCandidate} />
          ))}
        </details>
      ) : null}
      </div>)}
    </main>
  );
}
