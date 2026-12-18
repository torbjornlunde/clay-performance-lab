"use client";

import { useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { appBuildLabel } from "@/lib/appBuildInfo";
import { COMPAK_SPORTING, DISCIPLINE_OPTIONS, LEIRDUESTI, getDisciplineDefinition, usesCompakScoreSheetEngine, type DisciplineQuickStartKey } from "@/lib/disciplines";
import { getScoreSheetQuickStart, normalizeScoreSheetQuickStartKey } from "@/lib/scoreSheets/disciplinePresets";
import {
  type CompakSchemeRow,
  getAllSchemeNumbers,
  getCompakSchemeType,
  getMachineLabelFromRow,
  getPresentationLabel,
} from "@/lib/fitasc/compakSchemes";
import { useScreenWakeLock } from "@/hooks/useScreenWakeLock";
import { supabase } from "@/lib/supabase/client";
import { recordAnalyticsEvent } from "@/lib/analytics";
import {
  clampScore,
  displayedPostScore,
  getExpectedTargetsForPost,
  getTotalExpectedTargets,
  hasTargetResults,
  makeScores,
  resizeShootersForSetup,
  scoreFromTargetResults,
  toggleTargetResult,
  postCompletionStatus,
  postScoringMode,
  canToggleTargetResult,
  setupReductionWouldTrimData,
  totalFor,
  trimTargetResults,
  type TargetResultMap,
  type TargetResultValue,
} from "@/lib/scoreSheets/core";
import {
  buildCompakRoundProgram,
  buildCompakStandSequences,
  compakStartPlateForOrderNumber,
  normalizeCompakRotationMode,
  normalizeCompakShootingMode,
  orderedShootersForPost,
  COMPAK_DEFAULT_STANDS,
  COMPAK_TARGETS_PER_STAND,
  type CompakRotationMode,
  type CompakSequence,
  type CompakSequenceTarget,
} from "@/lib/scoreSheets/compak";
import {
  getNewDraftId,
  newDraftPointer,
  draftWriteKey,
  readOwnedDraft,
  removeOwnedDraft,
  parseStoredScoreSheetDraft,
  scoreSheetKindFromDraft,
  shouldAgeOutSyncedDraft,
} from "@/lib/scoreSheets/drafts";
import ScoreSheetAccount, { OfflineSheetOwner } from "./ScoreSheetAccount";
import { deleteScoreSheetConfirmation, serverChangedSinceDraft, syncActionLabel, syncBlockedByRecovery, targetResultIdsToDelete } from "@/lib/scoreSheets/liveSafety";
import { parseScoreSheetKind, scoreSheetKindLabel, type ScoreSheetKind } from "@/lib/scoreSheets/kind";
import { canSaveTrainingScoreSheet } from "@/lib/scoreSheets/policy";
import { competitionCoverage, competitionFinalizeBlockReason, competitionIsReadOnly, parseCompetitionStatus, shouldAutosaveScoreSheet, type CompetitionStatus } from "@/lib/scoreSheets/competitionLifecycle";
import { offlineTransition, canRestoreOfflineScoreSheetDraft, scoreSheetSyncFailureIsConflict, scoreSheetSyncMessage, shouldAttemptScoreSheetReconnect, type ScoreSheetLocalSaveStatus } from "@/lib/scoreSheets/offlineSync";
import { TRAINING_SCORE_SHEET_QUICK_START_STEPS } from "@/lib/trainingScoreSheets/feedback";
import { userFacingDeleteError, userFacingLoadError, userFacingSaveError } from "@/lib/userFacingErrors";
import { normalizeDisciplines, prioritizedDisciplineOptions, type ShooterProfile } from "@/lib/profile";
import ShooterIdentityPicker from "@/app/components/scoreSheets/ShooterIdentityPicker";
import ProgrammeEditor from "@/app/components/scoreSheets/ProgrammeEditor";
import { compakProgrammeTemplate, compakSchemeNumberFromProgramme, customProgramme, programmeAsCompakRows, programmeLabel, programmeSetupMatches, reconcileProgrammeStructure, snapshotProgramme, sporttrapProgrammeTemplate, validateProgramme, type ScoreSheetProgramme } from "@/lib/scoreSheets/programmes";
import { applyShooterIdentity, normalizeLinkedUserId, ownProfileSuggestion, restoreShooterIdentityDrafts, unlinkShooterIdentity, type ShooterDirectorySuggestion } from "@/lib/scoreSheets/shooterIdentity";

type ShooterDraft = {
  localId: string;
  name: string;
  scores: number[];
  linkedUserId: string | null;
};

type InputHistoryItem = {
  shooterId: string;
  postNumber: number;
  targetNumber: number;
  previousResult: TargetResultValue | null;
};

type ScoreSheetRow = {
  id: string;
  title: string;
  session_date: string;
  location: string | null;
  discipline: string;
  session_type: ScoreSheetKind;
  number_of_posts: number;
  targets_per_post: number;
  total_targets: number;
  expected_targets_by_post: number[] | null;
  updated_at: string | null;
  compak_scheme_id: string | null;
  compak_shooting_mode: CompakShootingMode | null;
  compak_rotation_mode: CompakRotationMode | null;
  competition_status: CompetitionStatus | null;
  competition_finalized_at: string | null;
  competition_finalized_with_incomplete: boolean | null;
  competition_finalized_unscored_targets: number | null;
  competition_reopened_at: string | null;
  competition_reopen_count: number;
  programme_snapshot: ScoreSheetProgramme | null;
};

type ShooterRow = {
  id: string;
  shooter_name: string;
  display_order: number | null;
  total_score: number | null;
  linked_user_id: string | null;
};

type ScoreRow = {
  shooter_id: string;
  post_number: number;
  score: number;
};

type TargetResultRow = {
  shooter_id: string;
  post_number: number;
  target_number: number;
  result: TargetResultValue;
};

type CompakShootingMode = "Squad" | "Inline";
type QuickStartPreset = DisciplineQuickStartKey | "custom";


type SetupDraft = {
  numberOfPosts: string;
  targetsPerPost: string;
  customTargetsByPost: string[];
  customTargetsActive: boolean;
};

type PostCompleteState = {
  shooterId: string;
  postNumber: number;
  sequenceIndex: number;
};

type LocalScoreSheetDraft = {
  version: 1;
  sheetId: string;
  scoreSheetId: string | null;
  localDraftId: string;
  updatedAt: string;
  synced: boolean;
  dirty: boolean;
  ownerUserId?: string | null;
  title: string;
  titleAutoGenerated: boolean;
  sessionDate: string;
  location: string;
  discipline: string;
  sessionType: ScoreSheetKind;
  numberOfPosts: number;
  targetsPerPost: number;
  expectedTargetsByPost?: number[] | null;
  compakSchemeId: number;
  compakShootingMode: CompakShootingMode;
  compakRotationMode: CompakRotationMode;
  programmeSnapshot?: ScoreSheetProgramme | null;
  shooters: ShooterDraft[];
  targetResults: TargetResultMap;
  currentShooterId: string;
  currentPost: number;
  currentTarget: number;
  currentCompakSequenceIndex: number;
  currentCompakTargetInSequence: number;
  baseServerUpdatedAt?: string | null;
  competitionStatus?: CompetitionStatus | null;
  competitionFinalizedAt?: string | null;
  competitionFinalizedWithIncomplete?: boolean;
  competitionFinalizedUnscoredTargets?: number;
  competitionReopenedAt?: string | null;
  competitionReopenCount?: number;
};

type RecoveryPromptState = {
  draft: LocalScoreSheetDraft;
  serverUpdatedAt: string | null;
  serverIsNewer: boolean;
};



const COMPAK_TOTAL_TARGETS = COMPAK_DEFAULT_STANDS * COMPAK_TARGETS_PER_STAND;
const DEFAULT_COMPAK_SCHEME = 1;
const QUICK_START_PRESET_LABELS = Object.fromEntries(
  DISCIPLINE_OPTIONS.map((discipline) => getScoreSheetQuickStart(getDisciplineDefinition(discipline).quickStartKey))
    .filter((preset) => preset !== null)
    .map((preset) => [preset.key, preset.label]),
) as Record<DisciplineQuickStartKey, string>;

function normalizeQuickStartPreset(value: string | null): QuickStartPreset {
  return normalizeScoreSheetQuickStartKey(value) ?? "custom";
}



function normalizeCompakSchemeId(value: string | number | null | undefined) {
  const parsed = Number(value);
  return getAllSchemeNumbers().includes(parsed) ? parsed : DEFAULT_COMPAK_SCHEME;
}

function compakTargetLabel(target: CompakSequenceTarget | null | undefined) {
  if (!target) return "—";
  return target.machine || `Target ${target.targetNumber}`;
}

function compakSequenceTargetLabels(sequence: CompakSequence | null | undefined) {
  if (!sequence) return "—";
  return sequence.targets.map(compakTargetLabel).join(" + ");
}

function compakSequenceKind(sequence: CompakSequence | null | undefined) {
  if (!sequence) return "Unknown";
  return sequence.targets.length > 1 ? "Pair" : "Single";
}

function compakScoringStepLabel(sequence: CompakSequence | null | undefined, targetInSequence: number) {
  if (!sequence) return "—";
  if (sequence.targets.length <= 1) return "target 1 / 1";
  return `target ${Math.min(Math.max(targetInSequence, 1), sequence.targets.length)} / ${sequence.targets.length}`;
}

function compakMissDetailsForStand(
  standSequences: CompakSequence[],
  results: Record<number, TargetResultValue> | undefined,
) {
  return standSequences.flatMap((sequence) =>
    sequence.targets
      .filter((target) => results?.[target.targetNumber] === "miss")
      .map(
        (target) =>
          `Seq ${sequence.eventNumber} ${compakTargetLabel(target)} (${getPresentationLabel(sequence.presentation)})`,
      ),
  );
}

function compakStartPlateForOrder(
  orderNumber: number,
  rotationMode: CompakRotationMode = "waiting_shooter",
) {
  const plate = compakStartPlateForOrderNumber(orderNumber, rotationMode);
  if (orderNumber >= 1 && orderNumber <= COMPAK_DEFAULT_STANDS) return `Plate ${plate}`;
  return rotationMode === "continuous_rotation"
    ? `Plate ${plate} (continuous rotation)`
    : `Plate ${plate} (waiting shooter)`;
}


const SYNCED_DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function parseLocalDraft(rawDraft: string | null) {
  if (!rawDraft) return null;
  try {
    const draft = JSON.parse(rawDraft) as Partial<LocalScoreSheetDraft>;
    if (draft.version !== 1 || !draft.sheetId || !draft.updatedAt) return null;
    const sessionType = scoreSheetKindFromDraft(draft.sessionType);
    if (!sessionType) return null;
    const shooters = Array.isArray(draft.shooters) ? restoreShooterIdentityDrafts(draft.shooters) : [];
    return {
      ...draft,
      shooters,
      sessionType,
      scoreSheetId: draft.scoreSheetId || (draft.sheetId?.startsWith("new:") ? null : draft.sheetId || null),
      localDraftId: draft.localDraftId || draft.sheetId,
      synced: Boolean(draft.synced),
      dirty: draft.dirty ?? !draft.synced,
    } as LocalScoreSheetDraft;
  } catch {
    return null;
  }
}

function cleanupOldSyncedDrafts(owner: string) {
  if (typeof window === "undefined") return;
  const now = Date.now();
  Object.keys(window.localStorage).forEach((key) => {
    if (shouldAgeOutSyncedDraft(key, window.localStorage.getItem(key), now, SYNCED_DRAFT_MAX_AGE_MS) &&
        parseStoredScoreSheetDraft(window.localStorage.getItem(key))?.ownerUserId === owner) {
      window.localStorage.removeItem(key);
    }
  });
}

function setupTrimWarning(details: string[]) {
  const suffix = details.length > 0 ? `\n\nThis will remove or change:\n- ${details.join("\n- ")}` : "";
  return `Reducing this setup may remove existing score data outside the new post/target range.${suffix}\n\nContinue and apply setup changes?`;
}

function todayValue() {
  return new Date().toISOString().slice(0, 10);
}

function formatTitleDate(value: string) {
  const [year, month, day] = value.split("-");
  if (!year || !month || !day) return value;
  return `${day}.${month}.${year}`;
}

function generateTrainingScoreSheetTitle(
  discipline: string,
  location: string,
  sessionDate: string,
) {
  const titleParts = [`${discipline || "Training"} training`];
  const cleanLocation = location.trim();
  if (cleanLocation) titleParts.push(cleanLocation);
  if (sessionDate) titleParts.push(formatTitleDate(sessionDate));
  return titleParts.join(" – ");
}

function nextRoundTitle(currentTitle: string, fallbackTitle: string) {
  const match = currentTitle.match(/^(.*) – Round (\d+)$/);
  if (match) return `${match[1]} – Round ${Number(match[2]) + 1}`;
  return `${currentTitle || fallbackTitle} – Round 2`;
}


function capitalizeNamePart(part: string) {
  if (!part) return part;
  const [firstCharacter, ...rest] = Array.from(part);
  return `${firstCharacter.toLocaleUpperCase()}${rest.join("").toLocaleLowerCase()}`;
}

function formatShooterName(name: string) {
  return name
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((word) => word.split("-").map(capitalizeNamePart).join("-"))
    .join(" ");
}

function sessionTypeLabel(value: ScoreSheetKind) {
  return scoreSheetKindLabel(value);
}

function countAllTargetResults(targetResults: TargetResultMap) {
  return Object.values(targetResults || {}).reduce(
    (total, posts) =>
      total +
      Object.values(posts || {}).reduce(
        (postTotal, targets) => postTotal + Object.keys(targets || {}).length,
        0,
      ),
    0,
  );
}

function localDraftHasMeaningfulSetup(draft: LocalScoreSheetDraft) {
  const hasNamedShooters = (draft.shooters || []).some((shooter) => shooter.name.trim());
  return (
    hasNamedShooters ||
    countAllTargetResults(draft.targetResults || {}) > 0 ||
    Boolean(draft.location?.trim()) ||
    draft.titleAutoGenerated === false
  );
}

function targetStatsForShooter(
  targetResults: TargetResultMap,
  shooterId: string,
) {
  const results = Object.values(targetResults[shooterId] || {}).flatMap((post) =>
    Object.values(post),
  );
  const hits = results.filter((result) => result === "hit").length;
  const misses = results.filter((result) => result === "miss").length;
  return { scored: results.length, hits, misses };
}

function shooterHasRecordedData(
  shooter: ShooterDraft,
  targetResults: TargetResultMap,
) {
  const hasManualScore = shooter.scores.some((score) => score > 0);
  const hasTargetResult = Object.values(targetResults[shooter.localId] || {}).some(
    (post) => Object.keys(post || {}).length > 0,
  );
  return hasManualScore || hasTargetResult;
}

function setupTrimDetails(options: {
  shooters: ShooterDraft[];
  targetResults: TargetResultMap;
  nextPostCount: number;
  nextTargetsPerPost: number | number[];
  postLabel: string;
}) {
  const details: string[] = [];
  const removedManualPosts = options.shooters
    .flatMap((shooter) =>
      shooter.scores
        .map((score, index) => ({ shooter, score, postNumber: index + 1 }))
        .filter((item) => item.postNumber > options.nextPostCount && item.score > 0),
    );
  if (removedManualPosts.length > 0) {
    details.push(
      `${removedManualPosts.length} manual ${options.postLabel} total${removedManualPosts.length === 1 ? "" : "s"} after ${options.postLabel} ${options.nextPostCount}`,
    );
  }

  const clampedManualScores = options.shooters.flatMap((shooter) =>
    shooter.scores
      .map((score, index) => ({ shooter, score, postNumber: index + 1 }))
      .filter(
        (item) =>
          item.postNumber <= options.nextPostCount &&
          item.score > expectedTargetMaxFor(options.nextTargetsPerPost, item.postNumber) &&
          !hasTargetResults(options.targetResults, item.shooter.localId, item.postNumber),
      ),
  );
  if (clampedManualScores.length > 0) {
    details.push(
      `${clampedManualScores.length} manual total${clampedManualScores.length === 1 ? "" : "s"} above the new per-post target count will be clamped`,
    );
  }

  const removedTargetResults = Object.values(options.targetResults).reduce(
    (count, posts) =>
      count +
      Object.entries(posts).reduce((postCount, [postKey, targets]) => {
        const postNumber = Number(postKey);
        return (
          postCount +
          Object.keys(targets).filter((targetKey) => {
            const targetNumber = Number(targetKey);
            return (
              postNumber > options.nextPostCount ||
              targetNumber > expectedTargetMaxFor(options.nextTargetsPerPost, postNumber)
            );
          }).length
        );
      }, 0),
    0,
  );
  if (removedTargetResults > 0) {
    details.push(
      `${removedTargetResults} target-by-target result${removedTargetResults === 1 ? "" : "s"} outside the new setup`,
    );
  }

  return details;
}

function expectedTargetMaxFor(maxTargets: number | number[], postNumber: number) {
  return Array.isArray(maxTargets) ? maxTargets[postNumber - 1] || 1 : maxTargets;
}

function sameExpectedTargetsByPost(a?: number[] | null, b?: number[] | null) {
  const aa = Array.isArray(a) ? a : null;
  const bb = Array.isArray(b) ? b : null;
  if (!aa && !bb) return true;
  if (!aa || !bb || aa.length !== bb.length) return false;
  return aa.every((value, index) => value === bb[index]);
}

function customTargetDraftValues(postCount: number, targetsPerPost: number, custom?: number[] | null) {
  return Array.from({ length: postCount }, (_, index) => String(custom?.[index] || targetsPerPost));
}

function normalizeSetupCustomTargets(values: string[], postCount: number, targetsPerPost: number, customTargetsActive: boolean) {
  if (!customTargetsActive) return { ok: true as const, counts: null, active: false };
  if (values.length !== postCount) return { ok: false as const, counts: null, active: true };
  const counts = values.map((value) => parsePositiveIntegerDraft(value, 1, 100));
  if (counts.some((value) => !value)) return { ok: false as const, counts: null, active: true };
  const normalized = counts as number[];
  const hasOverride = normalized.some((value) => value !== targetsPerPost);
  return { ok: true as const, counts: hasOverride ? normalized : null, active: hasOverride };
}

function parsePositiveIntegerDraft(value: string, min: number, max: number) {
  if (!/^\d+$/.test(value.trim())) return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}

function scoreThroughPost(
  shooter: ShooterDraft,
  targetResults: TargetResultMap,
  postNumber: number,
) {
  return shooter.scores.slice(0, postNumber).reduce(
    (sum, _score, index) => sum + displayedPostScore(shooter, index, targetResults),
    0,
  );
}

export default function ScoreSheetEditor({ kind }: { kind: "training" | "competition" }) {
  const { id } = useParams<{ id: string }>();
  return <ScoreSheetAccount>{owner => <AccountEditor key={`${owner}:${kind}:${id}`} owner={owner} kind={kind} />}</ScoreSheetAccount>;
}

function AccountEditor({ owner, kind }: { owner: string; kind: "training" | "competition" }) {
  const localOnly = useContext(OfflineSheetOwner) !== null;
  const wasLocalOnly = useRef(localOnly);
  const isCompetition = kind === "competition";
  const areaLabel = isCompetition ? "Competition" : "Training";
  const areaLabelLower = isCompetition ? "competition" : "training";
  const routeBase = isCompetition ? "/competition-score-sheets" : "/training-score-sheets";
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const sheetId = params.id;
  const isNew = sheetId === "new";
  const quickStartPreset = normalizeQuickStartPreset(searchParams.get("preset"));
  const isQuickStartPreset = isNew && quickStartPreset !== "custom";

  const [title, setTitle] = useState(() =>
    isCompetition ? "Competition Score Sheet" : generateTrainingScoreSheetTitle(LEIRDUESTI, "", todayValue()),
  );
  const [titleAutoGenerated, setTitleAutoGenerated] = useState(isNew);
  const [sessionDate, setSessionDate] = useState(todayValue());
  const [location, setLocation] = useState("");
  const [discipline, setDiscipline] = useState(LEIRDUESTI);
  const [myDisciplines, setMyDisciplines] = useState<string[]>([]);
  const [shooterCountry, setShooterCountry] = useState("");
  const [ownShooterSuggestion, setOwnShooterSuggestion] = useState<ShooterDirectorySuggestion | null>(null);
  const [sessionType, setSessionType] = useState<ScoreSheetKind>(kind);
  const [numberOfPosts, setNumberOfPosts] = useState(5);
  const [targetsPerPost, setTargetsPerPost] = useState(10);
  const [expectedTargetsByPost, setExpectedTargetsByPost] = useState<number[] | null>(null);
  const [setupDraft, setSetupDraft] = useState<SetupDraft>({
    numberOfPosts: "5",
    targetsPerPost: "10",
    customTargetsByPost: Array.from({ length: 5 }, () => "10"),
    customTargetsActive: false,
  });
  const [setupApplyMessage, setSetupApplyMessage] = useState("");
  const [compakSchemeId, setCompakSchemeId] = useState(DEFAULT_COMPAK_SCHEME);
  const [compakShootingMode, setCompakShootingMode] = useState<CompakShootingMode>("Squad");
  const [compakRotationMode, setCompakRotationMode] = useState<CompakRotationMode>("waiting_shooter");
  const [compakSchemeRows, setCompakSchemeRows] = useState<CompakSchemeRow[]>([]);
  const [programmeSnapshot, setProgrammeSnapshot] = useState<ScoreSheetProgramme | null>(null);
  const [shooters, setShooters] = useState<ShooterDraft[]>([]);
  const [targetResults, setTargetResults] = useState<TargetResultMap>({});
  const [inputHistory, setInputHistory] = useState<InputHistoryItem[]>([]);
  const [liveMode, setLiveMode] = useState(false);
  const [showSetupDuringLive, setShowSetupDuringLive] = useState(false);
  const [showShootersDuringLive, setShowShootersDuringLive] = useState(false);
  const [showCompakSettingsDuringLive, setShowCompakSettingsDuringLive] = useState(false);
  const [showFullScoreTableDuringLive, setShowFullScoreTableDuringLive] = useState(false);
  const [showResultsSummaryDuringLive, setShowResultsSummaryDuringLive] = useState(false);
  const [postComplete, setPostComplete] = useState<PostCompleteState | null>(null);
  const {
    isSupported: wakeLockSupported,
    isEnabled: wakeLockEnabled,
    isActive: wakeLockActive,
    setEnabled: setWakeLockEnabled,
  } = useScreenWakeLock(false);
  const [currentShooterId, setCurrentShooterId] = useState("");
  const [currentPost, setCurrentPost] = useState(1);
  const [currentTarget, setCurrentTarget] = useState(1);
  const [currentCompakSequenceIndex, setCurrentCompakSequenceIndex] = useState(0);
  const [currentCompakTargetInSequence, setCurrentCompakTargetInSequence] = useState(1);
  const [newShooterName, setNewShooterName] = useState("");
  const [loading, setLoading] = useState(!isNew);
  const [loadFailure, setLoadFailure] = useState("");
  const readInFlight = useRef(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [savedMessage, setSavedMessage] = useState("");
  const [localSaveStatus, setLocalSaveStatus] = useState<ScoreSheetLocalSaveStatus>("idle");
  const [localDraftLoaded, setLocalDraftLoaded] = useState(false);
  const [hasUnsyncedLocalDraft, setHasUnsyncedLocalDraft] = useState(false);
  const [usingOfflineSnapshot, setUsingOfflineSnapshot] = useState(false);
  const [serverSnapshotPending, setServerSnapshotPending] = useState(false);
  const [copyMessage, setCopyMessage] = useState("");
  const [competitionStatus, setCompetitionStatus] = useState<CompetitionStatus | null>(isCompetition ? "live" : null);
  const [competitionFinalizedAt, setCompetitionFinalizedAt] = useState<string | null>(null);
  const [competitionFinalizedWithIncomplete, setCompetitionFinalizedWithIncomplete] = useState(false);
  const [competitionFinalizedUnscoredTargets, setCompetitionFinalizedUnscoredTargets] = useState(0);
  const [competitionReopenedAt, setCompetitionReopenedAt] = useState<string | null>(null);
  const [competitionReopenCount, setCompetitionReopenCount] = useState(0);
  const [showFinalizationReview, setShowFinalizationReview] = useState(false);
  const [hasUserEditedSinceHydration, setHasUserEditedSinceHydration] = useState(isNew);
  const finalizationDialogRef = useRef<HTMLElement | null>(null);
  const [allowIncompleteFinalization, setAllowIncompleteFinalization] = useState(false);
  const lifecycleReadOnly = competitionIsReadOnly(sessionType, competitionStatus);
  const disciplineOptions = useMemo(() => {
    const options = prioritizedDisciplineOptions(DISCIPLINE_OPTIONS, !isNew && myDisciplines.length === 0 ? [discipline] : myDisciplines, shooterCountry);
    const storedDiscipline = discipline.trim();
    return storedDiscipline && !DISCIPLINE_OPTIONS.includes(storedDiscipline) ? [storedDiscipline, ...options] : options;
  }, [discipline, isNew, myDisciplines, shooterCountry]);

  useEffect(() => {
    let active = true;
    async function loadProfileDisciplines() {
      const { data: userData } = await supabase.auth.getUser();
      if (!active || !userData.user) return;
      const { data } = await supabase.from("shooter_profiles").select("user_id,shooter_name,first_name,last_name,country,my_disciplines,shooter_directory_visible").eq("user_id", userData.user.id).maybeSingle<ShooterProfile>();
      if (active) {
        setMyDisciplines(normalizeDisciplines(data?.my_disciplines));
        setShooterCountry(data?.country || "");
        setOwnShooterSuggestion(ownProfileSuggestion(data));
      }
    }
    // Optional suggestions must not prevent scoring during a network interruption.
    void loadProfileDisciplines().catch(() => {});
    return () => { active = false; };
  }, []);

  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [recoveryPrompt, setRecoveryPrompt] = useState<RecoveryPromptState | null>(null);
  const [recoveryAutosavePaused, setRecoveryAutosavePaused] = useState(false);
  const [reviewingConflictDraft, setReviewingConflictDraft] = useState(false);
  const [lastKnownServerUpdatedAt, setLastKnownServerUpdatedAt] = useState<string | null>(null);
  const [persistedSheetId, setPersistedSheetId] = useState(() =>
    isNew ? "" : sheetId,
  );
  const newLocalDraftIdRef = useRef<string | null>(null);
  const syncStatusMessage = scoreSheetSyncMessage({
    online: isOnline,
    status: localSaveStatus,
    hasPendingLocalWork: hasUnsyncedLocalDraft,
  });
  const syncStatusTone = !isOnline && localSaveStatus !== "local_save_failed" ? "offline" : localSaveStatus;
  const recoveryBlocksSync = syncBlockedByRecovery(Boolean(recoveryPrompt), recoveryAutosavePaused);
  const canRetryConnection = !saving && !recoveryBlocksSync && localSaveStatus !== "conflict" && (
    localSaveStatus === "local_save_failed" ||
    (isOnline && (hasUnsyncedLocalDraft || usingOfflineSnapshot) && localSaveStatus !== "syncing")
  );

  function retryScoreSheetConnection() {
    if (localSaveStatus === "local_save_failed" && !hasUnsyncedLocalDraft) {
      if (writeLocalDraft(true)) setServerSnapshotPending(false);
      return;
    }
    if (hasUnsyncedLocalDraft || localSaveStatus === "local_save_failed") {
      void save({ navigate: false, reload: false });
      return;
    }
    void loadScoreSheet();
  }

  function reviewSyncConflict() {
    // Persist the version currently on screen before loading the authoritative
    // server copy. loadScoreSheet then detects both versions and opens the
    // existing recovery prompt without uploading or discarding either one.
    setRecoveryAutosavePaused(true);
    if (!writeLocalDraft(false)) {
      setRecoveryAutosavePaused(false);
      setErr("This device could not preserve the local draft. Keep this score sheet open and retry before reviewing the conflict.");
      return;
    }
    void loadScoreSheet();
  }

  const postNumbers = useMemo(
    () => Array.from({ length: numberOfPosts }, (_, index) => index + 1),
    [numberOfPosts],
  );
  const disciplineDefinition = getDisciplineDefinition(discipline);
  const programmeFamily = disciplineDefinition.programmeFamily;
  const isCompak = disciplineDefinition.scoreSheetEngine === "compak";
  const areaSingular = disciplineDefinition.areaSingular;
  const areaPlural = disciplineDefinition.areaPlural;
  const areaSingularLower = areaSingular.toLowerCase();
  const areaPluralLower = areaPlural.toLowerCase();
  const expectedTargetSetup = { postCount: numberOfPosts, targetsPerPost, expectedTargetsByPost };
  const expectedTargetsPerPost = useMemo(() => Array.from({ length: numberOfPosts }, (_, index) => getExpectedTargetsForPost(expectedTargetSetup, index + 1)), [numberOfPosts, targetsPerPost, expectedTargetsByPost]);
  const sheetTotalTargets = getTotalExpectedTargets(expectedTargetSetup);
  const draftPostCount = parsePositiveIntegerDraft(setupDraft.numberOfPosts, 1, 20);
  const draftTargetsPerPost = parsePositiveIntegerDraft(setupDraft.targetsPerPost, 1, 100);
  const normalizedDraftCustomTargets = draftPostCount && draftTargetsPerPost
    ? normalizeSetupCustomTargets(setupDraft.customTargetsByPost, draftPostCount, draftTargetsPerPost, setupDraft.customTargetsActive)
    : { ok: false as const, counts: null, active: false };
  const draftExpectedTargetsByPost = normalizedDraftCustomTargets.ok ? normalizedDraftCustomTargets.counts : null;
  const draftTotalTargets = draftExpectedTargetsByPost
    ? draftExpectedTargetsByPost.reduce((sum, count) => sum + count, 0)
    : (draftPostCount || 0) * (draftTargetsPerPost || 0);
  const setupDraftDirty =
    setupDraft.numberOfPosts !== String(numberOfPosts) ||
    setupDraft.targetsPerPost !== String(targetsPerPost) ||
    !sameExpectedTargetsByPost(draftExpectedTargetsByPost, expectedTargetsByPost);
  const setupDraftValid = Boolean(draftPostCount && draftTargetsPerPost && normalizedDraftCustomTargets.ok);
  const setupSectionsOpen =
    !liveMode || showSetupDuringLive || (isCompak && showCompakSettingsDuringLive);
  const shooterSetupOpen = !liveMode || showShootersDuringLive;
  const fullScoreTableVisible = !liveMode || showFullScoreTableDuringLive;
  const fullScoreTableOpen = liveMode ? showFullScoreTableDuringLive : undefined;
  const resultsSummaryOpen = !liveMode || showResultsSummaryDuringLive || Boolean(recoveryPrompt);

  useEffect(() => {
    if (lifecycleReadOnly && liveMode) setLiveMode(false);
    setWakeLockEnabled(liveMode && !lifecycleReadOnly);
  }, [liveMode, lifecycleReadOnly, setWakeLockEnabled]);

  const hasEnteredScores = shooters.some((shooter) =>
    shooter.scores.some(
      (score, index) => displayedPostScore(shooter, index, targetResults) > 0,
    ),
  );
  const validShooters = useMemo(
    () =>
      shooters
        .map((shooter) => ({
          ...shooter,
          displayName: formatShooterName(shooter.name),
        }))
        .filter((shooter) => shooter.displayName.length > 0),
    [shooters],
  );
  const currentPostShooters = useMemo(
    () =>
      isCompak ? validShooters : orderedShootersForPost(validShooters, currentPost),
    [currentPost, isCompak, validShooters],
  );
  const currentShooterNumber = currentShooterId
    ? validShooters.findIndex((shooter) => shooter.localId === currentShooterId) + 1
    : 0;
  const currentCompakStartStand = isCompak
    ? compakShootingMode === "Squad"
      ? compakStartPlateForOrderNumber(currentShooterNumber, compakRotationMode)
      : 1
    : 1;
  const authoritativeCompakRows = useMemo(() => programmeSnapshot ? programmeAsCompakRows(programmeSnapshot, compakSchemeId) : compakSchemeRows, [compakSchemeId, compakSchemeRows, programmeSnapshot]);
  const authoritativeCompakSchemeId = compakSchemeNumberFromProgramme(programmeSnapshot) ?? compakSchemeId;
  const currentCompakProgram = useMemo(
    () =>
      isCompak
        ? buildCompakRoundProgram(
            authoritativeCompakSchemeId,
            currentCompakStartStand,
            authoritativeCompakRows,
          )
        : [],
    [
      authoritativeCompakRows,
      authoritativeCompakSchemeId,
      compakShootingMode,
      currentCompakStartStand,
      isCompak,
    ],
  );
  const currentCompakSequence = isCompak
    ? currentCompakProgram[currentCompakSequenceIndex] || null
    : null;
  const currentCompakTarget = currentCompakSequence
    ? currentCompakSequence.targets[currentCompakTargetInSequence - 1] ||
      currentCompakSequence.targets[0]
    : null;
  const currentShooter = validShooters.find(
    (shooter) => shooter.localId === currentShooterId,
  );
  const currentShooterOrderIndex = currentPostShooters.findIndex(
    (shooter) => shooter.localId === currentShooterId,
  );
  const nextShooter =
    currentShooterOrderIndex >= 0 && currentPostShooters.length > 1
      ? currentPostShooters[(currentShooterOrderIndex + 1) % currentPostShooters.length]
      : null;
  const activePostNumber = isCompak
    ? currentCompakSequence?.standNumber || currentPost
    : currentPost;
  const activeTargetNumber = isCompak
    ? currentCompakTarget?.targetNumber || currentTarget
    : currentTarget;
  const targetNumbers = useMemo(
    () => Array.from({ length: getExpectedTargetsForPost(expectedTargetSetup, activePostNumber) }, (_, index) => index + 1),
    [activePostNumber, numberOfPosts, targetsPerPost, expectedTargetsByPost],
  );
  const targetNumbersForPost = (postNumber: number) =>
    Array.from({ length: getExpectedTargetsForPost(expectedTargetSetup, postNumber) }, (_, index) => index + 1);
  const activeCompakStandSequences = useMemo(
    () =>
      isCompak
        ? buildCompakStandSequences(authoritativeCompakSchemeId, activePostNumber, authoritativeCompakRows)
        : [],
    [activePostNumber, authoritativeCompakRows, authoritativeCompakSchemeId, isCompak],
  );
  const currentPostResults = currentShooter
    ? targetResults[currentShooter.localId]?.[activePostNumber] || {}
    : {};
  const currentShooterPostScore = currentShooter
    ? displayedPostScore(currentShooter, activePostNumber - 1, targetResults)
    : 0;
  const currentShooterTotal = currentShooter
    ? totalFor(currentShooter, targetResults)
    : 0;
  const currentShooterScoredTargets = Object.keys(currentPostResults).length;
  const currentShooterScoredRoundTargets = currentShooter
    ? Object.values(targetResults[currentShooter.localId] || {}).reduce(
        (sum, postResults) => sum + Object.keys(postResults).length,
        0,
      )
    : 0;
  const currentShooterRemainingTargets = Math.max(
    (isCompak ? COMPAK_TOTAL_TARGETS : getExpectedTargetsForPost(expectedTargetSetup, activePostNumber)) -
      (isCompak ? currentShooterScoredRoundTargets : currentShooterScoredTargets),
    0,
  );
  const postCompleteShooter = postComplete
    ? validShooters.find((shooter) => shooter.localId === postComplete.shooterId) || null
    : null;
  const postCompleteResults = postComplete
    ? targetResults[postComplete.shooterId]?.[postComplete.postNumber] || {}
    : {};
  const postCompleteScore = postComplete && postCompleteShooter
    ? displayedPostScore(postCompleteShooter, postComplete.postNumber - 1, targetResults)
    : 0;
  const postCompleteStandSequences = postComplete && isCompak
    ? buildCompakStandSequences(authoritativeCompakSchemeId, postComplete.postNumber, authoritativeCompakRows)
    : [];
  const postCompleteMisses = postComplete
    ? isCompak
      ? compakMissDetailsForStand(postCompleteStandSequences, postCompleteResults)
      : targetNumbersForPost(postComplete.postNumber)
          .filter((targetNumber) => postCompleteResults[targetNumber] === "miss")
          .map((targetNumber) => `target ${targetNumber}`)
    : [];
  const postCompleteTotalSoFar = postComplete && postCompleteShooter
    ? scoreThroughPost(postCompleteShooter, targetResults, postComplete.postNumber)
    : 0;
  const postCompleteTargetsSoFar = postComplete
    ? isCompak
      ? COMPAK_TOTAL_TARGETS
      : expectedTargetsPerPost.slice(0, postComplete.postNumber).reduce((sum, count) => sum + count, 0)
    : 0;
  const compakShooterStats = useMemo(
    () =>
      validShooters.map((shooter) => ({
        shooterId: shooter.localId,
        displayName: shooter.displayName,
        ...targetStatsForShooter(targetResults, shooter.localId),
      })),
    [targetResults, validShooters],
  );
  const rankedShooters = useMemo(
    () =>
      validShooters
        .map((shooter, index) => {
          const totalScore = totalFor(shooter, targetResults);
          return {
            ...shooter,
            originalIndex: index,
            totalScore,
            percentage: sheetTotalTargets > 0 ? (totalScore / sheetTotalTargets) * 100 : 0,
            ...targetStatsForShooter(targetResults, shooter.localId),
          };
        })
        .sort((a, b) => b.totalScore - a.totalScore || a.originalIndex - b.originalIndex),
    [sheetTotalTargets, targetResults, validShooters],
  );
  const hasMissCounts = rankedShooters.some((shooter) => shooter.scored > 0);
  const resultPostLabel = areaSingularLower;
  const resultPostLabels = postNumbers.map((post) => `${areaSingular} ${post}`);
  const isCompakRoundComplete = Boolean(
    isCompak &&
      validShooters.length > 0 &&
      compakShooterStats.every((stats) => stats.scored >= COMPAK_TOTAL_TARGETS),
  );
  const compakNextAction = useMemo(() => {
    if (!isCompak) return nextShooter?.displayName || "—";
    if (isCompakRoundComplete) return "Round complete";
    if (!currentShooter || !currentCompakSequence) return "Add/select a shooter";
    if (currentCompakTargetInSequence < currentCompakSequence.targets.length) {
      const nextTarget = currentCompakSequence.targets[currentCompakTargetInSequence];
      return `Next target ${nextTarget?.machine || nextTarget?.targetNumber || currentCompakTargetInSequence + 1}`;
    }
    if (currentShooterOrderIndex < currentPostShooters.length - 1) {
      return currentPostShooters[currentShooterOrderIndex + 1]?.displayName || "Next shooter";
    }
    if (currentCompakSequenceIndex < currentCompakProgram.length - 1) {
      return `${currentPostShooters[0]?.displayName || "First shooter"} · next sequence`;
    }
    return "Round complete when remaining targets are scored";
  }, [
    currentCompakProgram.length,
    currentCompakSequence,
    currentCompakSequenceIndex,
    currentCompakTargetInSequence,
    currentPostShooters,
    currentShooter,
    currentShooterOrderIndex,
    isCompak,
    isCompakRoundComplete,
    nextShooter,
  ]);

  const effectiveSheetId = persistedSheetId || (isNew ? "" : sheetId);
  const hasSavedSheet = Boolean(effectiveSheetId);
  const currentDraftSheetId = effectiveSheetId || (isNew ? `new:${newLocalDraftIdRef.current || "new"}` : sheetId);

  function buildLocalDraft(
    synced: boolean,
    draftSheetId = currentDraftSheetId,
    baseServerUpdatedAt = lastKnownServerUpdatedAt,
  ): LocalScoreSheetDraft {
    return {
      version: 1,
      sheetId: draftSheetId,
      scoreSheetId: draftSheetId.startsWith("new:") ? effectiveSheetId || null : draftSheetId,
      localDraftId: draftSheetId,
      updatedAt: new Date().toISOString(),
      synced,
      dirty: !synced,
      ownerUserId: owner,
      title,
      titleAutoGenerated,
      sessionDate,
      location,
      discipline,
      sessionType,
      numberOfPosts,
      targetsPerPost,
      expectedTargetsByPost,
      compakSchemeId,
      compakShootingMode,
      compakRotationMode,
      programmeSnapshot,
      shooters,
      targetResults,
      currentShooterId,
      currentPost,
      currentTarget,
      currentCompakSequenceIndex,
      currentCompakTargetInSequence,
      baseServerUpdatedAt,
      competitionStatus,
      competitionFinalizedAt,
      competitionFinalizedWithIncomplete,
      competitionFinalizedUnscoredTargets,
      competitionReopenedAt,
      competitionReopenCount,
    };
  }

  function writeLocalDraft(
    synced: boolean,
    draftSheetId = currentDraftSheetId,
    baseServerUpdatedAt = lastKnownServerUpdatedAt,
  ) {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        draftWriteKey(window.localStorage, kind, draftSheetId, owner),
        JSON.stringify(buildLocalDraft(synced, draftSheetId, baseServerUpdatedAt)),
      );
      setHasUnsyncedLocalDraft(!synced);
      setLocalSaveStatus(previous => synced ? "synced"
        : previous === "conflict" ? previous
        : navigator.onLine ? "saved_local" : "offline");
      return true;
    } catch {
      setHasUnsyncedLocalDraft(!synced);
      setLocalSaveStatus("local_save_failed");
      return false;
    }
  }

  function applyLocalDraft(draft: LocalScoreSheetDraft, preserveServerLifecycle = false) {
    if (draft.scoreSheetId) setPersistedSheetId(draft.scoreSheetId);
    setTitleAutoGenerated(draft.titleAutoGenerated);
    setTitle(draft.title);
    setSessionDate(draft.sessionDate);
    setLocation(draft.location);
    setDiscipline(draft.discipline);
    setSessionType(draft.sessionType);
    const draftCustomTargets = Array.isArray(draft.expectedTargetsByPost) ? draft.expectedTargetsByPost : null;
    setNumberOfPosts(draft.numberOfPosts);
    setTargetsPerPost(draft.targetsPerPost);
    setExpectedTargetsByPost(draftCustomTargets);
    setSetupDraft({
      numberOfPosts: String(draft.numberOfPosts),
      targetsPerPost: String(draft.targetsPerPost),
      customTargetsByPost: customTargetDraftValues(draft.numberOfPosts, draft.targetsPerPost, draftCustomTargets),
      customTargetsActive: Boolean(draftCustomTargets),
    });
    setCompakSchemeId(compakSchemeNumberFromProgramme(draft.programmeSnapshot) ?? normalizeCompakSchemeId(draft.compakSchemeId));
    setCompakShootingMode(normalizeCompakShootingMode(draft.compakShootingMode));
    setCompakRotationMode(normalizeCompakRotationMode(draft.compakRotationMode));
    setProgrammeSnapshot(draft.programmeSnapshot || null);
    setShooters(draft.shooters);
    setTargetResults(draft.targetResults);
    setCurrentShooterId(draft.currentShooterId);
    setCurrentPost(draft.currentPost);
    setCurrentTarget(draft.currentTarget);
    setCurrentCompakSequenceIndex(draft.currentCompakSequenceIndex);
    setCurrentCompakTargetInSequence(draft.currentCompakTargetInSequence);
    setLastKnownServerUpdatedAt(draft.baseServerUpdatedAt || null);
    if (!preserveServerLifecycle) {
      setCompetitionStatus(isCompetition ? draft.competitionStatus || "live" : null);
      setCompetitionFinalizedAt(draft.competitionFinalizedAt || null);
      setCompetitionFinalizedWithIncomplete(Boolean(draft.competitionFinalizedWithIncomplete));
      setCompetitionFinalizedUnscoredTargets(draft.competitionFinalizedUnscoredTargets || 0);
      setCompetitionReopenedAt(draft.competitionReopenedAt || null);
      setCompetitionReopenCount(draft.competitionReopenCount || 0);
    }
    setInputHistory([]);
    setHasUnsyncedLocalDraft(!draft.synced);
    if (!draft.synced) setHasUserEditedSinceHydration(true);
  }

  function findLocalDraft(draftSheetId: string) {
    if (typeof window === "undefined") return null;
    const draft = parseLocalDraft(readOwnedDraft(window.localStorage, kind, draftSheetId, owner)?.raw ?? null);
    // After a parent insert the original new: entry is a recovery pointer.
    // Later edits and revision checkpoints live under the persisted ID.
    if (draftSheetId.startsWith("new:") && draft?.scoreSheetId) {
      return parseLocalDraft(readOwnedDraft(window.localStorage, kind, draft.scoreSheetId, owner)?.raw ?? null) ?? draft;
    }
    return draft;
  }

  function restoreOfflineSnapshot(draft: LocalScoreSheetDraft, requestAppearsOnline: boolean) {
    applyLocalDraft(draft);
    setReviewingConflictDraft(false);
    setRecoveryPrompt(null);
    setRecoveryAutosavePaused(false);
    setUsingOfflineSnapshot(true);
    setLocalDraftLoaded(true);
    setIsOnline(requestAppearsOnline);
    setLocalSaveStatus(requestAppearsOnline ? "sync_failed" : "offline");
    setSavedMessage(draft.synced
      ? "Showing the last copy saved on this device. Server refresh will retry when the connection returns."
      : "Unsynced local scoring work was restored from this device and will retry safely when the connection returns.");
  }

  function keepServerVersion() {
    if (!recoveryPrompt || reviewingConflictDraft || usingOfflineSnapshot) return;
    if (!window.confirm(!effectiveSheetId
      ? "Discard this local draft and start a new score sheet?"
      : "Discard your unsynced local scores and keep the server version shown here?")) return;
    if (!effectiveSheetId) removeOwnedDraft(window.localStorage, kind, recoveryPrompt.draft.sheetId, owner);
    else if (!writeLocalDraft(true)) {
      setErr("Could not replace the local copy. Keep this sheet open and retry.");
      return;
    }
    if (isNew && newLocalDraftIdRef.current) {
      removeOwnedDraft(window.localStorage, kind, `new:${newLocalDraftIdRef.current}`, owner);
    }
    setErr("");
    setSavedMessage("");
    setRecoveryAutosavePaused(false);
    setRecoveryPrompt(null);
    setReviewingConflictDraft(false);
    setHasUnsyncedLocalDraft(false);
    setHasUserEditedSinceHydration(false);
    setLocalSaveStatus("synced");
  }



  function restoreRecoveryDraft() {
    if (!recoveryPrompt) return;
    const draft = recoveryPrompt.draft;
    applyLocalDraft(draft, recoveryPrompt.serverIsNewer);
    if (usesCompakScoreSheetEngine(draft.discipline)) {
      void loadCompakSchemeRows(normalizeCompakSchemeId(draft.compakSchemeId));
    }
    if (recoveryPrompt.serverIsNewer) {
      setReviewingConflictDraft(true);
      setRecoveryAutosavePaused(true);
      setLocalSaveStatus("conflict");
      setSavedMessage("Local work is shown for review and remains saved on this device. It cannot overwrite the newer server version.");
      return;
    }
    setRecoveryAutosavePaused(false);
    setRecoveryPrompt(null);
    setReviewingConflictDraft(false);
    setLocalSaveStatus(isOnline ? "saved_local" : "offline");
    setSavedMessage("Local draft restored. Save or retry sync when you have a connection.");
  }

  useEffect(() => {
    try { cleanupOldSyncedDrafts(owner); } catch { /* Opening the draft handles inaccessible storage. */ }
  }, [owner]);

  useEffect(() => {
    if (isNew) return;
    loadScoreSheet();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetId, isNew]);

  useEffect(() => {
    if (!isNew) return;
    openNewDraft();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew, quickStartPreset]);

  function openNewDraft() {
    let draft: LocalScoreSheetDraft | null;
    try {
      newLocalDraftIdRef.current ??= getNewDraftId(window.localStorage, kind, owner);
      draft = findLocalDraft(`new:${newLocalDraftIdRef.current}`);
    } catch {
      setLoadFailure("Cannot access local score sheets. Check device storage and try again.");
      setLoading(false);
      return;
    }
    setLoadFailure("");
    if (draft && !draft.synced && localDraftHasMeaningfulSetup(draft)) {
      setRecoveryAutosavePaused(true);
      setRecoveryPrompt({ draft, serverUpdatedAt: null, serverIsNewer: false });
      setHasUnsyncedLocalDraft(true);
      setLocalSaveStatus("saved_local");
    } else {
      setRecoveryAutosavePaused(false);
      setRecoveryPrompt(null);
      setHasUnsyncedLocalDraft(false);
      const preset = getScoreSheetQuickStart(quickStartPreset) ?? getScoreSheetQuickStart("leirduesti");
      if (!preset) return;
      setTitleAutoGenerated(true);
      setSessionDate(todayValue());
      setLocation("");
      setDiscipline(preset.discipline);
      setSessionType(kind);
      setNumberOfPosts(preset.postCount);
      setTargetsPerPost(preset.targetsPerPost);
      setExpectedTargetsByPost(null);
      setSetupDraft({ numberOfPosts: String(preset.postCount), targetsPerPost: String(preset.targetsPerPost), customTargetsByPost: customTargetDraftValues(preset.postCount, preset.targetsPerPost, null), customTargetsActive: false });
      setShooters([]);
      setTargetResults({});
      if (preset.engine === "compak") {
        setCompakSchemeId(DEFAULT_COMPAK_SCHEME);
        setCompakShootingMode("Squad");
        setCompakRotationMode("waiting_shooter");
        void loadCompakSchemeRows(DEFAULT_COMPAK_SCHEME);
      } else {
        setCompakSchemeRows([]);
      }
    }
    setLocalDraftLoaded(true);
    setLoading(false);
  }

  useEffect(() => {
    setPersistedSheetId(isNew ? "" : sheetId);
  }, [isNew, sheetId]);

  useEffect(() => {
    setSetupDraft({
      numberOfPosts: String(numberOfPosts),
      targetsPerPost: String(targetsPerPost),
      customTargetsByPost: customTargetDraftValues(numberOfPosts, targetsPerPost, expectedTargetsByPost),
      customTargetsActive: Boolean(expectedTargetsByPost),
    });
  }, [numberOfPosts, targetsPerPost, expectedTargetsByPost]);

  useEffect(() => {
    if (!titleAutoGenerated) return;
    setTitle(isCompetition ? title : generateTrainingScoreSheetTitle(discipline, location, sessionDate));
  }, [discipline, location, sessionDate, titleAutoGenerated]);
  // Browser events must read the last committed render, even if the
  // pending flag stayed true across many subsequent target edits.
  const attemptReconnect = useEffectEvent(() => {
    if (localOnly) return;
    const online = navigator.onLine;
    setIsOnline(online);
    if (loadFailure || readInFlight.current) return;
    if (shouldAttemptScoreSheetReconnect({
      online,
      documentVisible: document.visibilityState === "visible",
      hasPendingLocalWork: hasUnsyncedLocalDraft,
      needsServerRefresh: usingOfflineSnapshot,
      saving,
      recoveryBlocked: syncBlockedByRecovery(Boolean(recoveryPrompt), recoveryAutosavePaused),
      status: localSaveStatus,
    })) {
      if (!hasUnsyncedLocalDraft) {
        void loadScoreSheet();
        return;
      }
      setLocalSaveStatus("saved_local");
      void save({ navigate: false, reload: false, automaticRetry: true });
    }
  });
  useEffect(() => {
    if (wasLocalOnly.current && !localOnly) attemptReconnect();
    wasLocalOnly.current = localOnly;
    function handleOnline() {
      attemptReconnect();
    }
    function handleOffline() {
      setIsOnline(false);
      setLocalSaveStatus(offlineTransition);
    }
    function handleVisibilityChange() {
      if (document.visibilityState === "visible") attemptReconnect();
    }
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [localOnly]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    function warnBeforeUnload(event: BeforeUnloadEvent) {
      if (!hasUnsyncedLocalDraft) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [hasUnsyncedLocalDraft]);


  // Request identity excludes transient status and server revision. Edits
  // made while the network is busy must survive both partial and final writes.
  const editVersion = useMemo(() => ({}), [
    title,
    titleAutoGenerated,
    sessionDate,
    location,
    discipline,
    sessionType,
    numberOfPosts,
    targetsPerPost,
    expectedTargetsByPost,
    compakSchemeId,
    compakShootingMode,
    compakRotationMode,
    programmeSnapshot,
    shooters,
    targetResults,
    currentShooterId,
    currentPost,
    currentTarget,
    currentCompakSequenceIndex,
    currentCompakTargetInSequence,
  ]);
  const latestDraft = useRef({ editVersion, writeLocalDraft, buildLocalDraft });
  const syncInFlight = useRef(false);
  useLayoutEffect(() => {
    latestDraft.current = { editVersion, writeLocalDraft, buildLocalDraft };
  });

  useEffect(() => {
    if (recoveryPrompt || recoveryAutosavePaused) return;
    if (!shouldAutosaveScoreSheet({ isNew: isNew && !effectiveSheetId, localDraftLoaded, hasUnsyncedRecovery: hasUnsyncedLocalDraft, hasUserEditedSinceHydration, lifecycleReadOnly })) return;
    writeLocalDraft(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    editVersion,
    effectiveSheetId,
    localDraftLoaded,
    hasUserEditedSinceHydration,
    hasUnsyncedLocalDraft,
    lifecycleReadOnly,
    isNew,
  ]);

  useEffect(() => {
    if (!serverSnapshotPending || !localDraftLoaded || recoveryPrompt || recoveryAutosavePaused) return;
    if (writeLocalDraft(true)) setServerSnapshotPending(false);
    // The snapshot is intentionally written only after the successful server hydration has rendered.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverSnapshotPending, localDraftLoaded, recoveryPrompt, recoveryAutosavePaused]);

  useEffect(() => {
    if (validShooters.length === 0) {
      setCurrentShooterId("");
      return;
    }
    if (
      !validShooters.some((shooter) => shooter.localId === currentShooterId)
    ) {
      setCurrentShooterId(
        orderedShootersForPost(validShooters, currentPost)[0].localId,
      );
    }
    if (postComplete && !validShooters.some((shooter) => shooter.localId === postComplete.shooterId)) {
      setPostComplete(null);
    }
  }, [currentPost, currentShooterId, postComplete, validShooters]);

  useEffect(() => {
    setCurrentPost((value) => Math.min(Math.max(value, 1), numberOfPosts));
    setCurrentTarget((value) => Math.min(Math.max(value, 1), getExpectedTargetsForPost(expectedTargetSetup, currentPost)));
  }, [numberOfPosts, targetsPerPost, expectedTargetsByPost, currentPost]);

  useEffect(() => {
    if (!isCompak) return;
    setCurrentCompakSequenceIndex((value) =>
      Math.min(Math.max(value, 0), Math.max(currentCompakProgram.length - 1, 0)),
    );
    setCurrentCompakTargetInSequence((value) =>
      Math.min(
        Math.max(value, 1),
        Math.max(currentCompakSequence?.targets.length || 1, 1),
      ),
    );
    if (currentCompakSequence) setCurrentPost(currentCompakSequence.standNumber);
    if (currentCompakTarget) setCurrentTarget(currentCompakTarget.targetNumber);
  }, [currentCompakProgram.length, currentCompakSequence, currentCompakTarget, isCompak]);

  async function loadScoreSheet() {
    // Foreground, reconnect and manual retry can arrive before React renders
    // the loading state. Never let a late second read replace a new edit.
    if (readInFlight.current || syncInFlight.current) return;
    readInFlight.current = true;
    setLoadFailure("");
    setLoading(true);
    try {
      await readScoreSheet();
    } catch (error) {
      setServerSnapshotPending(false);
      setLoadFailure(userFacingLoadError(error, "Loading was interrupted. Check your connection and device storage, then try again."));
    } finally {
      readInFlight.current = false;
      setLoading(false);
    }
  }

  async function readScoreSheet() {
    setErr("");
    setSavedMessage("");
    setServerSnapshotPending(false);

    const loadId = effectiveSheetId || sheetId;
    const cachedDraft = findLocalDraft(loadId);
    // A failed retry must not turn conflict review back into an editable
    // offline session. Only complete server data can enable discard.
    function showCachedCopy(draft: LocalScoreSheetDraft, online: boolean, changedRevision?: string | null) {
      if (changedRevision === undefined && localSaveStatus !== "conflict" && !recoveryPrompt) {
        restoreOfflineSnapshot(draft, online);
        return;
      }
      applyLocalDraft(draft, true);
      setRecoveryAutosavePaused(true);
      setRecoveryPrompt({ draft, serverUpdatedAt: changedRevision ?? recoveryPrompt?.serverUpdatedAt ?? null, serverIsNewer: true });
      setReviewingConflictDraft(true);
      setUsingOfflineSnapshot(true);
      setLocalDraftLoaded(true);
      setIsOnline(online);
      setLocalSaveStatus("conflict");
    }
    const { data: sessionData } = await supabase.auth.getSession();
    const cachedUserId = sessionData.session?.user.id || null;
    if (cachedUserId && cachedUserId !== owner) throw new Error("Auth account changed");
    const draftCanRestoreFor = (userId: string | null) => Boolean(cachedDraft && canRestoreOfflineScoreSheetDraft({
      draftOwnerUserId: cachedDraft.ownerUserId,
      cachedUserId: userId,
      draftScoreSheetId: cachedDraft.scoreSheetId || cachedDraft.sheetId,
      routeScoreSheetId: loadId,
      draftKind: cachedDraft.sessionType,
      routeKind: kind,
    }));

    if (localOnly && (!cachedDraft || !draftCanRestoreFor(cachedUserId))) throw new Error("Auth session unavailable");
    if ((localOnly || !navigator.onLine) && cachedDraft && draftCanRestoreFor(cachedUserId)) {
      showCachedCopy(cachedDraft, false);
      return;
    }

    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError && cachedDraft && draftCanRestoreFor(cachedUserId)) {
      showCachedCopy(cachedDraft, navigator.onLine);
      return;
    }
    if (!userData.user) {
      setLoadFailure(userFacingLoadError(userError, `Could not verify access to this ${areaLabel} Score Sheet right now.`));
      if (!cachedUserId) router.push("/login");
      return;
    }
    if (userData.user.id !== owner) throw new Error("Auth account changed");

    const { data: sheet, error: sheetError } = await supabase
      .from("training_score_sheets")
      .select(
        "id,title,session_date,location,discipline,session_type,number_of_posts,targets_per_post,total_targets,expected_targets_by_post,updated_at,compak_scheme_id,compak_shooting_mode,compak_rotation_mode,competition_status,competition_finalized_at,competition_finalized_with_incomplete,competition_finalized_unscored_targets,competition_reopened_at,competition_reopen_count,programme_snapshot",
      )
      .eq("id", loadId)
      .in("session_type", isCompetition ? ["competition"] : ["training", "shared_training"])
      .single<ScoreSheetRow>();

    if (sheetError || !sheet) {
      if (cachedDraft && draftCanRestoreFor(userData.user.id)) {
        showCachedCopy(cachedDraft, navigator.onLine);
        return;
      }
      setLoadFailure(userFacingLoadError(sheetError, `Could not load this ${areaLabel} Score Sheet right now. Check your connection and try again.`));
      return;
    }

    const { data: shooterRows, error: shooterError } = await supabase
      .from("training_score_sheet_shooters")
      .select("id,shooter_name,display_order,total_score,linked_user_id")
      .eq("score_sheet_id", loadId)
      .order("display_order")
      .returns<ShooterRow[]>();

    const { data: scoreRows, error: scoreError } = await supabase
      .from("training_score_sheet_scores")
      .select("shooter_id,post_number,score")
      .eq("score_sheet_id", loadId)
      .returns<ScoreRow[]>();

    const { data: targetRows, error: targetError } = await supabase
      .from("training_score_sheet_target_results")
      .select("shooter_id,post_number,target_number,result")
      .eq("score_sheet_id", loadId)
      .returns<TargetResultRow[]>();

    if (shooterError || scoreError || targetError || !shooterRows || !scoreRows || !targetRows) {
      if (cachedDraft && draftCanRestoreFor(userData.user.id)) {
        const serverIsNewer = serverChangedSinceDraft({ baseServerUpdatedAt: cachedDraft.baseServerUpdatedAt, draftUpdatedAt: cachedDraft.updatedAt, serverUpdatedAt: sheet.updated_at });
        showCachedCopy(cachedDraft, navigator.onLine, serverIsNewer ? sheet.updated_at : undefined);
        return;
      }
      setLoadFailure(userFacingLoadError(shooterError || scoreError || targetError, "Could not load the saved scores right now. Check your connection and try again."));
      return;
    }

    setHasUserEditedSinceHydration(false);
    setReviewingConflictDraft(false);
    setPersistedSheetId(sheet.id);
    setLastKnownServerUpdatedAt(sheet.updated_at);
    setTitleAutoGenerated(false);
    setTitle(sheet.title || `${areaLabel} Score Sheet`);
    setSessionDate((sheet.session_date || todayValue()).slice(0, 10));
    setLocation(sheet.location || "");
    setDiscipline(sheet.discipline || LEIRDUESTI);
    setSessionType(parseScoreSheetKind(sheet.session_type || kind));
    const loadedExpectedTargetsByPost = Array.isArray(sheet.expected_targets_by_post) ? sheet.expected_targets_by_post : null;
    setNumberOfPosts(sheet.number_of_posts || 5);
    setTargetsPerPost(sheet.targets_per_post || 10);
    setExpectedTargetsByPost(loadedExpectedTargetsByPost);
    setSetupDraft({
      numberOfPosts: String(sheet.number_of_posts || 5),
      targetsPerPost: String(sheet.targets_per_post || 10),
      customTargetsByPost: customTargetDraftValues(sheet.number_of_posts || 5, sheet.targets_per_post || 10, loadedExpectedTargetsByPost),
      customTargetsActive: Boolean(loadedExpectedTargetsByPost),
    });
    setCompakSchemeId(compakSchemeNumberFromProgramme(sheet.programme_snapshot) ?? normalizeCompakSchemeId(sheet.compak_scheme_id));
    setCompakShootingMode(normalizeCompakShootingMode(sheet.compak_shooting_mode));
    setCompakRotationMode(normalizeCompakRotationMode(sheet.compak_rotation_mode));
    setProgrammeSnapshot(sheet.programme_snapshot || null);
    setCompetitionStatus(isCompetition ? parseCompetitionStatus(sheet.competition_status || "live") : null);
    setCompetitionFinalizedAt(sheet.competition_finalized_at);
    setCompetitionFinalizedWithIncomplete(Boolean(sheet.competition_finalized_with_incomplete));
    setCompetitionFinalizedUnscoredTargets(sheet.competition_finalized_unscored_targets || 0);
    setCompetitionReopenedAt(sheet.competition_reopened_at);
    setCompetitionReopenCount(sheet.competition_reopen_count || 0);

    const loadedTargetResults: TargetResultMap = {};
    (targetRows || []).forEach((target) => {
      if (
        target.post_number < 1 ||
        target.post_number > (sheet.number_of_posts || 5)
      )
        return;
      if (
        target.target_number < 1 ||
        target.target_number > getExpectedTargetsForPost({ postCount: sheet.number_of_posts || 5, targetsPerPost: sheet.targets_per_post || 10, expectedTargetsByPost: Array.isArray(sheet.expected_targets_by_post) ? sheet.expected_targets_by_post : null }, target.post_number)
      )
        return;
      loadedTargetResults[target.shooter_id] =
        loadedTargetResults[target.shooter_id] || {};
      loadedTargetResults[target.shooter_id][target.post_number] =
        loadedTargetResults[target.shooter_id][target.post_number] || {};
      loadedTargetResults[target.shooter_id][target.post_number][
        target.target_number
      ] = target.result;
    });

    const loadedShooters = (shooterRows || []).map((shooter) => {
      const scores = makeScores(sheet.number_of_posts || 5);
      (scoreRows || [])
        .filter((score) => score.shooter_id === shooter.id)
        .forEach((score) => {
          if (score.post_number >= 1 && score.post_number <= scores.length) {
            scores[score.post_number - 1] = clampScore(
              score.score,
              getExpectedTargetsForPost({ postCount: sheet.number_of_posts || 5, targetsPerPost: sheet.targets_per_post || 10, expectedTargetsByPost: Array.isArray(sheet.expected_targets_by_post) ? sheet.expected_targets_by_post : null }, score.post_number),
            );
          }
        });
      return {
        localId: shooter.id,
        name: formatShooterName(shooter.shooter_name),
        scores,
        linkedUserId: normalizeLinkedUserId(shooter.linked_user_id),
      };
    });

    setShooters(loadedShooters);
    setTargetResults(loadedTargetResults);
    setInputHistory([]);

    let draftForScheme: LocalScoreSheetDraft | null = null;
    const draft = cachedDraft;
    if (draft && !draft.synced) {
      const serverIsNewer = serverChangedSinceDraft({ baseServerUpdatedAt: draft.baseServerUpdatedAt, draftUpdatedAt: draft.updatedAt, serverUpdatedAt: sheet.updated_at });
      setRecoveryAutosavePaused(true);
      setRecoveryPrompt({
        draft,
        serverUpdatedAt: sheet.updated_at,
        serverIsNewer,
      });
      setHasUnsyncedLocalDraft(true);
      setLocalSaveStatus(serverIsNewer ? "conflict" : "saved_local");
      if (!serverIsNewer) draftForScheme = draft;
    } else {
      setRecoveryAutosavePaused(false);
      setRecoveryPrompt(null);
      setHasUnsyncedLocalDraft(false);
      setLocalSaveStatus("synced");
      setServerSnapshotPending(true);
    }

    const disciplineToLoad = draftForScheme?.discipline || sheet.discipline || "";
    const schemeToLoad = draftForScheme
      ? compakSchemeNumberFromProgramme(draftForScheme.programmeSnapshot) ?? draftForScheme.compakSchemeId
      : compakSchemeNumberFromProgramme(sheet.programme_snapshot) ?? normalizeCompakSchemeId(sheet.compak_scheme_id);
    if (getDisciplineDefinition(disciplineToLoad).programmeFamily === "compak_menu") {
      await loadCompakSchemeRows(normalizeCompakSchemeId(schemeToLoad));
    }
    setIsOnline(navigator.onLine);
    setLocalDraftLoaded(true);
    setUsingOfflineSnapshot(false);
  }

  async function loadCompakSchemeRows(schemeNumber: number, store = true) {
    const { data, error } = await supabase
      .from("fitasc_compak_schemes")
      .select("scheme_number,plate_number,event_number,presentation,first_machine,second_machine,is_verified")
      .eq("scheme_number", schemeNumber)
      .returns<CompakSchemeRow[]>();
    const rows = error ? [] : data || [];
    if (!error && store) setCompakSchemeRows(rows);
    return rows;
  }

  function applyCompakDefaults() {
    if (
      setupReductionWouldTrimData({
        shooters,
        targetResults,
        nextPostCount: COMPAK_DEFAULT_STANDS,
        nextTargetsPerPost: COMPAK_TARGETS_PER_STAND,
      }) &&
      !window.confirm(setupTrimWarning(setupTrimDetails({
        shooters,
        targetResults,
        nextPostCount: COMPAK_DEFAULT_STANDS,
        nextTargetsPerPost: COMPAK_TARGETS_PER_STAND,
        postLabel: getDisciplineDefinition(COMPAK_SPORTING).areaSingular.toLowerCase(),
      })))
    ) {
      return false;
    }
    setNumberOfPosts(COMPAK_DEFAULT_STANDS);
    setTargetsPerPost(COMPAK_TARGETS_PER_STAND);
    setExpectedTargetsByPost(null);
    setSetupDraft({ numberOfPosts: String(COMPAK_DEFAULT_STANDS), targetsPerPost: String(COMPAK_TARGETS_PER_STAND), customTargetsByPost: customTargetDraftValues(COMPAK_DEFAULT_STANDS, COMPAK_TARGETS_PER_STAND, null), customTargetsActive: false });
    setSessionType((value) => isCompetition ? "competition" : (value === "shared_training" ? value : "training"));
    setShooters((current) =>
      resizeShootersForSetup(
        current,
        COMPAK_DEFAULT_STANDS,
        COMPAK_TARGETS_PER_STAND,
      ),
    );
    setTargetResults((current) =>
      trimTargetResults(current, COMPAK_DEFAULT_STANDS, COMPAK_TARGETS_PER_STAND),
    );
    return true;
  }

  function updateTrainingTitle(nextTitle: string) {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    setTitle(nextTitle);
    setTitleAutoGenerated(false);
  }

  function updateDiscipline(nextDiscipline: string) {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    if (usesCompakScoreSheetEngine(nextDiscipline)) {
      const applied = applyCompakDefaults();
      if (!applied) return;
      setCompakShootingMode("Squad");
      setCompakRotationMode("waiting_shooter");
      void loadCompakSchemeRows(compakSchemeId);
    } else if (getDisciplineDefinition(nextDiscipline).programmeFamily === "compak_menu") {
      void loadCompakSchemeRows(compakSchemeId);
    }
    setDiscipline(nextDiscipline);
    setProgrammeSnapshot(null);
  }

  async function updateCompakScheme(nextScheme: number) {
    if (lifecycleReadOnly) return;
    const safeScheme = normalizeCompakSchemeId(nextScheme);
    if (programmeSnapshot) {
      const warning = programmeSnapshot.modified ? `Replace ${programmeLabel(programmeSnapshot)} with FITASC Scheme ${safeScheme}? Programme edits will be discarded.` : `Replace ${programmeLabel(programmeSnapshot)} with FITASC Scheme ${safeScheme}?`;
      if (!window.confirm(warning)) return;
      const rows = await loadCompakSchemeRows(safeScheme, false);
      if (!acceptProgrammeSnapshot(snapshotProgramme(compakProgrammeTemplate(safeScheme, rows)))) return;
      setCompakSchemeRows(rows);
    } else await loadCompakSchemeRows(safeScheme);
    setCompakSchemeId(safeScheme);
    setHasUserEditedSinceHydration(true);
  }

  function acceptProgrammeSnapshot(nextProgramme: ScoreSheetProgramme) {
    if (lifecycleReadOnly) return;
    let reconciled = reconcileProgrammeStructure({ programme: nextProgramme, shooters, targetResults, allowDestructiveReduction: false });
    if (!reconciled.accepted) { if (!window.confirm("This programme change removes scores or target results outside the new structure. Continue and discard only that out-of-range scoring data?")) return false; reconciled = reconcileProgrammeStructure({ programme: nextProgramme, shooters, targetResults, allowDestructiveReduction: true }); }
    setNumberOfPosts(reconciled.setup.numberOfPosts); setTargetsPerPost(reconciled.setup.targetsPerPost); setExpectedTargetsByPost(reconciled.setup.expectedTargetsByPost); setShooters(reconciled.shooters); setTargetResults(reconciled.targetResults); setProgrammeSnapshot(nextProgramme);
    setHasUserEditedSinceHydration(true);
    return true;
  }
  function attachProgramme(template: ScoreSheetProgramme) { return acceptProgrammeSnapshot(snapshotProgramme(template)); }

  async function resetProgrammeToTemplate() {
    if (!programmeSnapshot?.templateId || lifecycleReadOnly) return;
    if (programmeSnapshot.modified && !window.confirm("Reset this Score Sheet programme to its template? Your programme edits will be discarded.")) return;
    if (programmeSnapshot.family === "sporttrap_menu") { attachProgramme(sporttrapProgrammeTemplate()); return; }
    const originalScheme = compakSchemeNumberFromProgramme(programmeSnapshot); if (!originalScheme) return;
    const rows = originalScheme === compakSchemeId ? compakSchemeRows : await loadCompakSchemeRows(originalScheme, false);
    if (attachProgramme(compakProgrammeTemplate(originalScheme, rows))) { setCompakSchemeId(originalScheme); setCompakSchemeRows(rows); }
  }

  function updateSetupDraft(field: keyof SetupDraft, value: string) {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    setSetupApplyMessage("");
    setSetupDraft((current) => {
      const next = { ...current, [field]: value } as SetupDraft;
      const nextPostCount = field === "numberOfPosts" ? parsePositiveIntegerDraft(value, 1, 20) : parsePositiveIntegerDraft(current.numberOfPosts, 1, 20);
      const nextTargetsPerPost = field === "targetsPerPost" ? parsePositiveIntegerDraft(value, 1, 100) : parsePositiveIntegerDraft(current.targetsPerPost, 1, 100);
      if (nextPostCount && nextTargetsPerPost) {
        next.customTargetsByPost = current.customTargetsActive
          ? Array.from({ length: nextPostCount }, (_, index) => current.customTargetsByPost[index] || String(nextTargetsPerPost))
          : customTargetDraftValues(nextPostCount, nextTargetsPerPost, null);
      }
      return next;
    });
  }

  function updateCustomTargetDraft(postIndex: number, value: string) {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    setSetupApplyMessage("");
    setSetupDraft((current) => ({
      ...current,
      customTargetsByPost: Array.from({ length: parsePositiveIntegerDraft(current.numberOfPosts, 1, 20) || current.customTargetsByPost.length }, (_, index) =>
        index === postIndex ? value : current.customTargetsByPost[index] || current.targetsPerPost,
      ),
      customTargetsActive: true,
    }));
  }

  function setAllCustomTargetDrafts(value: number) {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    setSetupApplyMessage("");
    const count = parsePositiveIntegerDraft(setupDraft.numberOfPosts, 1, 20) || numberOfPosts;
    setSetupDraft((current) => ({
      ...current,
      customTargetsByPost: Array.from({ length: count }, () => String(value)),
      customTargetsActive: true,
    }));
  }

  function clearCustomTargetDrafts() {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    setSetupApplyMessage("");
    const count = parsePositiveIntegerDraft(setupDraft.numberOfPosts, 1, 20) || numberOfPosts;
    const fallback = parsePositiveIntegerDraft(setupDraft.targetsPerPost, 1, 100) || targetsPerPost;
    setSetupDraft((current) => ({
      ...current,
      customTargetsByPost: customTargetDraftValues(count, fallback, null),
      customTargetsActive: false,
    }));
  }

  function applySetupDraftChanges() {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    const nextPostCount = parsePositiveIntegerDraft(setupDraft.numberOfPosts, 1, 20);
    const nextTargetsPerPost = parsePositiveIntegerDraft(setupDraft.targetsPerPost, 1, 100);
    if (!nextPostCount || !nextTargetsPerPost) {
      setSetupApplyMessage(
        `Enter a complete valid setup before applying: 1–20 ${areaPluralLower} and 1–100 targets.`,
      );
      return;
    }
    if (!normalizedDraftCustomTargets.ok) {
      setSetupApplyMessage(`Every custom ${areaSingularLower} count must be a whole number from 1 to 100.`);
      return;
    }
    const nextExpectedTargetsByPost = normalizedDraftCustomTargets.counts;
    const nextTargetMax = nextExpectedTargetsByPost || nextTargetsPerPost;
    if (nextPostCount === numberOfPosts && nextTargetsPerPost === targetsPerPost && sameExpectedTargetsByPost(nextExpectedTargetsByPost, expectedTargetsByPost)) {
      setSetupApplyMessage("Setup is already applied.");
      return;
    }
    if (programmeSnapshot && !window.confirm("Apply a manual scoring setup and detach the current programme snapshot? The programme itself will not be changed.")) { setSetupApplyMessage("Setup changes were not applied; the attached programme and scoring setup are unchanged."); return; }

    const wouldTrim = setupReductionWouldTrimData({
      shooters,
      targetResults,
      nextPostCount,
      nextTargetsPerPost: nextTargetMax,
    });
    if (wouldTrim) {
      const details = setupTrimDetails({
        shooters,
        targetResults,
        nextPostCount,
        nextTargetsPerPost: nextTargetMax,
        postLabel: areaSingularLower,
      });
      if (!window.confirm(setupTrimWarning(details))) {
        setSetupApplyMessage("Setup changes were not applied; existing scoring data is unchanged.");
        return;
      }
    }

    setNumberOfPosts(nextPostCount);
    setTargetsPerPost(nextTargetsPerPost);
    setExpectedTargetsByPost(nextExpectedTargetsByPost);
    setShooters((current) =>
      resizeShootersForSetup(current, nextPostCount, nextTargetMax),
    );
    setTargetResults((current) =>
      trimTargetResults(current, nextPostCount, nextTargetMax),
    );
    setProgrammeSnapshot(null);
    setSetupApplyMessage(
      nextExpectedTargetsByPost
        ? `${areaSingular} setup applied: ${nextPostCount} custom counts, ${nextExpectedTargetsByPost.reduce((sum, count) => sum + count, 0)} targets per shooter.`
        : `${areaSingular} setup applied: ${nextPostCount} × ${nextTargetsPerPost}. Existing in-range scores were preserved.`,
    );
  }

  function updateShooterName(localId: string, name: string) {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    setShooters((current) =>
      current.map((shooter) =>
        shooter.localId === localId ? { ...shooter, name } : shooter,
      ),
    );
  }

  function formatShooterNameInList(localId: string) {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    setShooters((current) =>
      current.map((shooter) =>
        shooter.localId === localId
          ? { ...shooter, name: formatShooterName(shooter.name) }
          : shooter,
      ),
    );
  }

  function focusNextScoreField(scoreIndex: number) {
    const nextField = document.querySelector<HTMLInputElement>(
      `[data-score-index="${scoreIndex + 1}"]`,
    );
    nextField?.focus();
    nextField?.select();
  }

  function updateScore(localId: string, postIndex: number, value: string) {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    const postNumber = postIndex + 1;
    if (hasTargetResults(targetResults, localId, postNumber)) return;
    const score = value === "" ? 0 : clampScore(Number(value), getExpectedTargetsForPost(expectedTargetSetup, postNumber));
    setShooters((current) =>
      current.map((shooter) => {
        if (shooter.localId !== localId) return shooter;
        const scores = [...shooter.scores];
        scores[postIndex] = score;
        return { ...shooter, scores };
      }),
    );
  }

  function moveShooter(localId: string, direction: 1 | -1) {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    if (hasEnteredScores) {
      const confirmed = window.confirm(
        "Scores stay attached to each shooter, but this changes the display order and Compak shooter numbers. Continue?",
      );
      if (!confirmed) return;
    }
    setShooters((current) => {
      const index = current.findIndex((shooter) => shooter.localId === localId);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= current.length) return current;
      const next = [...current];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      return next;
    });
  }

  function addShooter(suggestion?: ShooterDirectorySuggestion) {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    const name = suggestion?.displayName || formatShooterName(newShooterName);
    if (!name) {
      setErr("Enter a shooter name before adding a new shooter.");
      return;
    }
    setErr("");
    setShooters((current) => [
      ...current,
      { localId: crypto.randomUUID(), name, scores: makeScores(numberOfPosts), linkedUserId: suggestion?.userId || null },
    ]);
    setNewShooterName("");
  }

  function removeShooter(localId: string) {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    const shooter = shooters.find((item) => item.localId === localId);
    if (!shooter) return;

    if (shooterHasRecordedData(shooter, targetResults)) {
      const shooterName = formatShooterName(shooter.name) || "this shooter";
      const confirmed = window.confirm(
        `Remove ${shooterName}? This will remove their recorded scores and target results from this score sheet. This cannot be undone.`,
      );
      if (!confirmed) return;
    }

    setShooters((current) =>
      current.filter((item) => item.localId !== localId),
    );
    setTargetResults((current) => {
      const next = { ...current };
      delete next[localId];
      return next;
    });
    setInputHistory((current) =>
      current.filter((item) => item.shooterId !== localId),
    );
    setPostComplete((current) =>
      current?.shooterId === localId ? null : current,
    );
  }

  function syncShooterPostScore(
    shooterId: string,
    postNumber: number,
    nextTargetResults: TargetResultMap,
  ) {
    setShooters((current) =>
      current.map((shooter) => {
        if (shooter.localId !== shooterId) return shooter;
        const scores = [...shooter.scores];
        scores[postNumber - 1] = scoreFromTargetResults(
          nextTargetResults,
          shooterId,
          postNumber,
        );
        return { ...shooter, scores };
      }),
    );
  }

  function setPostAndStartingShooter(postNumber: number) {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    setPostComplete(null);
    const safePost = Math.min(Math.max(postNumber, 1), numberOfPosts);
    setCurrentPost(safePost);
    if (isCompak) {
      const sequenceIndex = currentCompakProgram.findIndex(
        (sequence) => sequence.standNumber === safePost,
      );
      if (sequenceIndex >= 0) setCurrentCompakSequenceIndex(sequenceIndex);
      setCurrentCompakTargetInSequence(1);
      if (validShooters[0] && !currentShooterId) {
        setCurrentShooterId(validShooters[0].localId);
      }
      return;
    }
    const orderedShooters = orderedShootersForPost(validShooters, safePost);
    if (orderedShooters[0]) setCurrentShooterId(orderedShooters[0].localId);
    setCurrentTarget(1);
  }

  function goToAdjacentShooter(direction: 1 | -1) {
    setPostComplete(null);
    if (currentPostShooters.length === 0) return;
    const activeIndex =
      currentShooterOrderIndex >= 0 ? currentShooterOrderIndex : 0;
    const nextIndex =
      (activeIndex + direction + currentPostShooters.length) %
      currentPostShooters.length;
    setCurrentShooterId(currentPostShooters[nextIndex].localId);
    setCurrentCompakTargetInSequence(1);
    setCurrentTarget(1);
  }

  function advanceCompakLiveCursor(scoredSequence: CompakSequence) {
    if (!currentShooter || isCompakRoundComplete) return;
    if (currentCompakTargetInSequence < scoredSequence.targets.length) {
      setCurrentCompakTargetInSequence((value) => value + 1);
      return;
    }

    setCurrentCompakTargetInSequence(1);
    if (compakShootingMode === "Squad") {
      if (currentShooterOrderIndex < currentPostShooters.length - 1) {
        setCurrentShooterId(currentPostShooters[currentShooterOrderIndex + 1].localId);
        return;
      }
      if (currentCompakSequenceIndex >= currentCompakProgram.length - 1) {
        return;
      }
      setCurrentShooterId(currentPostShooters[0]?.localId || "");
      setCurrentCompakSequenceIndex((value) =>
        Math.min(value + 1, Math.max(currentCompakProgram.length - 1, 0)),
      );
      return;
    }

    // Inline mode is intentionally separate from Squad: every shooter uses the
    // same plate-1-first program, so the group completes the active sequence
    // before the cursor advances to the next sequence.
    if (currentShooterOrderIndex < currentPostShooters.length - 1) {
      setCurrentShooterId(currentPostShooters[currentShooterOrderIndex + 1].localId);
      return;
    }
    if (currentCompakSequenceIndex < currentCompakProgram.length - 1) {
      setCurrentShooterId(currentPostShooters[0]?.localId || "");
      setCurrentCompakSequenceIndex((value) => value + 1);
    }
  }

  function advanceLiveCursor() {
    if (isCompak) {
      if (currentCompakSequence) advanceCompakLiveCursor(currentCompakSequence);
      return;
    }
    if (currentShooterOrderIndex < 0) return;
    if (currentTarget < getExpectedTargetsForPost(expectedTargetSetup, currentPost)) {
      setCurrentTarget((value) => value + 1);
      return;
    }
    if (currentShooterOrderIndex < currentPostShooters.length - 1) {
      setCurrentShooterId(
        currentPostShooters[currentShooterOrderIndex + 1].localId,
      );
      setCurrentTarget(1);
      return;
    }
    if (currentPost < numberOfPosts) {
      const nextPost = currentPost + 1;
      setCurrentPost(nextPost);
      const nextPostShooters = orderedShootersForPost(validShooters, nextPost);
      if (nextPostShooters[0]) {
        setCurrentShooterId(nextPostShooters[0].localId);
      }
      setCurrentTarget(1);
    }
  }

  function toggleLiveMode() {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    setLiveMode((value) => {
      const nextValue = !value;
      setShowSetupDuringLive(false);
      setShowShootersDuringLive(false);
      setShowCompakSettingsDuringLive(false);
      setShowFullScoreTableDuringLive(false);
      setShowResultsSummaryDuringLive(false);
      setPostComplete(null);
      if (nextValue && validShooters.length > 0) {
        if (isCompak) {
          setCurrentShooterId(validShooters[0].localId);
          setCurrentCompakSequenceIndex(0);
          setCurrentCompakTargetInSequence(1);
        } else {
          const orderedShooters = orderedShootersForPost(
            validShooters,
            currentPost,
          );
          if (orderedShooters[0]) {
            setCurrentShooterId(orderedShooters[0].localId);
          }
        }
      }
      return nextValue;
    });
  }

  function markTarget(result: TargetResultValue) {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    if (!currentShooter || postComplete || (isCompak && isCompakRoundComplete)) return;
    const postNumber = activePostNumber;
    const targetNumber = activeTargetNumber;
    const previousResult =
      targetResults[currentShooterId]?.[postNumber]?.[targetNumber] || null;
    const nextTargetResults: TargetResultMap = {
      ...targetResults,
      [currentShooterId]: {
        ...(targetResults[currentShooterId] || {}),
        [postNumber]: {
          ...(targetResults[currentShooterId]?.[postNumber] || {}),
          [targetNumber]: result,
        },
      },
    };
    setTargetResults(nextTargetResults);
    syncShooterPostScore(currentShooterId, postNumber, nextTargetResults);
    setInputHistory((current) => [
      ...current,
      {
        shooterId: currentShooterId,
        postNumber,
        targetNumber,
        previousResult,
      },
    ]);

    const scoredTargetsAfterInput = Object.keys(
      nextTargetResults[currentShooterId]?.[postNumber] || {},
    ).length;
    if (scoredTargetsAfterInput >= getExpectedTargetsForPost(expectedTargetSetup, postNumber)) {
      setPostComplete({
        shooterId: currentShooterId,
        postNumber,
        sequenceIndex: currentCompakSequenceIndex,
      });
      return;
    }

    advanceLiveCursor();
  }

  function continueAfterPostComplete() {
    if (!postComplete) return;
    setPostComplete(null);
    if (isCompak) {
      const sequence = currentCompakProgram[postComplete.sequenceIndex] || currentCompakSequence;
      if (sequence) advanceCompakLiveCursor(sequence);
      return;
    }
    advanceLiveCursor();
  }

  function editCurrentPost() {
    if (postComplete) {
      setCurrentShooterId(postComplete.shooterId);
      setCurrentPost(postComplete.postNumber);
      setCurrentTarget(1);
      setPostComplete(null);
    }
    document
      .getElementById("current-target-progress")
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function isLegacyTotalOnlyPost(shooter: ShooterDraft, postNumber: number) {
    return postScoringMode(targetResults, shooter, postNumber) === "legacy_total_only";
  }

  function startDetailedScoring(shooterId: string, postNumber: number) {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    const shooter = shooters.find((item) => item.localId === shooterId);
    if (!shooter || !isLegacyTotalOnlyPost(shooter, postNumber)) return;
    const confirmed = window.confirm(
      "Starting detailed scoring will replace the saved post total with scores calculated from individual target results. The existing total cannot be converted into exact hit/miss positions.",
    );
    if (!confirmed) return;
    setShooters((current) =>
      current.map((item) => {
        if (item.localId !== shooterId) return item;
        const scores = [...item.scores];
        scores[postNumber - 1] = 0;
        return { ...item, scores };
      }),
    );
    setPostComplete(null);
    setCurrentShooterId(shooterId);
    setCurrentPost(postNumber);
    setCurrentTarget(1);
  }

  function cycleScorecardTarget(
    shooterId: string,
    postNumber: number,
    targetNumber: number,
  ) {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    const shooter = shooters.find((item) => item.localId === shooterId);
    if (shooter && !canToggleTargetResult(targetResults, shooter, postNumber)) return;
    const previousResult = targetResults[shooterId]?.[postNumber]?.[targetNumber] || null;
    const nextTargetResults = toggleTargetResult(targetResults, shooterId, postNumber, targetNumber);
    setPostComplete(null);
    setTargetResults(nextTargetResults);
    syncShooterPostScore(shooterId, postNumber, nextTargetResults);
    setInputHistory((current) => [
      ...current,
      { shooterId, postNumber, targetNumber, previousResult },
    ]);
    setCurrentShooterId(shooterId);
    setCurrentPost(postNumber);
    setCurrentTarget(targetNumber);
  }

  function correctTarget(
    shooterId: string,
    postNumber: number,
    targetNumber: number,
  ) {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    setPostComplete(null);
    setCurrentShooterId(shooterId);
    if (isCompak) {
      const shooterOrder =
        validShooters.findIndex((shooter) => shooter.localId === shooterId) + 1;
      const program = buildCompakRoundProgram(
        compakSchemeId,
        compakShootingMode === "Squad"
          ? compakStartPlateForOrderNumber(shooterOrder, compakRotationMode)
          : 1,
        compakSchemeRows,
      );
      const sequenceIndex = program.findIndex(
        (sequence) =>
          sequence.standNumber === postNumber &&
          sequence.targets.some((target) => target.targetNumber === targetNumber),
      );
      if (sequenceIndex >= 0) {
        const targetIndex = program[sequenceIndex].targets.findIndex(
          (target) => target.targetNumber === targetNumber,
        );
        setCurrentCompakSequenceIndex(sequenceIndex);
        setCurrentCompakTargetInSequence(targetIndex + 1);
      }
    }
    setCurrentPost(postNumber);
    setCurrentTarget(targetNumber);
  }

  function undoLastInput() {
    if (lifecycleReadOnly) return;
    setHasUserEditedSinceHydration(true);
    const lastInput = inputHistory[inputHistory.length - 1];
    if (!lastInput) return;
    if (!validShooters.some((shooter) => shooter.localId === lastInput.shooterId)) {
      setInputHistory((current) => current.slice(0, -1));
      return;
    }
    const nextTargetResults: TargetResultMap = {
      ...targetResults,
      [lastInput.shooterId]: { ...(targetResults[lastInput.shooterId] || {}) },
    };
    nextTargetResults[lastInput.shooterId][lastInput.postNumber] = {
      ...(nextTargetResults[lastInput.shooterId][lastInput.postNumber] || {}),
    };
    if (lastInput.previousResult)
      nextTargetResults[lastInput.shooterId][lastInput.postNumber][
        lastInput.targetNumber
      ] = lastInput.previousResult;
    else
      delete nextTargetResults[lastInput.shooterId][lastInput.postNumber][
        lastInput.targetNumber
      ];
    if (
      Object.keys(nextTargetResults[lastInput.shooterId][lastInput.postNumber])
        .length === 0
    )
      delete nextTargetResults[lastInput.shooterId][lastInput.postNumber];
    if (Object.keys(nextTargetResults[lastInput.shooterId]).length === 0)
      delete nextTargetResults[lastInput.shooterId];
    setTargetResults(nextTargetResults);
    syncShooterPostScore(
      lastInput.shooterId,
      lastInput.postNumber,
      nextTargetResults,
    );
    setInputHistory((current) => current.slice(0, -1));
    correctTarget(
      lastInput.shooterId,
      lastInput.postNumber,
      lastInput.targetNumber,
    );
  }

  function buildResultsShareText() {
    const headerParts = [title.trim() || `${discipline || "Training"} training`];
    const cleanLocation = location.trim();
    if (cleanLocation) headerParts.push(cleanLocation);
    if (sessionDate) headerParts.push(formatTitleDate(sessionDate));

    const lines = [headerParts.join(" – ")];
    if (discipline) {
      lines.push(isCompak ? `${discipline} · Scheme ${compakSchemeId} · Mode: ${compakShootingMode}` : discipline);
    }
    lines.push("");
    rankedShooters.forEach((shooter, index) => {
      lines.push(`${index + 1}. ${shooter.displayName} – ${shooter.totalScore}/${sheetTotalTargets}`);
    });

    if (rankedShooters.length > 0 && numberOfPosts <= 10 && rankedShooters.length <= 12) {
      lines.push("", `${areaSingular} breakdown:`);
      rankedShooters.forEach((shooter) => {
        const breakdown = postNumbers
          .map((post, index) => `${resultPostLabels[index]} ${displayedPostScore(shooter, index, targetResults)}`)
          .join(", ");
        lines.push(`${shooter.displayName}: ${breakdown} = ${shooter.totalScore}/${sheetTotalTargets}`);
      });
    }

    return lines.join("\n");
  }

  async function copyResults() {
    const text = buildResultsShareText();
    if (!text.trim()) return;
    setCopyMessage("");
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = text;
        textArea.style.position = "fixed";
        textArea.style.left = "-9999px";
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }
      setCopyMessage("Results copied.");
    } catch {
      setCopyMessage("Could not copy results. Select and copy from the summary instead.");
    }
  }

  function validate() {
    const namedShooters = shooters.filter((shooter) =>
      formatShooterName(shooter.name),
    );
    if (!title.trim()) return `Add a ${isCompetition ? "competition event" : "training"} name.`;
    if (!sessionDate) return "Choose a date.";
    if (!discipline) return "Choose a discipline.";
    if (numberOfPosts < 1) return `Add at least one ${areaSingularLower}.`;
    if (targetsPerPost < 1) return `Targets per ${areaSingularLower} must be at least 1.`;
    if (programmeSnapshot && !programmeSetupMatches(programmeSnapshot, { numberOfPosts, targetsPerPost, expectedTargetsByPost })) return "The programme and scoring setup do not match. Reapply or edit the programme before saving.";
    if (namedShooters.length === 0) return "Add at least one shooter.";
    for (const shooter of namedShooters) {
      for (
        let postIndex = 0;
        postIndex < shooter.scores.length;
        postIndex += 1
      ) {
        if (
          displayedPostScore(shooter, postIndex, targetResults) > expectedTargetsPerPost[postIndex]
        ) {
          return `${formatShooterName(shooter.name)} has a score above the expected target count for a ${areaSingularLower}.`;
        }
      }
    }
    return "";
  }

  async function save(options: { navigate?: boolean; reload?: boolean; automaticRetry?: boolean } = {}) {
    if (syncInFlight.current || readInFlight.current || loadFailure || saving || loading) return null;
    if (localSaveStatus === "conflict") {
      setErr("Review the conflict before syncing.");
      return null;
    }
    syncInFlight.current = true;
    try {
      return await persistSheet(options);
    } catch {
      setSaving(false);
      setHasUnsyncedLocalDraft(true);
      setLocalSaveStatus(previous => previous === "local_save_failed" ? previous : "sync_failed");
      setErr("Save interrupted. Keep this sheet open and check the saved result before retrying.");
      return null;
    } finally {
      syncInFlight.current = false;
    }
  }

  async function persistSheet(options: { navigate?: boolean; reload?: boolean; automaticRetry?: boolean }) {
    if (lifecycleReadOnly) { setErr("Reopen this finalized result before making or saving changes."); return null; }
    const shouldNavigate = options.navigate ?? true;
    const shouldReload = options.reload ?? true;
    const isAutomaticRetry = options.automaticRetry ?? false;
    setErr("");
    setSavedMessage("");
    if (syncBlockedByRecovery(Boolean(recoveryPrompt), recoveryAutosavePaused)) {
      setErr("Choose Restore local draft or Keep server version before syncing.");
      return null;
    }
    if (isCompetition ? sessionType !== "competition" : !canSaveTrainingScoreSheet(sessionType)) {
      setErr(`This ${areaLabel} Score Sheet cannot edit a different score-sheet type.`);
      return null;
    }
    const validationError = validate();
    if (validationError) {
      setErr(validationError);
      return null;
    }

    const localDraftSaved = writeLocalDraft(false);
    if (!localDraftSaved) {
      setErr("This device could not save the local draft. Keep this score sheet open and retry before leaving the page.");
      setSavedMessage("The server was not changed because the local recovery copy could not be stored.");
      return null;
    }
    if (localOnly || (typeof navigator !== "undefined" && !navigator.onLine)) {
      setIsOnline(false);
      if (localDraftSaved) {
        setLocalSaveStatus("offline");
        setSavedMessage("Offline mode — changes are saved on this device and waiting to sync.");
      } else {
        setSavedMessage("Local save failed. Keep this score sheet open and retry; the server was not changed.");
      }
      return null;
    }
    setLocalSaveStatus("syncing");
    setSaving(true);

    function failLocal(error?: unknown) {
      const errorMessage = error instanceof Error ? error.message : (error && typeof error === "object" && "message" in error ? String(error.message) : "");
      const conflict = scoreSheetSyncFailureIsConflict({ errorMessage });
      if (conflict) {
        setErr("The server state changed and this local work was not uploaded. Reload and review both versions before deciding what to keep.");
        setSavedMessage("Sync conflict — your local scoring data remains saved on this device.");
        setLocalSaveStatus("conflict");
      } else {
        if (!isAutomaticRetry) setErr(userFacingSaveError(error));
        setSavedMessage("Could not sync right now. Your data is saved locally; you can keep scoring and retry sync.");
        setLocalSaveStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "sync_failed");
      }
      setHasUnsyncedLocalDraft(true);
      setSaving(false);
      return null;
    }

    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError) return failLocal(userError);
    if (!userData.user) {
      setLocalSaveStatus("sync_failed");
      setHasUnsyncedLocalDraft(true);
      setSaving(false);
      router.push("/login");
      return null;
    }
    if (userData.user.id !== owner) {
      setErr("Account changed. Sign in with the original account to sync this draft.");
      setLocalSaveStatus("sync_failed");
      setSaving(false);
      return null;
    }

    const previousDraftSheetId = currentDraftSheetId;
    const sheetPayload = {
      title: title.trim(),
      session_date: sessionDate,
      location: location.trim() || null,
      discipline,
      session_type: sessionType,
      number_of_posts: numberOfPosts,
      targets_per_post: targetsPerPost,
      total_targets: sheetTotalTargets,
      expected_targets_by_post: expectedTargetsByPost,
      compak_scheme_id: programmeFamily === "compak_menu" ? String(authoritativeCompakSchemeId) : null,
      compak_shooting_mode: isCompak ? compakShootingMode : null,
      compak_rotation_mode: isCompak ? compakRotationMode : null,
      programme_snapshot: programmeSnapshot,
    };

    const existingSheetId = effectiveSheetId;
    const shouldCleanupExistingChildren = Boolean(existingSheetId);
    const isCreatingSheet = !existingSheetId;
    const { data: savedSheet, error: sheetError } = existingSheetId
      ? await supabase
          .from("training_score_sheets")
          .update(sheetPayload)
          .eq("id", existingSheetId)
          .eq("updated_at", lastKnownServerUpdatedAt || "")
          .in("session_type", isCompetition ? ["competition"] : ["training", "shared_training"])
          .select("id,updated_at")
          .maybeSingle<{ id: string; updated_at: string | null }>()
      : await supabase
          .from("training_score_sheets")
          .insert({ ...sheetPayload, owner_user_id: userData.user.id })
          .select("id,updated_at")
          .single<{ id: string; updated_at: string | null }>();

    if (!sheetError && existingSheetId && !savedSheet) {
      setErr("This score sheet has changed on another device. Reload and review the newer saved version before syncing your local changes.");
      setSavedMessage("Sync conflict — your local scoring data is still saved on this device.");
      setLocalSaveStatus("conflict");
      setHasUnsyncedLocalDraft(true);
      setSaving(false);
      return null;
    }
    if (sheetError || !savedSheet) return failLocal(sheetError);

    setPersistedSheetId(savedSheet.id);
    setLastKnownServerUpdatedAt(savedSheet.updated_at);
    const checkpointSaved = latestDraft.current.writeLocalDraft(false, savedSheet.id, savedSheet.updated_at);
    if (typeof window !== "undefined" && previousDraftSheetId.startsWith("new:")) {
      window.localStorage.setItem(
        draftWriteKey(window.localStorage, kind, previousDraftSheetId, owner),
        JSON.stringify({
          ...latestDraft.current.buildLocalDraft(false, previousDraftSheetId, savedSheet.updated_at),
          scoreSheetId: savedSheet.id,
        }),
      );
    }

    if (!checkpointSaved) {
      setSaving(false);
      setErr("Local save failed. Keep this sheet open and retry before leaving.");
      return null;
    }

    const namedShooters = shooters
      .map((shooter) => ({
        ...shooter,
        displayName: formatShooterName(shooter.name),
      }))
      .filter((shooter) => shooter.displayName);
    const shooterRows = namedShooters.map((shooter, index) => ({
      id: shooter.localId,
      score_sheet_id: savedSheet.id,
      shooter_name: shooter.displayName,
      display_order: index + 1,
      total_score: totalFor(shooter, targetResults),
      linked_user_id: shooter.linkedUserId,
    }));

    const { error: shooterError } = await supabase
      .from("training_score_sheet_shooters")
      .upsert(shooterRows, { onConflict: "id" });

    if (shooterError) {
      return failLocal(shooterError);
    }

    const scoreRows = namedShooters.flatMap((shooter) =>
      shooter.scores.map((score, scoreIndex) => ({
        score_sheet_id: savedSheet.id,
        shooter_id: shooter.localId,
        post_number: scoreIndex + 1,
        score: clampScore(
          displayedPostScore(shooter, scoreIndex, targetResults),
          expectedTargetsPerPost[scoreIndex],
        ),
        max_score: expectedTargetsPerPost[scoreIndex],
      })),
    );

    const { error: scoresError } = await supabase
      .from("training_score_sheet_scores")
      .upsert(scoreRows, { onConflict: "score_sheet_id,shooter_id,post_number" });
    if (scoresError) {
      return failLocal(scoresError);
    }

    const targetRows = namedShooters.flatMap((shooter) =>
      Object.entries(targetResults[shooter.localId] || {}).flatMap(
        ([postKey, targets]) =>
          Object.entries(targets).map(([targetKey, result]) => ({
            score_sheet_id: savedSheet.id,
            shooter_id: shooter.localId,
            post_number: Number(postKey),
            target_number: Number(targetKey),
            result,
          })),
      ),
    );

    if (targetRows.length > 0) {
      const { error: targetError } = await supabase
        .from("training_score_sheet_target_results")
        .upsert(targetRows, {
          onConflict: "score_sheet_id,shooter_id,post_number,target_number",
        });
      if (targetError) {
        return failLocal(targetError);
      }
    }

    if (shouldCleanupExistingChildren) {
      const keptShooterIds = namedShooters.map((shooter) => shooter.localId);
      const removedShooterDelete = supabase
        .from("training_score_sheet_shooters")
        .delete()
        .eq("score_sheet_id", savedSheet.id);
      const { error: shooterDeleteError } = keptShooterIds.length > 0
        ? await removedShooterDelete.not("id", "in", `(${keptShooterIds.join(",")})`)
        : await removedShooterDelete;
      if (shooterDeleteError) {
        return failLocal(shooterDeleteError);
      }

      const { error: oldScoreDeleteError } = await supabase
        .from("training_score_sheet_scores")
        .delete()
        .eq("score_sheet_id", savedSheet.id)
        .gt("post_number", numberOfPosts);
      const { error: oldTargetPostDeleteError } = await supabase
        .from("training_score_sheet_target_results")
        .delete()
        .eq("score_sheet_id", savedSheet.id)
        .gt("post_number", numberOfPosts);
      if (oldScoreDeleteError || oldTargetPostDeleteError) {
        return failLocal(oldScoreDeleteError || oldTargetPostDeleteError);
      }

      const currentTargetKeys = new Set(
        targetRows.map(
          (row) =>
            `${row.shooter_id}:${row.post_number}:${row.target_number}`,
        ),
      );
      const { data: existingTargetRows, error: existingTargetError } = await supabase
        .from("training_score_sheet_target_results")
        .select("id,shooter_id,post_number,target_number")
        .eq("score_sheet_id", savedSheet.id)
        .returns<Array<{ id: string; shooter_id: string; post_number: number; target_number: number }>>();
      if (existingTargetError) {
        return failLocal(existingTargetError);
      }
      const staleTargetIds = targetResultIdsToDelete(existingTargetRows || [], keptShooterIds, currentTargetKeys, expectedTargetSetup);
      if (staleTargetIds.length > 0) {
        const { error: staleTargetDeleteError } = await supabase
          .from("training_score_sheet_target_results")
          .delete()
          .in("id", staleTargetIds);
        if (staleTargetDeleteError) {
          return failLocal(staleTargetDeleteError);
        }
      }
    }

    setSaving(false);
    if (latestDraft.current.editVersion !== editVersion) {
      const savedLocally = latestDraft.current.writeLocalDraft(false, savedSheet.id, savedSheet.updated_at);
      setSavedMessage(savedLocally
        ? "Earlier scores synced. Newer changes are saved on this device. Sync again before leaving."
        : "Newer changes could not be saved on this device. Keep the sheet open and retry.");
      return null;
    }
    setShooters((current) =>
      current.map((shooter) => ({
        ...shooter,
        name: formatShooterName(shooter.name),
      })),
    );

    if (typeof window !== "undefined") {
      if (isNew && newLocalDraftIdRef.current) {
        const pointer = newDraftPointer(kind, owner);
        if (window.localStorage.getItem(pointer) === newLocalDraftIdRef.current) window.localStorage.removeItem(pointer);
        removeOwnedDraft(window.localStorage, kind, `new:${newLocalDraftIdRef.current}`, owner);
      }
    }
    writeLocalDraft(true, savedSheet.id, savedSheet.updated_at);
    cleanupOldSyncedDrafts(owner);
    if (!isCompetition) void recordAnalyticsEvent(supabase, isCreatingSheet ? "training_score_sheet_created" : "training_score_sheet_saved", { route: "/training-score-sheets/[id]", feature: "training_score_sheet", discipline, sessionId: savedSheet.id, metadata: { targetCount: sheetTotalTargets } });
    setHasUserEditedSinceHydration(false);
    setUsingOfflineSnapshot(false);
    setSavedMessage(`${areaLabel} Score Sheet saved.`);
    if (isNew && shouldNavigate) router.replace(`${routeBase}/${savedSheet.id}`);
    else if (shouldReload) setSavedMessage(`${areaLabel} Score Sheet saved.`);
    return savedSheet.id;
  }

  const reviewCoverage = competitionCoverage(validShooters.map((shooter) => shooter.localId), sheetTotalTargets, targetResults);
  const programmeFinalizationError = programmeSnapshot && !validateProgramme(programmeSnapshot).valid ? "Complete every programme presentation and machine assignment before finalizing." : null;
  const finalizationBlockReason = programmeFinalizationError || competitionFinalizeBlockReason({ online: isOnline, hasUnsyncedLocalDraft, localSaveStatus, recoveryPrompt: Boolean(recoveryPrompt), recoveryAutosavePaused, saving, lastKnownServerUpdatedAt, shooterCount: validShooters.length });

  async function finalizeCompetition() {
    if (!isCompetition || !effectiveSheetId || !lastKnownServerUpdatedAt) return;
    if (localOnly || !isOnline || !navigator.onLine) {
      setIsOnline(false);
      setErr("Connect to the internet and sync this score sheet before finalizing.");
      return;
    }
    const blocked = competitionFinalizeBlockReason({ online: isOnline, hasUnsyncedLocalDraft, localSaveStatus, recoveryPrompt: Boolean(recoveryPrompt), recoveryAutosavePaused, saving, lastKnownServerUpdatedAt, shooterCount: validShooters.length });
    if (blocked) { setErr(blocked); return; }
    setSaving(true); setErr("");
    const { data, error } = await supabase.rpc("finalize_competition_score_sheet", { p_score_sheet_id: effectiveSheetId, p_expected_updated_at: lastKnownServerUpdatedAt, p_allow_incomplete: allowIncompleteFinalization });
    const row = Array.isArray(data) ? data[0] : data;
    if (error || !row) { const message = error?.message || "Could not finalize this result."; setErr(message.includes("revision conflict") ? "This score sheet changed on another device. Reload and review it before finalizing." : message.includes("incomplete target coverage") ? "Some targets are still unscored. Explicitly accept incomplete targets to finalize." : message); setSaving(false); return; }
    setCompetitionStatus("finalized"); setCompetitionFinalizedAt(row.competition_finalized_at); setCompetitionFinalizedWithIncomplete(row.competition_finalized_with_incomplete); setCompetitionFinalizedUnscoredTargets(row.competition_finalized_unscored_targets); setLastKnownServerUpdatedAt(row.updated_at); setHasUnsyncedLocalDraft(false); setHasUserEditedSinceHydration(false); setLocalSaveStatus("synced"); setLiveMode(false); setServerSnapshotPending(true); setShowFinalizationReview(false); setAllowIncompleteFinalization(false); setSavedMessage("Competition result finalized and locked read-only."); setSaving(false);
  }

  async function reopenCompetition() {
    if (!isCompetition || !effectiveSheetId || !lastKnownServerUpdatedAt) return;
    if (localOnly || !isOnline || !navigator.onLine) {
      setIsOnline(false);
      setErr("Reopening is server-authoritative and requires an internet connection.");
      return;
    }
    if (!window.confirm("Reopen this result for correction? The result will become editable again and this correction will be recorded.")) return;
    setSaving(true); setErr("");
    const { data, error } = await supabase.rpc("reopen_competition_score_sheet", { p_score_sheet_id: effectiveSheetId, p_expected_updated_at: lastKnownServerUpdatedAt });
    const row = Array.isArray(data) ? data[0] : data;
    if (error || !row) { setErr(error?.message?.includes("revision conflict") ? "This result changed on another device. Reload before reopening it." : (error?.message || "Could not reopen this result.")); setSaving(false); return; }
    setCompetitionStatus("live"); setCompetitionReopenedAt(row.competition_reopened_at); setCompetitionReopenCount(row.competition_reopen_count); setLastKnownServerUpdatedAt(row.updated_at); setHasUnsyncedLocalDraft(Boolean(recoveryPrompt)); setHasUserEditedSinceHydration(false); setLocalSaveStatus(recoveryPrompt ? (isOnline ? "saved_local" : "offline") : "synced"); if (!recoveryPrompt) setServerSnapshotPending(true); setSavedMessage(recoveryPrompt ? "Result reopened. Choose whether to restore the preserved local draft or keep the server version." : "Result reopened for correction."); setSaving(false);
  }

  async function deleteTrainingScoreSheet() {
    if (localOnly) { setErr("Reconnect before deleting a score sheet."); return; }
    if (lifecycleReadOnly) { setErr("Reopen this finalized result before deleting it."); return; }
    const sheetToDelete = effectiveSheetId;
    if (!sheetToDelete) return;
    const confirmed = window.confirm(deleteScoreSheetConfirmation(kind));
    if (!confirmed) return;

    setErr("");
    setSavedMessage("");
    setSaving(true);

    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError) {
      setErr(userFacingDeleteError(userError));
      setSaving(false);
      return;
    }
    if (!userData.user) {
      setSaving(false);
      router.push("/login");
      return;
    }

    if (userData.user.id !== owner) { setSaving(false); return; }
    const { data: deletedSheet, error: deleteError } = await supabase
      .from("training_score_sheets")
      .delete()
      .eq("id", sheetToDelete)
      .in("session_type", isCompetition ? ["competition"] : ["training", "shared_training"])
      .eq("owner_user_id", userData.user.id)
      .select("id")
      .maybeSingle<{ id: string }>();

    if (deleteError || !deletedSheet) {
      setErr(userFacingDeleteError(deleteError, `Could not delete this ${areaLabel} Score Sheet right now. Try again when online.`));
      setSaving(false);
      return;
    }

    removeOwnedDraft(window.localStorage, kind, sheetToDelete, owner);
    if (sheetId !== sheetToDelete) removeOwnedDraft(window.localStorage, kind, sheetId, owner);
    setPersistedSheetId("");
    setSaving(false);
    router.push("/dashboard");
  }

  async function createCopiedRound(changeDiscipline: boolean) {
    if (localOnly) { setErr("Reconnect before copying a round."); return; }
    setErr("");
    setSavedMessage("");
    const savedCurrentId = await save({ navigate: false, reload: false });
    if (!savedCurrentId) return;

    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError) {
      setErr(userFacingSaveError(userError));
      return;
    }
    if (!userData.user) {
      router.push("/login");
      return;
    }

    const nextDiscipline = changeDiscipline ? "Sporting" : discipline;
    const nextIsCompak = usesCompakScoreSheetEngine(nextDiscipline);
    const fallbackTitle = generateTrainingScoreSheetTitle(
      nextDiscipline,
      location,
      sessionDate,
    );
    const nextTitle = changeDiscipline
      ? `${fallbackTitle} – Round 2`
      : nextRoundTitle(title.trim(), fallbackTitle);
    const nextPostCount = nextIsCompak ? COMPAK_DEFAULT_STANDS : numberOfPosts;
    const nextTargetsPerPost = nextIsCompak
      ? COMPAK_TARGETS_PER_STAND
      : targetsPerPost;

    const { data: newSheet, error: sheetError } = await supabase
      .from("training_score_sheets")
      .insert({
        owner_user_id: userData.user.id,
        title: nextTitle,
        session_date: sessionDate,
        location: location.trim() || null,
        discipline: nextDiscipline,
        session_type: sessionType,
        number_of_posts: nextPostCount,
        targets_per_post: nextTargetsPerPost,
        total_targets: nextPostCount * nextTargetsPerPost,
        expected_targets_by_post: null,
        compak_scheme_id: nextIsCompak ? String(compakSchemeId) : null,
        compak_shooting_mode: nextIsCompak ? compakShootingMode : null,
        compak_rotation_mode: nextIsCompak ? compakRotationMode : null,
      })
      .select("id")
      .single<{ id: string }>();

    if (sheetError || !newSheet) {
      setErr(userFacingSaveError(sheetError, "Could not create the next round right now. Try again when online."));
      return;
    }

    const namedShooters = validShooters.map((shooter, index) => ({
      id: crypto.randomUUID(),
      score_sheet_id: newSheet.id,
      shooter_name: shooter.displayName,
      display_order: index + 1,
      total_score: 0,
      linked_user_id: shooter.linkedUserId,
    }));

    if (namedShooters.length > 0) {
      const { error: shooterError } = await supabase
        .from("training_score_sheet_shooters")
        .insert(namedShooters);
      if (shooterError) {
        setErr(userFacingSaveError(shooterError));
        return;
      }

      const scoreRows = namedShooters.flatMap((shooter) =>
        Array.from({ length: nextPostCount }, (_, index) => ({
          score_sheet_id: newSheet.id,
          shooter_id: shooter.id,
          post_number: index + 1,
          score: 0,
          max_score: nextTargetsPerPost,
        })),
      );
      const { error: scoresError } = await supabase
        .from("training_score_sheet_scores")
        .insert(scoreRows);
      if (scoresError) {
        setErr(userFacingSaveError(scoresError));
        return;
      }
    }

    router.push(`${routeBase}/${newSheet.id}`);
  }

  useEffect(() => {
    if (!showFinalizationReview) return;
    finalizationDialogRef.current?.focus();
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) setShowFinalizationReview(false);
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [showFinalizationReview, saving]);

  if (loading) {
    return (
      <main>
        <div className="card">Loading {areaLabelLower} score sheet...</div>
      </main>
    );
  }

  if (loadFailure) {
    return (
      <main>
        <div className="card">
          <h2>{areaLabel} Score Sheet</h2>
          <p role="alert">{loadFailure}</p>
          <button type="button" onClick={() => isNew && !effectiveSheetId ? openNewDraft() : void loadScoreSheet()}>
            Retry loading
          </button>
        </div>
      </main>
    );
  }

  return (
    <main>
      <div className="card trainingScoreSheetCard">
        <div className="sectionHeader">
          <div>
            <p className="eyebrow">{areaLabel} Score Sheet</p>
            <h2>{isNew ? `New ${areaLabel} Score Sheet` : title}</h2>
            <p className="small muted">
              {isCompak
                ? `Compak Sporting ${areaLabelLower} setup with shooter order and target-by-target scoring.`
                : "Fast post-by-post scoring for one organizer and multiple shooters."}
            </p>
          </div>
          <div className="scoreSheetStatusBadges">
            <span className="badge badgeGreen">
              {sessionTypeLabel(sessionType)}
            </span>
            {isCompetition && <span className={`badge ${lifecycleReadOnly ? "badgeGold" : "badgeGreen"}`}>{lifecycleReadOnly ? (competitionReopenCount > 0 ? "Finalized after correction" : "Finalized") : "Live"}</span>}

          </div>
        </div>

        <div className={`scoreSheetSyncBanner syncStatus-${syncStatusTone}`} role="status" aria-live="polite">
          <strong>{syncStatusMessage}</strong>
          {localSaveStatus === "conflict" && !recoveryPrompt && <button type="button" className="secondary smallButton" onClick={reviewSyncConflict} disabled={saving || loading}>
            Review conflict
          </button>}
          {canRetryConnection && <button type="button" className="secondary smallButton" onClick={retryScoreSheetConnection} disabled={saving}>
            {localSaveStatus === "local_save_failed" ? "Retry local save" : syncActionLabel(localSaveStatus)}
          </button>}
        </div>


        {isCompetition && lifecycleReadOnly && <div className="subcard" role="status"><strong>Finalized</strong><p className="small muted">This authoritative result is read-only{competitionFinalizedAt ? ` since ${new Date(competitionFinalizedAt).toLocaleString()}` : ""}. Reopen it explicitly before correcting or deleting it.</p>{competitionFinalizedWithIncomplete && <p className="small"><strong>Finalized incomplete:</strong> {competitionFinalizedUnscoredTargets} targets remained unscored.</p>}{competitionReopenCount > 0 && <p className="small">Corrected/reopened {competitionReopenCount} {competitionReopenCount === 1 ? "time" : "times"}.</p>}{!isOnline && <p className="small"><strong>Connect to the internet to reopen this result.</strong></p>}<div className="btns"><Link className="button" href={`/competition-score-sheets/${effectiveSheetId}/result`}>View final result</Link><button type="button" onClick={reopenCompetition} disabled={saving || !isOnline} title={!isOnline ? "Reopening requires an internet connection" : undefined}>Reopen for correction</button></div></div>}
        {isCompetition && !lifecycleReadOnly && competitionReopenCount > 0 && <p className="badge badgeGold">Reopened for correction · {competitionReopenCount} {competitionReopenCount === 1 ? "reopen" : "reopens"}{competitionReopenedAt ? ` · ${new Date(competitionReopenedAt).toLocaleString()}` : ""}</p>}

        {!liveMode && !isCompetition && (
          <>
            <details className="subcard quickStartCard">
              <summary>
                <span>Preset setup</span>
                <span className="small muted">Quick start</span>
              </summary>
              <ol className="quickStartList">
                {TRAINING_SCORE_SHEET_QUICK_START_STEPS.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </details>
          </>
        )}
        {recoveryPrompt && (
          <div className="recoveryPromptCard" role="alert">
            <div>
              <strong>{usingOfflineSnapshot ? "Could not load all server scores" : recoveryPrompt.serverIsNewer ? "Conflict: newer server work found" : "Unsynced local scoring data found. Restore it?"}</strong>
              <p className="small muted">
                Local draft saved {new Date(recoveryPrompt.draft.updatedAt).toLocaleString()}.
                {usingOfflineSnapshot
                  ? " Showing your local copy for review only. Reload the server version to compare scores."
                  : !effectiveSheetId ? " Restore it to continue scoring."
                  : recoveryPrompt.serverIsNewer
                  ? " The saved server copy changed after this local draft was started. Local work is preserved and cannot overwrite it automatically."
                  : " Local draft appears newer than the server copy."}
              </p>
            </div>
            {lifecycleReadOnly && !usingOfflineSnapshot ? <p className="small"><strong>This server result is finalized.</strong> The local draft is preserved, but cannot sync until you explicitly reopen for correction.</p> : reviewingConflictDraft ? <div className="btns compactLiveTools">
              <button type="button" className="secondary smallButton" onClick={() => void loadScoreSheet()} disabled={loading}>
                Reload server version
              </button>
            </div> : <div className="btns compactLiveTools">
              <button type="button" onClick={restoreRecoveryDraft}>
                {recoveryPrompt.serverIsNewer ? "Review local draft" : "Restore local draft"}
              </button>
              <button type="button" className="secondary smallButton" onClick={keepServerVersion}>
                {!effectiveSheetId ? "Discard local draft" : "Keep server version"}
              </button>
            </div>}
          </div>
        )}

        {resultsSummaryOpen && (
          <section className="subcard resultsSummaryCard" aria-labelledby="training-results-heading">
          <div className="sectionHeader compactSectionHeader">
            <div>
              <p className="eyebrow">Results</p>
              <h3 id="training-results-heading">Summary</h3>
              <p className="small muted">Running scores and remaining targets for every shooter.</p>
            </div>
            <div className="resultsSummaryActions">
              {!isCompetition && <button
                type="button"
                className="secondary smallButton"
                onClick={copyResults}
                disabled={rankedShooters.length === 0}
              >
                Copy results
              </button>}
              {copyMessage && <span className="small muted" role="status">{copyMessage}</span>}
            </div>
          </div>

          <div className="resultsSummaryMeta" aria-label={`${areaLabel} result details`}>
            <div><span>Title</span><strong>{title || `${areaLabel} Score Sheet`}</strong></div>
            <div><span>Date</span><strong>{formatTitleDate(sessionDate)}</strong></div>
            {location.trim() && <div><span>Location</span><strong>{location.trim()}</strong></div>}
            <div><span>Discipline</span><strong>{discipline}</strong></div>
            {isCompak && <div><span>Compak scheme</span><strong>Scheme {compakSchemeId} · {getCompakSchemeType(compakSchemeId)}</strong></div>}
            {isCompak && <div><span>Compak mode</span><strong>{compakShootingMode}</strong></div>}
            <div><span>Session type</span><strong>{sessionTypeLabel(sessionType)}</strong></div>
            <div><span>Shooters</span><strong>{validShooters.length}</strong></div>
            <div><span>Targets / shooter</span><strong>{sheetTotalTargets}</strong></div>
          </div>

          <div className="resultsTablesGrid">
            <div className="resultsTableBlock">
              <h4>Ranking</h4>
              <div className="scoreSheetScroller compactScoreScroller desktopResultsTable" role="region" aria-label={`${areaLabel} running scores`}>
                <table className="resultsSummaryTable rankingTable">
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>Shooter</th>
                      <th>Total</th>
                      <th>%</th>
                      {hasMissCounts && <th>Misses</th>}
                      <th>Remaining</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rankedShooters.length === 0 ? (
                      <tr>
                        <td colSpan={hasMissCounts ? 5 : 4} className="emptyScoreGridCell">
                          Add at least one shooter.
                        </td>
                      </tr>
                    ) : (
                      rankedShooters.map((shooter, index) => (
                        <tr key={shooter.localId}>
                          <td className="rankCell">{index + 1}</td>
                          <th scope="row">{shooter.displayName}</th>
                          <td className="scoreTotalCell">{shooter.totalScore}/{sheetTotalTargets}</td>
                          <td>{shooter.percentage.toFixed(0)}%</td>
                          {hasMissCounts && <td>{shooter.misses}</td>}
                          <td>{Math.max(sheetTotalTargets - shooter.scored, 0)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="mobileResultsList mobileRankingList" role="list" aria-label={`${areaLabel} running scores`}>
                {rankedShooters.length === 0 ? (
                  <p className="emptyScoreGridCell" role="status">Add at least one shooter.</p>
                ) : (
                  rankedShooters.map((shooter, index) => (
                    <article className="mobileRankingRow" role="listitem" key={shooter.localId}>
                      <div className="mobileRankingIdentity">
                        <span className="mobileRank" aria-label={`Rank ${index + 1}`}>{index + 1}</span>
                        <strong>{shooter.displayName}</strong>
                      </div>
                      <div className="mobileRankingScore">
                        <strong>{shooter.totalScore}/{sheetTotalTargets}</strong>
                        <span>{shooter.percentage.toFixed(0)}%</span>
                        {hasMissCounts && <small>{shooter.misses} misses</small>}
                        <small>{Math.max(sheetTotalTargets - shooter.scored, 0)} unscored</small>
                      </div>
                    </article>
                  ))
                )}
              </div>
            </div>

            <div className="resultsTableBlock resultsBreakdownBlock">
              <h4>{areaSingular} breakdown</h4>
              <div className="scoreSheetScroller compactScoreScroller desktopResultsTable" role="region" aria-label={`Compact ${resultPostLabel} breakdown`}>
                <table className="resultsSummaryTable breakdownTable">
                  <thead>
                    <tr>
                      <th>Shooter</th>
                      {resultPostLabels.map((label) => (
                        <th key={label}>{label}</th>
                      ))}
                      <th>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rankedShooters.length === 0 ? (
                      <tr>
                        <td colSpan={resultPostLabels.length + 2} className="emptyScoreGridCell">
                          No results yet.
                        </td>
                      </tr>
                    ) : (
                      rankedShooters.map((shooter) => (
                        <tr key={shooter.localId}>
                          <th scope="row">{shooter.displayName}</th>
                          {postNumbers.map((post, index) => (
                            <td key={post}>{displayedPostScore(shooter, index, targetResults)}/{expectedTargetsPerPost[index]}</td>
                          ))}
                          <td className="scoreTotalCell">{shooter.totalScore}/{sheetTotalTargets}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="mobileResultsList mobileBreakdownList" role="list" aria-label={`${resultPostLabel} breakdown`}>
                {rankedShooters.length === 0 ? (
                  <p className="emptyScoreGridCell" role="status">No results yet.</p>
                ) : (
                  rankedShooters.map((shooter) => (
                    <article className="mobileBreakdownCard" role="listitem" key={shooter.localId}>
                      <div className="mobileResultHeader">
                        <strong>{shooter.displayName}</strong>
                        <span aria-label={`Total score ${shooter.totalScore} of ${sheetTotalTargets}`}>
                          {shooter.totalScore}/{sheetTotalTargets}
                        </span>
                      </div>
                      <div className="mobilePostGrid">
                        {postNumbers.map((post, index) => (
                          <div className="mobilePostCell" key={post} aria-label={`${resultPostLabels[index]} score ${displayedPostScore(shooter, index, targetResults)}`}>
                            <span>{resultPostLabels[index]}</span>
                            <strong>{displayedPostScore(shooter, index, targetResults)}/{expectedTargetsPerPost[index]}</strong>
                          </div>
                        ))}
                      </div>
                    </article>
                  ))
                )}
              </div>
            </div>
          </div>
          {isCompak && rankedShooters.some((shooter) => shooter.misses > 0) && (
            <details className="compakMissDetails">
              <summary>Miss details by sequence / target letter</summary>
              <div className="compakMissDetailsGrid">
                {rankedShooters.map((shooter) => {
                  const misses = postNumbers.flatMap((standNumber) =>
                    compakMissDetailsForStand(
                      buildCompakStandSequences(authoritativeCompakSchemeId, standNumber, authoritativeCompakRows),
                      targetResults[shooter.localId]?.[standNumber],
                    ).map((miss) => `P${standNumber} ${miss}`),
                  );
                  return (
                    <div key={shooter.localId} className="compakMissDetailCard">
                      <strong>{shooter.displayName}</strong>
                      <span className="small muted">
                        {misses.length > 0 ? misses.join("; ") : "No misses scored."}
                      </span>
                    </div>
                  );
                })}
              </div>
            </details>
          )}
          </section>
        )}

        {!lifecycleReadOnly && <div inert={Boolean(recoveryPrompt)} onChangeCapture={() => setHasUserEditedSinceHydration(true)}>
        {liveMode && (
          <details className="compactMoreActions">
            <summary>Options</summary>
            <div className="compactMoreActionGrid">
              <button
                type="button"
                className="secondary smallButton"
                onClick={() => setShowSetupDuringLive((value) => !value)}
              >
                {showSetupDuringLive ? "Hide setup" : "Show setup"}
              </button>
              <button
                type="button"
                className="secondary smallButton"
                onClick={() => setShowShootersDuringLive((value) => !value)}
              >
                {showShootersDuringLive ? "Hide shooters" : "Edit shooters"}
              </button>
              {isCompak && (
                <button
                  type="button"
                  className="secondary smallButton"
                  onClick={() => setShowCompakSettingsDuringLive((value) => !value)}
                >
                  {showCompakSettingsDuringLive ? "Hide Compak settings" : "Compak settings"}
                </button>
              )}
              <button
                type="button"
                className="secondary smallButton"
                onClick={() => setShowFullScoreTableDuringLive((value) => !value)}
              >
                {showFullScoreTableDuringLive ? "Hide score editor" : "Edit scores"}
              </button>
              <button
                type="button"
                className="secondary smallButton"
                onClick={() => setShowResultsSummaryDuringLive((value) => !value)}
              >
                {showResultsSummaryDuringLive ? "Hide results" : "Results summary"}
              </button>
              <button
                type="button"
                className="secondary smallButton"
                onClick={() => save({ navigate: false, reload: false })}
                disabled={saving}
              >
                {saving ? "Saving..." : "Save now"}
              </button>
              <Link href="/dashboard" className="button secondary smallButton">
                Back to dashboard
              </Link>
            </div>
            <p className="small muted">Setup, results and management stay tucked away during Field Mode.</p>
          </details>
        )}

        <details
          className={`subcard collapsibleSubcard ${
            setupSectionsOpen ? "" : "setupSectionHidden"
          }`}
          open={setupSectionsOpen}
        >
          <summary>
            <span>{areaLabel} details</span>
            <span className="small muted">
              {isCompak ? `${COMPAK_DEFAULT_STANDS} stands × ${COMPAK_TARGETS_PER_STAND} targets` : `${numberOfPosts} ${areaPluralLower} × ${targetsPerPost} targets`}
            </span>
          </summary>
          <div className="row">
            <div>
              <label>{isCompetition ? "Event name" : "Training name"}</label>
              <input
                value={title}
                onChange={(event) => updateTrainingTitle(event.target.value)}
                placeholder={isCompetition ? "Competition event name" : generateTrainingScoreSheetTitle(discipline, location, sessionDate)}
              />
              <p className="small muted">
                {titleAutoGenerated
                  ? "Auto-generated from discipline, location and date."
                  : "Custom title: discipline, location and date changes will not overwrite it."}
              </p>
            </div>
            <div>
              <label>Date</label>
              <input
                className="compactDateInput"
                value={sessionDate}
                onChange={(event) => { setHasUserEditedSinceHydration(true); setSessionDate(event.target.value); }}
                type="date"
              />
            </div>
          </div>
          <label>Location / shooting ground (optional)</label>
          <input
            value={location}
            onChange={(event) => { setHasUserEditedSinceHydration(true); setLocation(event.target.value); }}
            placeholder="Kismul, Karmøy, Stavanger..."
          />
          {isQuickStartPreset && (
            <div className="quickStartPresetSummary" aria-label="Preset defaults">
              <div>
                <span className="small muted">Preset</span>
                <strong>{isCompetition ? QUICK_START_PRESET_LABELS[quickStartPreset].replace(" training", " competition") : QUICK_START_PRESET_LABELS[quickStartPreset]}</strong>
              </div>
              <div>
                <span className="small muted">Setup</span>
                <strong>{isCompak ? "5 plates · 25 targets · Squad" : "5 posts · 10 targets/post"}</strong>
              </div>
              <div>
                <span className="small muted">Next</span>
                <strong>Add shooters, confirm program, start Field Mode</strong>
              </div>
            </div>
          )}
          <details className="compactMoreActions advancedSetupPanel" open={!isQuickStartPreset}>
            <summary>{isQuickStartPreset ? "Advanced/custom setup" : "Discipline and setup"}</summary>
          <div className="row">
            <div>
              <label>Discipline</label>
              <select
                value={discipline}
                onChange={(event) => updateDiscipline(event.target.value)}
              >
                {disciplineOptions.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            </div>
            {!isCompak && (
              <div>
                <label>Session type</label>
                <select
                  value={sessionType}
                  onChange={(event) => { setHasUserEditedSinceHydration(true); setSessionType(parseScoreSheetKind(event.target.value)); }}
                >
                  {isCompetition ? <option value="competition">Competition</option> : <>
                    <option value="training">Training</option>
                    <option value="shared_training">Shared training</option>
                  </>}
                </select>
              </div>
            )}
          </div>

          {programmeFamily && <section className="programmeSetupPanel" aria-label="Score Sheet programme">
            <div className="sectionHeader compactSectionHeader"><div><h3>Programme</h3><p className="small muted">Built-ins are references. Use one to create an independent snapshot for this Score Sheet.</p></div></div>
            {programmeFamily === "compak_menu" && <label>Programme template<select value={compakSchemeId} disabled={lifecycleReadOnly} onChange={(event) => void updateCompakScheme(Number(event.target.value))}>{getAllSchemeNumbers().map((schemeNumber) => <option key={schemeNumber} value={schemeNumber}>Scheme {schemeNumber} · {getCompakSchemeType(schemeNumber)}</option>)}</select></label>}
            {!programmeSnapshot ? <div className="btns">
              {programmeFamily === "compak_menu" && <button type="button" className="secondary" disabled={lifecycleReadOnly} onClick={() => attachProgramme(compakProgrammeTemplate(compakSchemeId, compakSchemeRows))}>Use FITASC Scheme {compakSchemeId}</button>}
              {programmeFamily === "sporttrap_menu" && <button type="button" className="secondary" disabled={lifecycleReadOnly} onClick={() => attachProgramme(sporttrapProgrammeTemplate())}>Use Sporttrap starter</button>}
              <button type="button" className="secondary" disabled={lifecycleReadOnly} onClick={() => attachProgramme(customProgramme(isCompak ? 5 : numberOfPosts, isCompak ? 5 : 1, isCompak ? "compak_menu" : "custom"))}>Custom programme</button>
            </div> : <ProgrammeEditor programme={programmeSnapshot} disabled={lifecycleReadOnly} fixedCompakAreas={isCompak} maxTargetsPerArea={isCompak ? 5 : undefined} onChange={(next) => { acceptProgrammeSnapshot(next); }} onReset={() => { void resetProgrammeToTemplate(); }} />}
            {programmeSnapshot && <p className="small muted" role="status">Attached: {programmeLabel(programmeSnapshot)}</p>}
          </section>}

          {isCompak ? (
            <div className="compakSettingsPanel">
              <div>
                <h3>Compak Sporting setup</h3>
                <p className="small muted">
                  5 plates · {COMPAK_TOTAL_TARGETS} physical targets · shared Compak sequence and rotation behavior.
                </p>
              </div>
              <div className="row">
                <div>
                  <label>Compak mode</label>
                  <select
                    value={compakShootingMode}
                    onChange={(event) => {
                      setHasUserEditedSinceHydration(true);
                      setCompakShootingMode(normalizeCompakShootingMode(event.target.value));
                    }}
                  >
                    <option>Squad</option>
                    <option>Inline</option>
                  </select>
                  <p className="small muted">
                    {compakShootingMode === "Squad"
                      ? "Squad distributes shooter #1–#5 across Plate 1–5. Extra shooters follow the selected waiting/continuous behavior."
                      : `Inline keeps everyone on a Plate 1-first ${areaLabelLower} flow before moving onward.`}
                  </p>
                </div>
              </div>
              <details className="compactMoreActions compakMoreSettings" open={!liveMode && showCompakSettingsDuringLive}>
                <summary>More Compak settings</summary>
                <div className="row">
                  <div>
                    <label>Extra shooter flow</label>
                    <select
                      value={compakRotationMode}
                      onChange={(event) => {
                        setHasUserEditedSinceHydration(true);
                        setCompakRotationMode(normalizeCompakRotationMode(event.target.value));
                      }}
                    >
                      <option value="waiting_shooter">Waiting shooter</option>
                      <option value="continuous_rotation">Continuous rotation</option>
                    </select>
                  </div>
                  <div>
                    <label>Compak defaults</label>
                    <input value={`${COMPAK_DEFAULT_STANDS} plates × ${COMPAK_TARGETS_PER_STAND} targets`} disabled />
                  </div>
                </div>
                <p className="small muted">
                  {compakSchemeRows.length > 0
                    ? "Loaded built-in FITASC/Compak scheme details for scheme-driven target labels."
                    : "No verified target-machine grid is stored for this scheme yet; live scoring still follows the expected Compak presentation structure."}
                  {compakRotationMode === "waiting_shooter"
                    ? " Waiting shooter keeps shooter #6+ waiting on Plate 1 unless the organizer changes order."
                    : " Continuous rotation assigns shooter #6+ to the next plate number cyclically."}
                </p>
              </details>
            </div>
          ) : (
            <>
              <div className="row">
                <div>
                  <label>Number of {areaPluralLower}</label>
                  <input
                    value={setupDraft.numberOfPosts}
                    onChange={(event) =>
                      updateSetupDraft("numberOfPosts", event.target.value)
                    }
                    type="number"
                    min="1"
                    max="20"
                    inputMode="numeric"
                  />
                </div>
                <div>
                  <label>Targets per {areaSingularLower}</label>
                  <input
                    value={setupDraft.targetsPerPost}
                    onChange={(event) =>
                      updateSetupDraft("targetsPerPost", event.target.value)
                    }
                    type="number"
                    min="1"
                    max="100"
                    inputMode="numeric"
                  />
                </div>
              </div>
              <details className="compactMoreActions customTargetsPanel">
                <summary>Custom targets per {areaSingularLower}</summary>
                <div className="customTargetsSummary">
                  <p className="small muted">Default: {draftTargetsPerPost || targetsPerPost} targets per {areaSingularLower}</p>
                  <p className="small muted">Custom total: {draftTotalTargets || sheetTotalTargets} targets</p>
                </div>
                <div className="btns">
                  <button type="button" className="secondary smallButton" onClick={() => setAllCustomTargetDrafts(draftTargetsPerPost || targetsPerPost)}>Use same for all {areaPluralLower}</button>
                  <button type="button" className="secondary smallButton" onClick={clearCustomTargetDrafts}>Clear custom counts</button>
                  <button type="button" className="secondary smallButton" onClick={() => setAllCustomTargetDrafts(8)}>Set all to 8</button>
                  <button type="button" className="secondary smallButton" onClick={() => setAllCustomTargetDrafts(10)}>Set all to 10</button>
                </div>
                <div className="customTargetsGrid">
                  {Array.from({ length: draftPostCount || numberOfPosts }, (_, index) => (
                    <label key={index}>
                      {areaSingular} {index + 1}
                      <input
                        type="number"
                        min="1"
                        max="100"
                        inputMode="numeric"
                        value={setupDraft.customTargetsByPost[index] || String(draftTargetsPerPost || targetsPerPost)}
                        onChange={(event) => updateCustomTargetDraft(index, event.target.value)}
                      />
                    </label>
                  ))}
                </div>
                {!normalizedDraftCustomTargets.ok && (
                  <p className="warning small" role="alert">Every custom {areaSingularLower} count must be a positive whole number from 1 to 100, and there must be one count for each {areaSingularLower}.</p>
                )}
                {normalizedDraftCustomTargets.ok && !normalizedDraftCustomTargets.active && (
                  <p className="small muted">All {areaPluralLower} match the default, so custom counts will be cleared when applied.</p>
                )}
              </details>
              <div className="setupApplyPanel">
                <div>
                  <strong>Setup changes are staged until applied.</strong>
                  <p className="small muted">Typing partial values like “1” while entering “10” will not resize posts, targets, target results, or the live cursor.</p>
                  {setupDraftDirty && setupDraftValid && draftPostCount && draftTargetsPerPost && (
                    <p className="small muted">Pending setup: {draftExpectedTargetsByPost ? `${draftPostCount} ${areaPluralLower} with custom counts (${draftTotalTargets} targets per shooter)` : `${draftPostCount} × ${draftTargetsPerPost} (${draftTotalTargets} targets per shooter)`}.</p>
                  )}
                  {setupApplyMessage && <p className="small muted" role="status">{setupApplyMessage}</p>}
                </div>
                <button
                  type="button"
                  className="secondary smallButton"
                  onClick={applySetupDraftChanges}
                  disabled={!setupDraftDirty || !setupDraftValid}
                >
                  Apply setup changes
                </button>
              </div>
              {setupDraftDirty && !setupDraftValid && (
                <p className="small muted">Enter complete whole numbers before applying setup changes.</p>
              )}
            </>
          )}
          {hasEnteredScores && (
            <p className="small muted">
              Changing post setup keeps existing scores where possible and
              clamps scores to the new max.
            </p>
          )}
          <p className="small muted">
            Total targets per shooter: {sheetTotalTargets}
          </p>
          <details className="debugBuildInfo">
            <summary className="small muted">Version / build</summary>
            <p className="small muted">{appBuildLabel()}</p>
          </details>
          {hasSavedSheet && (
            <div className="subtleActionPanel">
              <div>
                <h3>More actions</h3>
                <p className="small muted">
                  Delete this {areaLabelLower} if it was created by mistake. Related shooters, scores and target results are removed by database cascade.
                </p>
              </div>
              <button
                type="button"
                className="secondary smallButton danger"
                onClick={deleteTrainingScoreSheet}
                disabled={saving}
              >
                Delete {areaLabelLower}
              </button>
            </div>
          )}
          </details>
        </details>

        <details
          className={`subcard collapsibleSubcard ${
            shooterSetupOpen ? "" : "setupSectionHidden"
          }`}
          open={shooterSetupOpen}
        >
          <summary>
            <span>Shooter setup</span>
            <span className="small muted">
              {validShooters.length || 0} ready
            </span>
          </summary>
          <div className="shooterSetupHelp">
            <h3>Add a new shooter</h3>
            <p className="small muted">
              Use this field only to add another shooter to the score sheet.
              Existing shooters are edited in the numbered list below.
            </p>
          </div>
          <div className="addShooterRow">
            <ShooterIdentityPicker
              label="New shooter name"
              value={newShooterName}
              linkedUserId={null}
              ownSuggestion={ownShooterSuggestion}
              shooters={shooters}
              placeholder="Type a new shooter name"
              onNameChange={setNewShooterName}
              onSelect={(suggestion) => addShooter(suggestion)}
              onEnter={() => addShooter()}
            />
            <button type="button" className="secondary" onClick={() => addShooter()}>
              Add shooter
            </button>
          </div>
          <div className="shooterSetupHelp editExistingShootersHeader">
            <h3>Edit existing shooters</h3>
            <p className="small muted">
              Numbered rows are existing shooters. Edit a name here only when
              correcting that shooter.
            </p>
          </div>
          <div className="shooterNameList">
            {shooters.length === 0 ? (
              <p className="emptyShooterListMessage">
                No shooters added yet. Add the first shooter above.
              </p>
            ) : (
              shooters.map((shooter, index) => (
                <div className="shooterNameRow" key={shooter.localId}>
                  <span className="shooterOrderBadge">
                    {isCompak ? `Shooter #${index + 1}` : `#${index + 1}`}
                    {isCompak && (
                      <small>{compakStartPlateForOrder(index + 1, compakRotationMode)}</small>
                    )}
                  </span>
                  <ShooterIdentityPicker
                    label={`Existing shooter ${index + 1}`}
                    value={shooter.name}
                    linkedUserId={shooter.linkedUserId}
                    ownSuggestion={ownShooterSuggestion}
                    shooters={shooters}
                    localId={shooter.localId}
                    disabled={lifecycleReadOnly}
                    placeholder={`Edit shooter ${index + 1} name`}
                    onNameChange={(name) => updateShooterName(shooter.localId, name)}
                    onSelect={(suggestion) => {
                      setHasUserEditedSinceHydration(true);
                      setShooters((current) => current.map((item) => item.localId === shooter.localId ? applyShooterIdentity(item, suggestion) : item));
                    }}
                    onUnlink={() => {
                      setHasUserEditedSinceHydration(true);
                      setShooters((current) => current.map((item) => item.localId === shooter.localId ? unlinkShooterIdentity(item) : item));
                    }}
                  />
                  <div className="shooterOrderControls">
                    <button
                      type="button"
                      className="secondary smallButton"
                      onClick={() => moveShooter(shooter.localId, -1)}
                      disabled={index === 0}
                    >
                      Move up
                    </button>
                    <button
                      type="button"
                      className="secondary smallButton"
                      onClick={() => moveShooter(shooter.localId, 1)}
                      disabled={index === shooters.length - 1}
                    >
                      Move down
                    </button>
                    <button
                      type="button"
                      className="secondary smallButton"
                      onClick={() => removeShooter(shooter.localId)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </details>

        <div className="subcard liveScoringCard">
          <div className="sectionHeader compactSectionHeader">
            <div>
              <h3>Field Mode</h3>
              <p className="small muted">
                Mark every target as hit or miss. Target-by-target results
                become the source of truth for that shooter and {areaSingularLower}.
              </p>
            </div>
            <button
              type="button"
              className={liveMode ? "secondary" : ""}
              onClick={toggleLiveMode}
            >
              {liveMode ? "Exit Field Mode" : "Start Field Mode"}
            </button>
          </div>
          {liveMode && (
            <div className="liveScoringPanel">
              <div className="liveContextHeader">
                <div>
                  <span className="small muted">{areaSingular}</span>
                  <strong>{activePostNumber} / {numberOfPosts}</strong>
                </div>
                <div>
                  <span className="small muted">Current</span>
                  <strong>{currentShooter?.displayName || "Add a shooter"}</strong>
                </div>
                <div>
                  <span className="small muted">Next</span>
                  <strong>{nextShooter?.displayName || "—"}</strong>
                </div>
                <div>
                  <span className="small muted">Target</span>
                  <strong>{activeTargetNumber} / {getExpectedTargetsForPost(expectedTargetSetup, activePostNumber)}</strong>
                </div>
                <div>
                  <span className="small muted">Score</span>
                  <strong>{currentShooterPostScore}/{getExpectedTargetsForPost(expectedTargetSetup, activePostNumber)} · {currentShooterTotal}/{sheetTotalTargets}</strong>
                </div>
                <div className={`syncStatusPill syncStatus-${syncStatusTone}`}>
                  <span className="small muted">Sync</span>
                  <strong>{syncStatusMessage}</strong>
                  {canRetryConnection && (
                    <button
                      type="button"
                      className="secondary smallButton"
                      onClick={retryScoreSheetConnection}
                      disabled={saving}
                    >
                      {localSaveStatus === "local_save_failed" ? "Retry local save" : syncActionLabel(localSaveStatus)}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className={`wakeLockStatus ${wakeLockEnabled ? "wakeLockStatusEnabled" : ""}`}
                  onClick={() => setWakeLockEnabled(!wakeLockEnabled)}
                  aria-pressed={wakeLockEnabled}
                >
                  <span className="small muted">Screen</span>
                  <strong>
                    {wakeLockSupported
                      ? wakeLockActive
                        ? "Screen awake"
                        : "Keep screen awake"
                      : "Screen awake unavailable"}
                  </strong>
                </button>
</div>

              {isCompak && currentShooter && currentCompakSequence && (
                <div className="compakCurrentStatusCard" role="status" aria-label="Current Compak scoring status">
                  <span className="small muted">Current</span>
                  <strong>{currentShooter.displayName}</strong>
                  <div className="compakCurrentStatusMeta">
                    <span>Shooter #{currentShooterNumber || "—"}</span>
                    <span>Plate {activePostNumber}</span>
                    <span>Sequence {currentCompakSequence.eventNumber}</span>
                  </div>
                  <div className="compakCurrentStatusMeta">
                    <span>{currentCompakSequence.targets.length > 1 ? "Pair" : "Target"}: {compakSequenceTargetLabels(currentCompakSequence)}</span>
                    <span>{getPresentationLabel(currentCompakSequence.presentation)}</span>
                    <span>Scoring: {compakScoringStepLabel(currentCompakSequence, currentCompakTargetInSequence)}</span>
                  </div>
                  <div className="compakCurrentStatusMeta">
                    <span>Current target: {compakTargetLabel(currentCompakTarget)}</span>
                    <span>Score: {currentShooterTotal}/{COMPAK_TOTAL_TARGETS}</span>
                    <span>Mode: {compakShootingMode}</span>
                  </div>
                  <div className="compakCurrentStatusMeta">
                    <span>Next: {compakNextAction}</span>
                  </div>
                </div>
              )}

              {isCompakRoundComplete && (
                <div className="compakLiveProgram" role="status">
                  <span className="small muted">Round complete</span>
                  <strong>All shooters have scored {COMPAK_TOTAL_TARGETS} targets.</strong>
                  <div className="compakRoundCompleteList">
                    {rankedShooters.map((shooter, index) => (
                      <div className="compakRoundCompleteShooter" key={shooter.localId}>
                        <strong>{index + 1}. {shooter.displayName} — {shooter.totalScore}/{COMPAK_TOTAL_TARGETS}</strong>
                        <span className="small muted">{shooter.misses} misses</span>
                        <div className="compakCompactPlateList">
                          {postNumbers.map((standNumber) => (
                            <div className="compakCompactPlateRow" key={standNumber}>
                              <span>P{standNumber}:</span>
                              <div className="compakCompactTargets" aria-label={`${shooter.displayName} plate ${standNumber} breakdown`}>
                                {targetNumbers.map((targetNumber) => {
                                  const result = targetResults[shooter.localId]?.[standNumber]?.[targetNumber];
                                  return (
                                    <span
                                      key={targetNumber}
                                      className={`compakDotTarget readonly ${result || "empty"}`}
                                      aria-label={`target ${targetNumber} ${result || "not scored"}`}
                                    >
                                      <span aria-hidden="true">{result === "hit" ? "●" : result === "miss" ? "○" : "·"}</span>
                                    </span>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="btns">
                    <button
                      type="button"
                      className="secondary smallButton"
                      onClick={() => {
                        setShowFullScoreTableDuringLive(true);
                        document
                          .getElementById("compak-score-overview")
                          ?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                    >
                      Correct / edit
                    </button>
{!isCompetition && <>
                    <button
                      type="button"
                      className="secondary smallButton"
                      onClick={copyResults}
                      disabled={rankedShooters.length === 0}
                    >
                      Copy results
                    </button>
                    <button
                      type="button"
                      className="smallButton"
                      onClick={() => createCopiedRound(false)}
                      disabled={saving}
                    >
                      Start new round with same Compak settings
                    </button>
                    </>}
                    <button
                      type="button"
                      className="secondary smallButton"
                      onClick={() => setShowResultsSummaryDuringLive(true)}
                    >
                      Back to results
                    </button>
                    <Link href="/dashboard" className="button secondary smallButton">
                      Back to dashboard
                    </Link>
                  </div>
                  <span className="small muted">
                    {copyMessage || savedMessage || (saving ? "Saving..." : "Save when corrections are finished.")}
                  </span>
                </div>
              )}
              {isCompak && !isCompakRoundComplete && currentCompakSequence && (
                <div className="compakLiveProgram">
                  <span className="small muted">Selected program</span>
                  <strong>Scheme {compakSchemeId} · {compakShootingMode}</strong>
                  <span>
                    Stand {currentCompakSequence.standNumber} · Event {currentCompakSequence.eventNumber} · {getPresentationLabel(currentCompakSequence.presentation)} · {currentCompakSequence.hasSchemeData
                      ? getMachineLabelFromRow({
                          first_machine: currentCompakSequence.firstMachine,
                          second_machine: currentCompakSequence.secondMachine,
                        })
                      : "Machine labels not stored yet"}
                  </span>
                  <span className="small muted">
                    Target letters: {compakSequenceTargetLabels(currentCompakSequence)}
                  </span>
                </div>
              )}
              <div className="liveScoreOverview" aria-label="Compact score overview">
                <div className="compactPanelHeader">
                  <h4>{isCompak ? "Compak score overview" : "Compact score overview"}</h4>
                  <span className="small muted">{isCompak ? "Tap a target dot to correct." : `Tap a ${areaSingularLower} cell to correct.`}</span>
                </div>
                {isCompak ? (
                  <div className="compakCompactOverviewList">
                    {validShooters.map((shooter) => {
                      const stats = targetStatsForShooter(targetResults, shooter.localId);
                      return (
                        <div className="compakCompactShooter" key={shooter.localId}>
                          <div className="compakCompactShooterHeader">
                            <strong>{shooter.displayName} — {stats.hits}/{COMPAK_TOTAL_TARGETS}</strong>
                            <span className="small muted">{stats.misses} misses · {stats.scored}/{COMPAK_TOTAL_TARGETS} scored</span>
                          </div>
                          <div className="compakCompactPlateList">
                            {postNumbers.map((standNumber) => (
                              <div className="compakCompactPlateRow" key={standNumber}>
                                <span>P{standNumber}:</span>
                                <div className="compakCompactTargets">
                                  {targetNumbers.map((targetNumber) => {
                                    const result = targetResults[shooter.localId]?.[standNumber]?.[targetNumber];
                                    return (
                                      <button
                                        key={targetNumber}
                                        type="button"
                                        className={`compakDotTarget ${result || "empty"}`}
                                        onClick={() => correctTarget(shooter.localId, standNumber, targetNumber)}
                                        aria-label={`${shooter.displayName} plate ${standNumber} target ${targetNumber} ${result || "not scored"}`}
                                      >
                                        <span aria-hidden="true">{result === "hit" ? "●" : result === "miss" ? "○" : "·"}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <>
                  <table className="desktopLiveScoreTable">
                    <thead>
                      <tr>
                        <th>Shooter</th>
                        {postNumbers.map((post) => (
                          <th key={post}>P{post}</th>
                        ))}
                        <th>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {validShooters.map((shooter) => (
                        <tr key={shooter.localId}>
                          <th scope="row">{shooter.displayName}</th>
                          {postNumbers.map((post, index) => {
                            const score = displayedPostScore(shooter, index, targetResults);
                            return (
                              <td key={post}>
                                <button
                                  type="button"
                                  className={hasTargetResults(targetResults, shooter.localId, post) ? "scored" : ""}
                                  onClick={() => correctTarget(shooter.localId, post, 1)}
                                  aria-label={`Correct ${shooter.displayName} post ${post}`}
                                >
                                  {score || "-"}
                                </button>
                              </td>
                            );
                          })}
                          <td className="scoreTotalCell">{totalFor(shooter, targetResults)}/{sheetTotalTargets}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="mobileLiveScoreList" role="list" aria-label="Compact score overview">
                    {validShooters.map((shooter) => (
                      <article className="mobileLiveScoreCard" role="listitem" key={shooter.localId}>
                        <div className="mobileResultHeader">
                          <strong>{shooter.displayName}</strong>
                          <span aria-label={`${shooter.displayName} total score ${totalFor(shooter, targetResults)} of ${sheetTotalTargets}`}>
                            {totalFor(shooter, targetResults)}/{sheetTotalTargets}
                          </span>
                        </div>
                        <div className="mobilePostGrid">
                          {postNumbers.map((post, index) => {
                            const score = displayedPostScore(shooter, index, targetResults);
                            const isScored = hasTargetResults(targetResults, shooter.localId, post);
                            return (
                              <button
                                type="button"
                                className={`mobilePostCell mobileCorrectionCell${isScored ? " scored" : ""}`}
                                key={post}
                                onClick={() => correctTarget(shooter.localId, post, 1)}
                                aria-label={`Correct ${shooter.displayName} post ${post}, score ${score || 0}`}
                              >
                                <span>P{post}</span>
                                <strong>{score || "-"}</strong>
                              </button>
                            );
                          })}
                        </div>
                      </article>
                    ))}
                  </div>
                  </>
                )}
              </div>

              <div className="postShootingOrder compactOrder">
                <h4>Order</h4>
                <ol>
                  {currentPostShooters.map((shooter, index) => {
                    const isActive = shooter.localId === currentShooterId;
                    const isNext = nextShooter?.localId === shooter.localId;
                    return (
                      <li
                        key={shooter.localId}
                        className={`${isActive ? "active" : ""} ${isNext ? "next" : ""}`}
                      >
                        <span>{isActive ? "→" : isNext ? "next" : isCompak ? validShooters.findIndex((item) => item.localId === shooter.localId) + 1 : index + 1}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setPostComplete(null);
                            setCurrentShooterId(shooter.localId);
                            setCurrentCompakTargetInSequence(1);
                            setCurrentTarget(1);
                          }}
                        >
                          {shooter.displayName}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </div>
              {!isCompak && (
                <div className="postScorecardPanel" aria-label={`${areaSingular} ${activePostNumber} live target scorecard`}>
                  <div className="compactPanelHeader">
                    <h4>{areaSingular} {activePostNumber} live scorecard</h4>
                    <span className="small muted">Tap each target: Hit → Miss → Clear.</span>
                  </div>
                  <div className="postScorecardNav" aria-label={`${areaSingular} navigation`}>
                    <button type="button" className="secondary smallButton" onClick={() => setPostAndStartingShooter(currentPost - 1)} disabled={currentPost <= 1}>Previous {areaSingularLower}</button>
                    <span className="badge">{areaSingular} {currentPost} of {numberOfPosts}</span>
                    <button type="button" className="secondary smallButton" onClick={() => setPostAndStartingShooter(currentPost + 1)} disabled={currentPost >= numberOfPosts}>Next {areaSingularLower}</button>
                  </div>
                  {(() => {
                    const legacyTotalOnlyCount = validShooters.filter((shooter) =>
                      isLegacyTotalOnlyPost(shooter, activePostNumber),
                    ).length;
                    if (legacyTotalOnlyCount > 0) {
                      return (
                        <p className="small muted" role="status">
                          Detailed target results not recorded for {legacyTotalOnlyCount} saved total-only {legacyTotalOnlyCount === 1 ? "post" : "posts"}.
                        </p>
                      );
                    }
                    const status = postCompletionStatus(
                      targetResults,
                      validShooters.map((shooter) => shooter.localId),
                      activePostNumber,
                      getExpectedTargetsForPost(expectedTargetSetup, activePostNumber),
                    );
                    return (
                      <p className="small muted" role="status">
                        {status.complete ? "Complete" : `${status.remainingEntries} entries remaining`} · {status.scoredEntries} of {status.expectedEntries} target entries scored.
                      </p>
                    );
                  })()}
                  <div className="postScorecardRows" role="list">
                    {currentPostShooters.map((shooter) => {
                      const expected = getExpectedTargetsForPost(expectedTargetSetup, activePostNumber);
                      const postScore = displayedPostScore(
                        shooter,
                        activePostNumber - 1,
                        targetResults,
                      );
                      const legacyTotalOnly = isLegacyTotalOnlyPost(shooter, activePostNumber);
                      return (
                        <article className={`postScorecardRow${legacyTotalOnly ? " legacyTotalOnly" : ""}`} role="listitem" key={shooter.localId}>
                          <div className="postScorecardShooterHeader">
                            <strong>{shooter.displayName}</strong>
                            <span>{postScore}/{expected}</span>
                          </div>
                          {legacyTotalOnly && (
                            <div className="legacyTotalOnlyNotice">
                              <p className="small muted">Detailed target results were not recorded for this {areaSingularLower}.</p>
                              <button
                                type="button"
                                className="secondary smallButton"
                                onClick={() => startDetailedScoring(shooter.localId, activePostNumber)}
                              >
                                Start detailed scoring
                              </button>
                            </div>
                          )}
                          <div className="postScorecardTargets" aria-label={`${shooter.displayName} ${areaSingularLower} ${activePostNumber} targets`}>
                            {Array.from({ length: expected }, (_, index) => index + 1).map((targetNumber) => {
                              const result = targetResults[shooter.localId]?.[activePostNumber]?.[targetNumber];
                              return (
                                <button
                                  key={targetNumber}
                                  type="button"
                                  className={`targetCorrectionButton compactTargetButton ${result || "empty"}`}
                                  onClick={() => cycleScorecardTarget(shooter.localId, activePostNumber, targetNumber)}
                                  disabled={legacyTotalOnly}
                                  aria-label={legacyTotalOnly
                                    ? `${shooter.displayName} post ${activePostNumber} target ${targetNumber}: detailed target results were not recorded. Start detailed scoring before editing target positions.`
                                    : `${shooter.displayName} post ${activePostNumber} target ${targetNumber}: ${result || "not scored"}. Tap to cycle hit, miss, clear.`}
                                >
                                  <span>{targetNumber}</span>
                                  <strong>{result === "hit" ? "✓" : result === "miss" ? "✕" : "○"}</strong>
                                </button>
                              );
                            })}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="liveScoringSelectors compactSelectors">
                <label>
                  {isCompak ? "Scheme sequence" : areaSingular}
                  {isCompak ? (
                    <select
                      value={currentCompakSequenceIndex}
                      onChange={(event) => {
                        setPostComplete(null);
                        setCurrentCompakSequenceIndex(Number(event.target.value));
                        setCurrentCompakTargetInSequence(1);
                      }}
                    >
                      {currentCompakProgram.map((sequence) => (
                        <option key={sequence.sequenceIndex} value={sequence.sequenceIndex}>
                          {sequence.sequenceIndex + 1}. Stand {sequence.standNumber} · Event {sequence.eventNumber} · {getPresentationLabel(sequence.presentation)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select
                      value={currentPost}
                      onChange={(event) =>
                        setPostAndStartingShooter(Number(event.target.value))
                      }
                    >
                      {postNumbers.map((post) => (
                        <option key={post} value={post}>
                          Post {post}
                        </option>
                      ))}
                    </select>
                  )}
                </label>
              </div>
              {postComplete && postCompleteShooter ? (
                <div className="postCompleteCard" role="status">
                  <span className="small muted">{postCompleteShooter.displayName}</span>
                  <strong>{areaSingular} {postComplete.postNumber} complete</strong>
                  <p>{areaSingular} score: {postCompleteScore}/{postComplete ? getExpectedTargetsForPost(expectedTargetSetup, postComplete.postNumber) : targetsPerPost}</p>
                  <p>Total so far: {postCompleteTotalSoFar}/{postCompleteTargetsSoFar}</p>
                  <p className="small muted">
                    Missed: {postCompleteMisses.length > 0
                      ? postCompleteMisses.join("; ")
                      : "none"}
                  </p>
                  <div className="btns">
                    <button type="button" onClick={continueAfterPostComplete}>
                      Next shooter
                    </button>
                    <button
                      type="button"
                      className="secondary smallButton"
                      onClick={editCurrentPost}
                    >
                      {`Correct ${areaSingularLower}`}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="liveScoringActions">
                    <button
                      type="button"
                      className="hitButton"
                      onClick={() => markTarget("hit")}
                      disabled={!currentShooter || (isCompak && (!currentCompakTarget || isCompakRoundComplete))}
                    >
                      {isCompak && currentCompakTarget
                        ? `Hit ${compakTargetLabel(currentCompakTarget)}`
                        : "Hit"}
                    </button>
                    <button
                      type="button"
                      className="missButton"
                      onClick={() => markTarget("miss")}
                      disabled={!currentShooter || (isCompak && (!currentCompakTarget || isCompakRoundComplete))}
                    >
                      {isCompak && currentCompakTarget
                        ? `Miss ${compakTargetLabel(currentCompakTarget)}`
                        : "Miss"}
                    </button>
                  </div>
                  <div className="btns compactLiveTools">
                    <button
                      type="button"
                      className="secondary smallButton"
                      onClick={undoLastInput}
                      disabled={inputHistory.length === 0}
                    >
                      Undo
                    </button>
                    <button
                      type="button"
                      className="secondary smallButton"
                      onClick={editCurrentPost}
                      disabled={!currentShooter}
                    >
                      Correct / edit current post
                    </button>
                  </div>
                </>
              )}
              {currentShooter && (
                <div id="current-target-progress" className="targetProgressPanel">
                  <div className="compactPanelHeader">
                    <h4>{currentShooter.displayName} target progress</h4>
                    <span className="small muted">
                      Tap a scored target to correct it.
                    </span>
                  </div>
                  {isCompak && currentCompakSequence ? (
                    <div className="pairGroupingHint">
                      <span className="small muted">
                        {compakSequenceKind(currentCompakSequence)} · {getPresentationLabel(currentCompakSequence.presentation)}
                      </span>
                      <strong>{compakSequenceTargetLabels(currentCompakSequence)}</strong>
                      <span className="small muted">
                        Scoring {compakScoringStepLabel(currentCompakSequence, currentCompakTargetInSequence)}
                      </span>
                      {!currentCompakSequence.hasSchemeData && (
                        <span className="small muted">
                          Machine labels are not available for this scheme yet; scoring still follows the expected Compak presentation order.
                        </span>
                      )}
                    </div>
                  ) : (
                    <p className="small muted pairGroupingTodo">
                      Pair grouping is not available for this discipline yet; score targets in numeric order.
                    </p>
                  )}
                  {isCompak ? (
                    <div
                      className="targetCorrectionGrid compakGroupedTargetGrid"
                      aria-label="Compak target correction grid"
                    >
                      {activeCompakStandSequences.map((sequence) => (
                        <div
                          key={`${sequence.eventNumber}-${sequence.targets.map((target) => target.targetNumber).join("-")}`}
                          className={`compakTargetGroup ${sequence.targets.length > 1 ? "pair" : "single"}`}
                        >
                          <span className="small muted">
                            Seq {sequence.eventNumber} · {getPresentationLabel(sequence.presentation)}
                          </span>
                          <div className="compakTargetGroupButtons">
                            {sequence.targets.map((target) => {
                              const result = currentPostResults[target.targetNumber];
                              const isCurrentTarget = target.targetNumber === activeTargetNumber;
                              return (
                                <button
                                  key={target.targetNumber}
                                  type="button"
                                  className={`targetCorrectionButton ${result || "empty"} ${
                                    isCurrentTarget ? "selected" : ""
                                  }`}
                                  onClick={() =>
                                    correctTarget(
                                      currentShooter.localId,
                                      activePostNumber,
                                      target.targetNumber,
                                    )
                                  }
                                  aria-label={`${currentShooter.displayName} plate ${activePostNumber} sequence ${sequence.eventNumber} target ${compakTargetLabel(target)} ${result || "not scored"}`}
                                >
                                  <span>{compakTargetLabel(target)}</span>
                                  <strong>
                                    {result === "hit"
                                      ? "H"
                                      : result === "miss"
                                        ? "M"
                                        : "—"}
                                  </strong>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div
                      className="targetCorrectionGrid"
                      aria-label="Target correction grid"
                    >
                      {targetNumbers.map((targetNumber) => {
                        const result = currentPostResults[targetNumber];
                        const isCurrentTarget = targetNumber === activeTargetNumber;
                        return (
                          <button
                            key={targetNumber}
                            type="button"
                            className={`targetCorrectionButton ${result || "empty"} ${
                              isCurrentTarget ? "selected" : ""
                            }`}
                            onClick={() =>
                              correctTarget(
                                currentShooter.localId,
                                activePostNumber,
                                targetNumber,
                              )
                            }
                            aria-label={`${currentShooter.displayName} post ${activePostNumber} target ${targetNumber} ${result || "not scored"}`}
                          >
                            <span>{targetNumber}</span>
                            <strong>
                              {result === "hit"
                                ? "H"
                                : result === "miss"
                                  ? "M"
                                  : "—"}
                            </strong>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {isCompak && (
          <details
            id="compak-score-overview"
            className={`subcard collapsibleSubcard ${
              fullScoreTableVisible ? "" : "setupSectionHidden"
            }`}
            open={fullScoreTableOpen}
          >
            <summary>
              <span>Compak hit/miss overview</span>
              <span className="small muted">Target-by-target scorecard</span>
            </summary>
            <div className="compakOverviewGrid">
              {validShooters.map((shooter) => {
                const stats = targetStatsForShooter(targetResults, shooter.localId);
                return (
                  <div className="compakOverviewCard" key={shooter.localId}>
                    <div className="compactPanelHeader">
                      <h4>{shooter.displayName} — {stats.hits}/{COMPAK_TOTAL_TARGETS}</h4>
                      <span className="small muted">{stats.misses} misses · {stats.scored}/{COMPAK_TOTAL_TARGETS} scored</span>
                    </div>
                    <div className="compakStandBreakdown">
                      {postNumbers.map((standNumber) => (
                        <div className="compakStandRow" key={standNumber}>
                          <strong>Plate {standNumber}</strong>
                          <div className="compakStandTargets">
                            {targetNumbers.map((targetNumber) => {
                              const result = targetResults[shooter.localId]?.[standNumber]?.[targetNumber];
                              return (
                                <button
                                  key={targetNumber}
                                  type="button"
                                  className={`targetCorrectionButton compactTargetButton ${result || "empty"}`}
                                  onClick={() => correctTarget(shooter.localId, standNumber, targetNumber)}
                                  aria-label={`${shooter.displayName} plate ${standNumber} target ${targetNumber} ${result || "not scored"}`}
                                >
                                  <span>{targetNumber}</span>
                                  <strong>{result === "hit" ? "✓" : result === "miss" ? "✕" : "—"}</strong>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </details>
        )}

        <details
          className={`subcard collapsibleSubcard ${
            fullScoreTableVisible ? "" : "setupSectionHidden"
          }`}
          open={fullScoreTableOpen}
        >
          <summary>
            <span>{`Edit scores by ${areaSingularLower}`}</span>
            <span className="small muted">Open for corrections</span>
          </summary>
          <div className="sectionHeader compactSectionHeader">
            <div>
              <h3>{`Edit scores by ${areaSingularLower}`}</h3>
              <p className="small muted">
                Enter manual totals or correct live target results in Field Mode.
              </p>
            </div>
          </div>
          <p className="scoreEditorLegend">
            <span className="liveScoreBadge">LIVE</span>
            values are calculated from target results; other values are editable totals.
          </p>
          <div className="scoreCardGrid" aria-label={`${areaLabel} score entry cards`}>
            {validShooters.length === 0 ? (
              <div className="emptyScoreCard" role="status">
                Add at least one shooter.
              </div>
            ) : (
              validShooters.map((shooter, shooterIndex) => {
                const shooterTotal = totalFor(shooter, targetResults);
                const postColumnCount = Math.min(5, postNumbers.length);
                return (
                  <article className="shooterScoreCard" key={shooter.localId}>
                    <div className="shooterScoreCardHeader">
                      <h4>{shooter.displayName}</h4>
                      <div
                        className="shooterScoreTotal"
                        aria-label={`${shooter.displayName} total score ${shooterTotal} of ${sheetTotalTargets}`}
                      >
                        <span>Total</span>
                        <strong>{shooterTotal} / {sheetTotalTargets}</strong>
                      </div>
                    </div>
                    <div
                      className="shooterPostGrid"
                      style={{ "--score-post-columns": postColumnCount } as CSSProperties}
                    >
                      {postNumbers.map((post, index) => {
                        const scoreIndex = shooterIndex * numberOfPosts + index;
                        const isLiveScore = hasTargetResults(
                          targetResults,
                          shooter.localId,
                          post,
                        );
                        const inputLabel = `${shooter.displayName} ${areaSingularLower} ${post}${isLiveScore ? ", calculated from live target results" : ""}`;
                        return (
                          <div
                            className={`shooterPostCell${isLiveScore ? " liveCalculated" : ""}`}
                            key={post}
                          >
                            <div className="shooterPostCellHeader">
                              <span>{`${areaSingular.charAt(0)}${post}`}</span>
                              {isLiveScore && (
                                <span className="liveScoreBadge" aria-label="Calculated from live target results">
                                  LIVE
                                </span>
                              )}
                            </div>
                            <input
                              aria-label={inputLabel}
                              data-score-index={scoreIndex}
                              value={
                                displayedPostScore(
                                  shooter,
                                  index,
                                  targetResults,
                                ) || ""
                              }
                              onChange={(event) =>
                                updateScore(
                                  shooter.localId,
                                  index,
                                  event.target.value,
                                )
                              }
                              disabled={isLiveScore}
                              title={
                                isLiveScore
                                  ? "Calculated from live target results"
                                  : `Manual ${areaSingularLower}-total score`
                              }
                              onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                  event.preventDefault();
                                  focusNextScoreField(scoreIndex);
                                }
                              }}
                              type="number"
                              min="0"
                              max={expectedTargetsPerPost[index]}
                              inputMode="numeric"
                              enterKeyHint="next"
                              pattern="[0-9]*"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </details>

        </div>}
        {err && <div className="error">{err}</div>}
        {savedMessage && <div className="successMessage">{savedMessage}</div>}
        <div className="localAutosaveStatus" role="status">
          <span>{syncStatusMessage}</span>
          {canRetryConnection && (
            <button
              type="button"
              className="secondary smallButton"
              onClick={retryScoreSheetConnection}
              disabled={saving}
            >
              {localSaveStatus === "local_save_failed" ? "Retry local save" : syncActionLabel(localSaveStatus)}
            </button>
          )}
        </div>
        <div className="btns stackedOnMobile">
          {!lifecycleReadOnly && <button type="button" onClick={() => save()} disabled={saving || recoveryBlocksSync}>
            {saving ? "Saving..." : `Save ${areaLabel} Score Sheet`}
          </button>}
          {isCompetition && !lifecycleReadOnly && !isNew && <button type="button" className="secondary" disabled={recoveryBlocksSync} onClick={() => { setAllowIncompleteFinalization(false); setShowFinalizationReview(true); }}>Review &amp; finalize</button>}
          <Link href="/dashboard" className="button secondary">
            Dashboard
          </Link>
        </div>

        {showFinalizationReview && isCompetition && !lifecycleReadOnly && typeof document !== "undefined" && createPortal(
          <div className="competitionFinalizationBackdrop" role="presentation">
            <section className="card competitionFinalizationDialog" role="dialog" aria-modal="true" aria-labelledby="finalize-heading" tabIndex={-1} ref={finalizationDialogRef}>
              <div className="sectionHeader compactSectionHeader"><div><p className="eyebrow">Competition result</p><h3 id="finalize-heading">Review &amp; finalize</h3></div><button type="button" className="secondary smallButton" onClick={() => setShowFinalizationReview(false)} disabled={saving}>Close</button></div>
              <div className="competitionFinalizationScroll">
                <div className="resultsSummaryMeta"><div><span>Competition</span><strong>{title}</strong></div><div><span>Date</span><strong>{formatTitleDate(sessionDate)}</strong></div><div><span>Discipline</span><strong>{discipline}</strong></div><div><span>Scored targets</span><strong>{reviewCoverage.scored}</strong></div><div><span>Unscored targets</span><strong>{reviewCoverage.unscored}</strong></div></div>
                {rankedShooters.map((shooter) => <div className="subcard" key={shooter.localId}><strong>{shooter.name} · {totalFor(shooter, targetResults)}/{sheetTotalTargets}</strong><p className="small muted">{postNumbers.map((post) => `${areaSingular} ${post}: ${displayedPostScore(shooter, post - 1, targetResults)}/${expectedTargetsPerPost[post - 1]}`).join(" · ")}</p></div>)}
                <p><strong>{reviewCoverage.complete ? "Complete" : `Incomplete — ${reviewCoverage.unscored} targets remain unscored`}</strong></p>
                {reviewCoverage.unscored > 0 && <label className="checkboxRow"><input type="checkbox" checked={allowIncompleteFinalization} onChange={(event) => setAllowIncompleteFinalization(event.target.checked)} /> Finalize with incomplete targets</label>}
                {finalizationBlockReason && <div className="error">{finalizationBlockReason}</div>}
              </div>
              <div className="btns"><button type="button" onClick={finalizeCompetition} disabled={saving || Boolean(finalizationBlockReason) || (reviewCoverage.unscored > 0 && !allowIncompleteFinalization)}>{saving ? "Finalizing..." : "Finalize result"}</button><button type="button" className="secondary" onClick={() => setShowFinalizationReview(false)} disabled={saving}>Cancel</button></div>
            </section>
          </div>, document.body,
        )}
      </div>
    </main>
  );
}
