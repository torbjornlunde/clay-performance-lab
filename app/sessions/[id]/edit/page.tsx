"use client";

import { SessionDataUse } from "@/app/components/SessionDataUse";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  DISCIPLINE_OPTIONS,
  isCompactDiscipline,
  isOrdinaryLeirduesti,
} from "@/lib/disciplines";
import {
  getExpectedPresentationRows,
  getPresentationLabel,
} from "@/lib/fitasc/compakSchemes";
import {
  defaultStartPlateForShooter,
  getSchemeOptions,
  plateRotation,
} from "@/lib/fitasc/schemes";
import { presentationOverrideOptions } from "@/lib/misses/presentation";
import { EquipmentUsedSelector } from "@/app/components/EquipmentUsedSelector";
import { type EquipmentSelection } from "@/lib/equipment/logSnapshots";
import { supabase } from "@/lib/supabase/client";
import { normalizeDefaultPostFormat, postFormatOptions } from "@/lib/targets/postSetupState";
import { prioritizedDisciplineOptions } from "@/lib/profile";
import { CompakCourseProgrammeFields } from "@/app/components/CompakCourseProgrammeFields";
import { deriveCompakDetailMode, validateCompakCourse, type CompakConflictResolution, type CompakDetailMode, type CompakProgrammeType } from "@/lib/fitasc/compakProgramme";

type Session = {
  data_origin?: "actual" | "test" | "demo";
  id: string;
  name: string;
  discipline: string;
  session_type: string;
  shooting_format: string | null;
  course_count: number | null;
  total_targets: number | null;
  sporttrap_series_count?: number | null;
  post_count?: number | null;
  targets_per_post?: number | null;
  default_post_format?: string | null;
  leirdue_result_url: string | null;
  shooting_ground: string | null;
  competition_date: string | null;
  own_score: number | null;
  winning_score: number | null;
  notes: string | null;
  import_log?: string | null;
  import_metadata?: Record<string, any>;
  equipment_weapon_id?: string | null;
  equipment_ammunition_profile_id?: string | null;
  equipment_snapshot?: any;
};

type CourseSetup = {
  id?: string;
  courseNumber: number;
  scheme: number | null;
  detailMode: CompakDetailMode;
  rememberedProgramme: CompakProgrammeType | null;
  conflictResolution: CompakConflictResolution | null;
  shooterNumber: number;
  startPlate: number;
};

type CourseOverride = {
  course_number: number;
  plate_number: number | null;
  event_number: number | null;
  base_presentation: string | null;
  actual_presentation: string | null;
};

type CourseRow = {
  id: string;
  course_number: number;
  fitasc_scheme: number | null;
  compak_programme_type: CompakProgrammeType | null;
  compak_conflict_resolution: CompakConflictResolution | null;
  shooter_number: number | null;
  start_plate: number | null;
};

function makeCourses(count: number, old: CourseSetup[]): CourseSetup[] {
  return Array.from({ length: count }, (_, i) =>
    old[i]
      ? { ...old[i], courseNumber: i + 1 }
      : { courseNumber: i + 1, scheme: null, detailMode: "unknown", rememberedProgramme: null, conflictResolution: null, shooterNumber: 1, startPlate: 1 },
  );
}

export default function EditSessionPage() {
  const params = useParams();
  const router = useRouter();
  const schemes = useMemo(() => getSchemeOptions(), []);
  const sessionId = typeof params?.id === "string" ? params.id : "";
  const [loaded, setLoaded] = useState(false);
  const [sessionLoaded, setSessionLoaded] = useState(false);
  const [name, setName] = useState("");
  const [discipline, setDiscipline] = useState("");
  const disciplineOptions = useMemo(() => prioritizedDisciplineOptions(DISCIPLINE_OPTIONS, discipline ? [discipline] : []), [discipline]);
  const [sessionType, setSessionType] = useState("Training");
  const [format, setFormat] = useState("Inline");
  const [count, setCount] = useState(1);
  const [courses, setCourses] = useState<CourseSetup[]>([]);
  const [courseOverrides, setCourseOverrides] = useState<CourseOverride[]>([]);
  const [sporttrapSeriesCount, setSporttrapSeriesCount] = useState(1);
  const [leirduestiPostCount, setLeirduestiPostCount] = useState(5);
  const [targetsPerPost, setTargetsPerPost] = useState("10");
  const [defaultPostFormat, setDefaultPostFormat] = useState("5 pairs");
  const [competitionDate, setCompetitionDate] = useState("");
  const [shootingGround, setShootingGround] = useState("");
  const [leirdueResultUrl, setLeirdueResultUrl] = useState("");
  const [ownScore, setOwnScore] = useState("");
  const [winningScore, setWinningScore] = useState("");
  const [originalImported, setOriginalImported] = useState<Session | null>(null);
  const [dataOrigin, setDataOrigin] = useState<"actual" | "test" | "demo">("actual");
  const [notes, setNotes] = useState("");
  const [isResultOnlyImport, setIsResultOnlyImport] = useState(false);
  const [advancedSetupEnabled, setAdvancedSetupEnabled] = useState(true);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [equipmentSelection, setEquipmentSelection] = useState<EquipmentSelection>({ weaponId: "", ammunitionId: "", includeChokes: true });
  const [equipmentSnapshot, setEquipmentSnapshot] = useState<any>(null);

  const load = useCallback(async () => {
    setLoaded(false);
    setSessionLoaded(false);
    setErr("");

    if (!sessionId) {
      setErr("Invalid session id in route.");
      setLoaded(true);
      return;
    }

    const { data: u, error: authError } = await supabase.auth.getUser();
    if (authError) {
      setErr(authError.message);
      setLoaded(true);
      return;
    }
    if (!u.user) {
      router.push("/login");
      return;
    }

    const { data: baseSession, error: sessionError } = await supabase
      .from("sessions")
      .select(
        "id,name,discipline,session_type,shooting_format,course_count,total_targets,leirdue_result_url,shooting_ground,competition_date,own_score,winning_score,notes,import_log,import_metadata,data_origin,equipment_weapon_id,equipment_ammunition_profile_id,equipment_snapshot",
      )
      .eq("id", sessionId)
      .maybeSingle<Session>();

    if (sessionError) {
      setErr(sessionError.message);
      setLoaded(true);
      return;
    }

    if (!baseSession) {
      setErr("Session not found");
      setLoaded(true);
      return;
    }

    const { data: optionalSession } = await supabase
      .from("sessions")
      .select(
        "sporttrap_series_count,post_count,targets_per_post,default_post_format",
      )
      .eq("id", sessionId)
      .maybeSingle<
        Pick<
          Session,
          | "sporttrap_series_count"
          | "post_count"
          | "targets_per_post"
          | "default_post_format"
        >
      >();

    const session: Session = { ...baseSession, ...(optionalSession || {}) };

    const { data: courseRows, error: courseError } = await supabase
      .from("session_courses")
      .select("id,course_number,fitasc_scheme,compak_programme_type,compak_conflict_resolution,shooter_number,start_plate")
      .eq("session_id", sessionId)
      .order("course_number")
      .returns<CourseRow[]>();

    if (courseError) {
      setErr(courseError.message);
      setLoaded(true);
      return;
    }

    const { data: overrideRows } = await supabase
      .from("session_course_overrides")
      .select(
        "course_number,plate_number,event_number,base_presentation,actual_presentation",
      )
      .eq("session_id", sessionId)
      .returns<CourseOverride[]>();

    const resultOnlyImport = Boolean(
      session.session_type === "Competition" &&
        session.own_score !== null &&
        (session.leirdue_result_url || session.notes?.toLowerCase().includes("source: leirdue_net")) &&
        (courseRows || []).length === 0,
    );

    const sporttrapSeries =
      session.sporttrap_series_count ||
      (session.discipline === "Sporttrap" && session.total_targets
        ? Math.max(Math.round(session.total_targets / 25), 1)
        : 1);
    const isLeirduesti = isOrdinaryLeirduesti(session.discipline);
    const leirduestiPosts =
      session.post_count ||
      session.course_count ||
      Math.max(courseRows?.length || 0, 5);
    const leirduestiTargetsPerPost =
      session.targets_per_post ||
      (session.total_targets && leirduestiPosts
        ? Math.max(Math.round(session.total_targets / leirduestiPosts), 1)
        : 10);
    const nextCount =
      session.discipline === "Sporttrap"
        ? 1
        : isLeirduesti
          ? leirduestiPosts
          : session.course_count || Math.max(courseRows?.length || 0, 1);
    const mappedCourses = (courseRows || []).map((course) => ({
      id: course.id,
      courseNumber: course.course_number,
      scheme: course.fitasc_scheme,
      detailMode: deriveCompakDetailMode(course.fitasc_scheme, course.compak_programme_type),
      rememberedProgramme: course.compak_programme_type,
      conflictResolution: course.compak_conflict_resolution,
      shooterNumber: course.shooter_number || 1,
      startPlate:
        course.start_plate ||
        defaultStartPlateForShooter(course.shooter_number || 1),
    }));

    setName(session.name || "");
    setDiscipline(session.discipline || "Other");
    setSessionType(session.session_type || "Training");
    setFormat(session.shooting_format || "Inline");
    setCount(nextCount);
    setLeirduestiPostCount(isLeirduesti ? leirduestiPosts : nextCount);
    setTargetsPerPost(String(leirduestiTargetsPerPost));
    setDefaultPostFormat(normalizeDefaultPostFormat(session.default_post_format));
    setCourses(makeCourses(nextCount, mappedCourses));
    setCourseOverrides(overrideRows || []);
    setSporttrapSeriesCount(sporttrapSeries);
    setCompetitionDate((session.competition_date || "").slice(0, 10));
    setShootingGround(session.shooting_ground || "");
    setLeirdueResultUrl(session.leirdue_result_url || "");
    setOriginalImported(session);
    setNotes(session.notes || "");
    setDataOrigin(session.data_origin || "actual");
    setEquipmentSelection({ weaponId: session.equipment_weapon_id || "", ammunitionId: session.equipment_ammunition_profile_id || "", includeChokes: true });
    setEquipmentSnapshot(session.equipment_snapshot || null);
    setIsResultOnlyImport(resultOnlyImport);
    setAdvancedSetupEnabled(!resultOnlyImport);
    setOwnScore(
      session.own_score === null || session.own_score === undefined
        ? ""
        : String(session.own_score),
    );
    setWinningScore(
      session.winning_score === null || session.winning_score === undefined
        ? ""
        : String(session.winning_score),
    );
    setSessionLoaded(true);
    setLoaded(true);
  }, [router, sessionId]);

  useEffect(() => {
    load();
  }, [load]);

  function setCourseCount(n: number) {
    setCount(n);
    setCourses((c) => makeCourses(n, c));
  }

  function setPostCount(n: number) {
    setLeirduestiPostCount(n);
    setCount(n);
    setCourses((c) => makeCourses(n, c));
  }

  function updateCourse(i: number, update: Partial<CourseSetup>) {
    setCourses((c) => c.map((x, idx) => (idx === i ? { ...x, ...update } : x)));
  }

  function overrideValue(
    courseNumber: number,
    plateNumber: number,
    eventNumber: number,
    basePresentation: string,
  ) {
    const override = courseOverrides.find(
      (item) =>
        item.course_number === courseNumber &&
        item.plate_number === plateNumber &&
        item.event_number === eventNumber,
    );
    return override?.actual_presentation || "Use scheme default";
  }

  function updateOverride(
    courseNumber: number,
    plateNumber: number,
    eventNumber: number,
    basePresentation: string,
    actualPresentation: string,
  ) {
    setCourseOverrides((items) => {
      const rest = items.filter(
        (item) =>
          !(
            item.course_number === courseNumber &&
            item.plate_number === plateNumber &&
            item.event_number === eventNumber
          ),
      );
      if (actualPresentation === "Use scheme default") return rest;
      return [
        ...rest,
        {
          course_number: courseNumber,
          plate_number: plateNumber,
          event_number: eventNumber,
          base_presentation: basePresentation,
          actual_presentation: actualPresentation,
        },
      ];
    });
  }

  async function save() {
    setErr("");
    setSaving(true);

    if (!sessionLoaded || !sessionId) {
      setErr("Session has not loaded yet.");
      setSaving(false);
      return;
    }

    const isSporttrap = discipline === "Sporttrap";
    const isCompak = isCompactDiscipline(discipline);
    const isLeirduesti = isOrdinaryLeirduesti(discipline);
    const targetsPerPostNumber = Number(targetsPerPost) || 10;
    const programmeError = isCompak ? courses.map((course) => validateCompakCourse({ isCompak, detailMode: course.detailMode, scheme: course.scheme, rememberedProgramme: course.rememberedProgramme, conflictResolution: course.conflictResolution, schemePresentations: course.scheme ? getExpectedPresentationRows(course.scheme) : null })).find(Boolean) : null;
    if (programmeError) { setErr(programmeError); setSaving(false); return; }

    const correctedFields = new Set<string>(Array.isArray(originalImported?.import_metadata?.correctedFields) ? originalImported.import_metadata.correctedFields : []);
    const currentValues: Record<string, unknown> = {ownScore:ownScore === "" ? null : Number(ownScore),winningScore:winningScore === "" ? null : Number(winningScore),name:name.trim(),discipline,date:competitionDate || null,shootingGround:shootingGround.trim() || null};
    const savedValues: Record<string,unknown> = {ownScore:originalImported?.own_score,winningScore:originalImported?.winning_score,name:originalImported?.name,discipline:originalImported?.discipline,date:originalImported?.competition_date,shootingGround:originalImported?.shooting_ground};
    if(originalImported?.import_log || isResultOnlyImport) for(const field of Object.keys(currentValues)) if(currentValues[field]!==savedValues[field]) correctedFields.add(field);
    const importMetadataPatch = originalImported?.import_log || isResultOnlyImport ? {import_metadata:{...originalImported?.import_metadata,correctedFields:[...correctedFields]}} : {};
    if (isResultOnlyImport && !advancedSetupEnabled) {
      const { error: basicError } = await supabase
        .from("sessions")
        .update({
          name: name.trim() || "Unnamed result",
          discipline,
          session_type: "Competition",
          competition_date: competitionDate || null,
          shooting_ground: shootingGround.trim() || null,
          own_score: ownScore === "" ? null : Number(ownScore),
          winning_score: winningScore === "" ? null : Number(winningScore),
          leirdue_result_url: leirdueResultUrl.trim() || null,
          notes: notes.trim() || null,
          data_origin: dataOrigin,
          ...importMetadataPatch,
          equipment_weapon_id: equipmentSelection.weaponId || null,
          equipment_ammunition_profile_id: Array.isArray(equipmentSnapshot?.ammunitions) && equipmentSnapshot.ammunitions.length > 1 ? null : equipmentSelection.ammunitionId || null,
          equipment_snapshot: equipmentSnapshot,
        })
        .eq("id", sessionId);

      if (basicError) {
        setErr(basicError.message);
        setSaving(false);
        return;
      }

      if (!isCompak) {
        const { error: normalizeCourseError } = await supabase
          .from("session_courses")
          .update({ fitasc_scheme: null, compak_programme_type: null, compak_conflict_resolution: null })
          .eq("session_id", sessionId);
        if (normalizeCourseError) {
          setErr(normalizeCourseError.message);
          setSaving(false);
          return;
        }
      }

      router.push(`/sessions/${sessionId}`);
      return;
    }

    const { error: sessionError } = await supabase
      .from("sessions")
      .update({
        name: name.trim() || "Unnamed session",
        discipline,
        session_type: sessionType,
        shooting_format: isCompak
          ? format
          : isSporttrap
            ? "Sporttrap"
            : isLeirduesti
              ? "Post-based"
              : null,
        course_count: isCompak
          ? count
          : isSporttrap
            ? 1
            : isLeirduesti
              ? leirduestiPostCount
              : null,
        sporttrap_series_count: isSporttrap ? sporttrapSeriesCount : null,
        total_targets: isCompak
          ? count * 25
          : isSporttrap
            ? sporttrapSeriesCount * 25
            : isLeirduesti
              ? leirduestiPostCount * targetsPerPostNumber
              : null,
        post_count: isLeirduesti ? leirduestiPostCount : null,
        targets_per_post: isLeirduesti ? targetsPerPostNumber : null,
        default_post_format: isLeirduesti ? defaultPostFormat : null,
        competition_date: competitionDate || null,
        shooting_ground: shootingGround.trim() || null,
        own_score: ownScore === "" ? null : Number(ownScore),
        winning_score: winningScore === "" ? null : Number(winningScore),
        leirdue_result_url: leirdueResultUrl.trim() || null,
        notes: notes.trim() || null,
          data_origin: dataOrigin,
          ...importMetadataPatch,
        equipment_weapon_id: equipmentSelection.weaponId || null,
        equipment_ammunition_profile_id: Array.isArray(equipmentSnapshot?.ammunitions) && equipmentSnapshot.ammunitions.length > 1 ? null : equipmentSelection.ammunitionId || null,
        equipment_snapshot: equipmentSnapshot,
      })
      .eq("id", sessionId);

    if (sessionError) {
      setErr(sessionError.message);
      setSaving(false);
      return;
    }

    if (!isCompak) {
      const { error: normalizeCourseError } = await supabase
        .from("session_courses")
        .update({ fitasc_scheme: null, compak_programme_type: null, compak_conflict_resolution: null })
        .eq("session_id", sessionId);
      if (normalizeCourseError) {
        setErr(normalizeCourseError.message);
        setSaving(false);
        return;
      }
    }

    if (isCompak) {
      const { error: deleteOverrideError } = await supabase
        .from("session_course_overrides")
        .delete()
        .eq("session_id", sessionId);
      if (deleteOverrideError) {
        setErr(deleteOverrideError.message);
        setSaving(false);
        return;
      }
      const overrideRows = courseOverrides.map((override) => ({
        session_id: sessionId,
        course_number: override.course_number,
        plate_number: override.plate_number,
        event_number: override.event_number,
        base_presentation: override.base_presentation,
        actual_presentation: override.actual_presentation,
        updated_at: new Date().toISOString(),
      }));
      if (overrideRows.length > 0) {
        const { error } = await supabase
          .from("session_course_overrides")
          .upsert(overrideRows, {
            onConflict: "session_id,course_number,plate_number,event_number",
          });
        if (error) {
          setErr(error.message);
          setSaving(false);
          return;
        }
      }
    }

    if (isCompak || isSporttrap || isLeirduesti) {
      const rows = isSporttrap
        ? makeCourses(1, courses)
        : isLeirduesti
          ? makeCourses(leirduestiPostCount, courses)
          : courses;
      for (const course of rows) {
        const row = {
          session_id: sessionId,
          course_number: course.courseNumber,
          fitasc_scheme: isCompak ? course.scheme : null,
          compak_programme_type: isCompak ? course.rememberedProgramme : null,
          compak_conflict_resolution: isCompak ? course.conflictResolution : null,
          shooter_number:
            isSporttrap || (isCompak && format === "Squad")
              ? course.shooterNumber
              : null,
          start_plate:
            isCompak && format === "Squad" ? course.startPlate : null,
        };

        if (course.id) {
          const { error } = await supabase
            .from("session_courses")
            .update(row)
            .eq("id", course.id)
            .eq("session_id", sessionId);
          if (error) {
            setErr(error.message);
            setSaving(false);
            return;
          }
        } else {
          const { data, error } = await supabase
            .from("session_courses")
            .insert(row)
            .select("id")
            .single();
          if (error || !data) {
            setErr(error?.message || "Could not add course.");
            setSaving(false);
            return;
          }
        }
      }
    }

    router.push(`/sessions/${sessionId}`);
  }

  if (!loaded) {
    return (
      <main>
        <div className="card">Loading...</div>
      </main>
    );
  }

  if (!sessionLoaded) {
    return (
      <main>
        <div className="card">
          <h2>Edit setup</h2>
          {err && <div className="error">{err}</div>}
          <div className="btns">
          <Link className="button secondary" href="/dashboard">
            Dashboard
          </Link>
          <Link className="button secondary" href="/results">
            Back to results
          </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main>
      <div className="card">
        <h2>{isResultOnlyImport ? "Edit result details" : "Edit setup"}</h2>
        {isResultOnlyImport ? (
          <div className="notice small">
            This is a result-only Leirdue.net import. You can update the basic result details without adding courses, layouts, FITASC schemes or detailed misses.
          </div>
        ) : null}
        <label>Session name</label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Session name"
        />
        <label>Date</label>
        <input
          className="compactDateInput"
          value={competitionDate}
          onChange={(e) => setCompetitionDate(e.target.value)}
          type="date"
        />
        <label>Shooting ground</label>
        <input
          value={shootingGround}
          onChange={(e) => setShootingGround(e.target.value)}
          placeholder="Kismul, Karmøy, Stavanger..."
        />
        <label>Leirdue.net result URL</label>
        <input
          value={leirdueResultUrl}
          onChange={(e) => setLeirdueResultUrl(e.target.value)}
          placeholder="Optional"
          type="url"
        />
        <div className="row">
          <div>
            <label>Discipline</label>
            <select
              value={discipline}
              onChange={(e) => setDiscipline(e.target.value)}
            >
              {disciplineOptions.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </div>
          <div>
            <label>Session type</label>
            <select
              value={sessionType}
              onChange={(e) => setSessionType(e.target.value)}
            >
              <option>Training</option>
              <option>Competition</option>
            </select>
          </div>
          {(!isResultOnlyImport || advancedSetupEnabled) && isCompactDiscipline(discipline) && (
            <div>
              <label>Shooting format</label>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value)}
              >
                <option>Inline</option>
                <option>Squad</option>
              </select>
            </div>
          )}
        </div>
        {(sessionType === "Competition" || ownScore || winningScore) && (
          <div className="subcard">
            <h3>Competition result</h3>
            <p className="small muted">
              Own score is optional if you log all misses. Winning score is
              needed for performance percentage.
            </p>
            <div className="row">
              <div>
                <label>Own score</label>
                <input
                  value={ownScore}
                  onChange={(e) => setOwnScore(e.target.value)}
                  type="number"
                  min="0"
                  inputMode="numeric"
                />
              </div>
              <div>
                <label>Winning score</label>
                <input
                  value={winningScore}
                  onChange={(e) => setWinningScore(e.target.value)}
                  type="number"
                  min="0"
                  inputMode="numeric"
                />
              </div>
            </div>
          </div>
        )}

        {Array.isArray(equipmentSnapshot?.ammunitions) && equipmentSnapshot.ammunitions.length > 1 ? (
          <div className="compactNotice">Multiple ammunition types are recorded. <Link href={`/sessions/${sessionId}#competition-context`}>Edit equipment on the result page</Link>.</div>
        ) : <EquipmentUsedSelector
          value={equipmentSelection}
          suggestDefaults={!isResultOnlyImport}
          onChange={(selection, snapshot) => { setEquipmentSelection(selection); setEquipmentSnapshot(snapshot); }}
        />}
        <SessionDataUse value={dataOrigin} onChange={setDataOrigin} />
        {(!isResultOnlyImport || originalImported?.import_log) && <><label>Notes</label><textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional notes" /></>}
        {isResultOnlyImport ? (
          <details className="optionalDetails advancedSetupDetails" open={advancedSetupEnabled} onToggle={(event) => setAdvancedSetupEnabled(event.currentTarget.open)}>
            <summary>Advanced shooting setup</summary>
            <p className="small muted">
              Optional. Open this only if you want to turn this result-only entry into a detailed session with courses, layouts or target setup.
            </p>
          </details>
        ) : null}
        {(!isResultOnlyImport || advancedSetupEnabled) && discipline === "Sporttrap" && (
          <div className="subcard" id="sporttrap-setup">
            <h3>Sporttrap setup</h3>
            <p className="small muted">
              Each 25-target series uses the fixed Sporttrap program. Total
              targets: {sporttrapSeriesCount * 25}.
            </p>
            <label>Number of 25-target series</label>
            <select
              value={sporttrapSeriesCount}
              onChange={(e) => setSporttrapSeriesCount(Number(e.target.value))}
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <label>Shooter / stand number</label>
            <select
              value={courses[0]?.shooterNumber || 1}
              onChange={(e) =>
                updateCourse(0, { shooterNumber: Number(e.target.value) })
              }
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
        )}
        {(!isResultOnlyImport || advancedSetupEnabled) && isCompactDiscipline(discipline) && (
          <section id="course-setup" className="courseSetupSection">
            <h3>Courses and schemes</h3>
            <p className="small muted">Select schemes from the built-in FITASC programmes. Shooter and start plate fields appear for squad rotation.</p>
            <label>Number of courses/layouts</label>
            <select
              value={count}
              onChange={(e) => setCourseCount(Number(e.target.value))}
            >
              {[1, 2, 3, 4, 5, 6, 8].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            {courses.map((course, i) => (
              <div className="subcard" key={course.courseNumber}>
                <h3>Course {course.courseNumber}</h3>
                <CompakCourseProgrammeFields course={course} schemes={schemes} onChange={(update) => updateCourse(i, update)} />

                <details className="optionalDetails" hidden={!course.scheme}>
                  <summary>Course overrides</summary>
                  <p className="small muted">
                    Keep scheme data unchanged, but override the actual
                    presentation if a pair was shot differently.
                  </p>
                  {[1, 2, 3, 4, 5].map((plateNumber) =>
                    getExpectedPresentationRows(course.scheme || 0).map(
                      (presentation, eventIndex) => {
                        const basePresentation =
                          getPresentationLabel(presentation);
                        const eventNumber = eventIndex + 1;
                        return (
                          <div
                            className="row compactLogRow"
                            key={`${course.courseNumber}-${plateNumber}-${eventNumber}`}
                          >
                            <div>
                              <label>
                                Plate {plateNumber} · Row {eventNumber}
                              </label>
                              <span className="pill">
                                Scheme: {basePresentation}
                              </span>
                            </div>
                            <div>
                              <label>Actual presentation</label>
                              <select
                                value={overrideValue(
                                  course.courseNumber,
                                  plateNumber,
                                  eventNumber,
                                  basePresentation,
                                )}
                                onChange={(e) =>
                                  updateOverride(
                                    course.courseNumber,
                                    plateNumber,
                                    eventNumber,
                                    basePresentation,
                                    e.target.value,
                                  )
                                }
                              >
                                {presentationOverrideOptions.map((option) => (
                                  <option key={option}>{option}</option>
                                ))}
                              </select>
                            </div>
                          </div>
                        );
                      },
                    ),
                  )}
                </details>
                {format === "Squad" && (
                  <>
                    <div className="row">
                      <div>
                        <label>Shooter number</label>
                        <select
                          value={course.shooterNumber}
                          onChange={(e) => {
                            const shooterNumber = Number(e.target.value);
                            updateCourse(i, {
                              shooterNumber,
                              startPlate:
                                defaultStartPlateForShooter(shooterNumber),
                            });
                          }}
                        >
                          {[1, 2, 3, 4, 5, 6].map((n) => (
                            <option key={n}>{n}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label>Starting plate</label>
                        <select
                          value={course.startPlate}
                          onChange={(e) =>
                            updateCourse(i, {
                              startPlate: Number(e.target.value),
                            })
                          }
                        >
                          {[1, 2, 3, 4, 5].map((n) => (
                            <option key={n}>{n}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <p className="small muted">
                      Rotation: {plateRotation(course.startPlate).join(" → ")}
                    </p>
                  </>
                )}
              </div>
            ))}
          </section>
        )}
        {(!isResultOnlyImport || advancedSetupEnabled) && isOrdinaryLeirduesti(discipline) && (
          <div className="subcard">
            <h3>Leirduesti setup</h3>
            <p className="small muted">
              Standard leirduesti is often 5 pairs per post, normally 10
              targets, but this can be adjusted. Total targets:{" "}
              {leirduestiPostCount * (Number(targetsPerPost) || 0)}.
            </p>
            <div className="row">
              <div>
                <label>Number of posts</label>
                <select
                  value={leirduestiPostCount}
                  onChange={(e) => setPostCount(Number(e.target.value))}
                >
                  {[4, 5, 6, 7, 8, 10, 12].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label>Targets per post</label>
                <input
                  value={targetsPerPost}
                  onChange={(e) => setTargetsPerPost(e.target.value)}
                  type="number"
                  min="1"
                  inputMode="numeric"
                />
              </div>
            </div>
            <label>Default post format</label>
            <select
              value={defaultPostFormat}
              onChange={(e) => setDefaultPostFormat(e.target.value)}
            >
              {postFormatOptions(defaultPostFormat).map((format) => (
                <option key={format} value={format}>{format}</option>
              ))}
            </select>
          </div>
        )}
        {err && <div className="error">{err}</div>}
        <div className="btns">
          <button onClick={save} disabled={saving || !sessionLoaded || !loaded}>
            {saving ? "Saving..." : isResultOnlyImport && !advancedSetupEnabled ? "Save result details" : "Save setup"}
          </button>
          <Link
            className="button secondary"
            href={sessionId ? `/sessions/${sessionId}` : "/dashboard"}
          >
            Back to result
          </Link>
          <Link className="button secondary" href="/results">
            Back to results
          </Link>
        </div>
      </div>
    </main>
  );
}
