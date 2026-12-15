"use client";

import { DuplicateResultReview, useDuplicateResultReview } from "@/app/components/DuplicateResultReview";

import { SessionDataUse } from "@/app/components/SessionDataUse";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { serializeQuickScoreNotes } from "@/lib/quick-score/metadata";
import { buildQuickScoreDraft, MAX_QUICK_SCORE_COURSES } from "@/lib/quick-score/validation";
import { EquipmentUsedSelector } from "@/app/components/EquipmentUsedSelector";
import { supabase } from "@/lib/supabase/client";
import { type EquipmentSelection } from "@/lib/equipment/logSnapshots";
import { userFacingSaveError } from "@/lib/userFacingErrors";
import { DISCIPLINE_OPTIONS } from "@/lib/disciplines";
import { normalizeDisciplines, prioritizedDisciplineOptions, type ShooterProfile } from "@/lib/profile";


type EntryMode = "hits" | "misses";

export default function QuickCompetitionScorePage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [competitionDate, setCompetitionDate] = useState(new Date().toISOString().slice(0, 10));
  const [discipline, setDiscipline] = useState("Leirduesti");
  const [totalTargets, setTotalTargets] = useState("100");
  const [courseCount, setCourseCount] = useState("4");
  const [targetsPerCourse, setTargetsPerCourse] = useState("25");
  const [startCourse, setStartCourse] = useState("1");
  const [location, setLocation] = useState("");
  const [dataOrigin, setDataOrigin] = useState<"actual"|"test"|"demo">("actual");
  const [notes, setNotes] = useState("");
  const [entryMode, setEntryMode] = useState<EntryMode>("hits");
  const [courseTargets, setCourseTargets] = useState<Record<number, string>>({});
  const [entries, setEntries] = useState<Record<number, string>>({});
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [equipmentSelection, setEquipmentSelection] = useState<EquipmentSelection>({ weaponId: "", ammunitionId: "", includeChokes: true });
  const [equipmentSnapshot, setEquipmentSnapshot] = useState<any>(null);
  const [myDisciplines, setMyDisciplines] = useState<string[]>([]);
  const [shooterCountry, setShooterCountry] = useState("");
  const disciplineOptions = useMemo(() => prioritizedDisciplineOptions(DISCIPLINE_OPTIONS, myDisciplines, shooterCountry), [myDisciplines, shooterCountry]);

  const duplicateReview = useDuplicateResultReview({name,competition_date:competitionDate,discipline,data_origin:dataOrigin}, {entries,courseTargets,totalTargets,courseCount});

  useEffect(() => {
    let active = true;
    async function loadProfileDisciplines() {
      const { data: userData } = await supabase.auth.getUser();
      if (!active || !userData.user) return;
      const { data } = await supabase.from("shooter_profiles").select("country,my_disciplines").eq("user_id", userData.user.id).maybeSingle<Pick<ShooterProfile, "country" | "my_disciplines">>();
      if (active) {
        setMyDisciplines(normalizeDisciplines(data?.my_disciplines));
        setShooterCountry(data?.country || "");
      }
    }
    loadProfileDisciplines();
    return () => { active = false; };
  }, []);

  const draft = buildQuickScoreDraft({totalTargets,courseCount,startCourse,targetsPerCourse,courseTargets,entries,entryMode});
  const {targetTotal,postCount,order,rows,calculatedTargets,totalHits,totalMisses,defaultTargets:evenTargets} = draft;

  function updateCourseCount(value: string) {
    setCourseCount(value);
    const count = /^\d+$/.test(value) ? Number(value) : null;
    if(count!==null && count>=1 && count<=MAX_QUICK_SCORE_COURSES && Number(startCourse)>count) setStartCourse("1");
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErr("");
    if (!name.trim() || !competitionDate) {
      setErr("Competition name and date are required.");
      return;
    }
    const submission = draft.submission;
    if (!submission) {
      setErr(draft.errors[0] || "Complete every course/post score before saving.");
      return;
    }
    setSaving(true);
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) {
      router.push("/login");
      return;
    }
    try {
      if (!await duplicateReview.check(u.user.id)) { setSaving(false); return; }
    } catch { setErr("Could not check existing results. Check your connection and try again."); setSaving(false); return; }
    const { data, error } = await supabase.from("sessions").insert({
      user_id: u.user.id,
        data_origin: dataOrigin,
      name: name.trim(),
      discipline,
      session_type: "Competition",
      shooting_format: "Quick score",
      course_count: submission.courseOrder.length,
      total_targets: submission.totalTargets,
      competition_date: competitionDate,
      shooting_ground: location.trim() || null,
      own_score: submission.totalHits,
      winning_score: null,
      notes: serializeQuickScoreNotes({ ...submission, marker: "quick_competition_score", version: 1, resultOnly: true, userNotes: notes }),
      equipment_weapon_id: equipmentSelection.weaponId || null,
      equipment_ammunition_profile_id: equipmentSelection.ammunitionId || null,
      equipment_snapshot: equipmentSnapshot,
    }).select("id").single<{ id: string }>();
    setSaving(false);
    if (error) {
      setErr(userFacingSaveError(error, "Could not save this quick score right now. Try again when online."));
      return;
    }
    router.push(data?.id ? `/sessions/${data.id}?resultSaved=1&context=1#competition-context` : "/results");
  }

  return (
    <main className="container narrow">
      <form className="card quickScoreCard" onSubmit={save}>
        <p className="eyebrow">Quick competition score</p>
        <h2>Result-only competition logging</h2>
        <p className="muted">Log hits or misses per course/post without detailed target setup. Detailed misses and target definitions can be added later.</p>

        <label>Competition name</label>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="NM Leirduesti, Kahn Arms Cup..." required />
        <div className="row">
          <div><label>Date</label><input value={competitionDate} onChange={(e) => setCompetitionDate(e.target.value)} type="date" required /></div>
          <div><label>Discipline</label><select value={discipline} onChange={(e) => setDiscipline(e.target.value)}>{disciplineOptions.map((item) => <option key={item}>{item}</option>)}</select></div>
        </div>
        <div className="row">
          <div><label>Total targets</label><input value={totalTargets} onChange={(e) => setTotalTargets(e.target.value)} type="number" min="1" inputMode="numeric" required /></div>
          <div><label>Courses/posts</label><input value={courseCount} onChange={(e) => updateCourseCount(e.target.value)} type="number" min="1" max={MAX_QUICK_SCORE_COURSES} inputMode="numeric" required /></div>
        </div>
        <div className="row">
          <div><label>Targets per course/post</label><input value={targetsPerCourse} onChange={(e) => setTargetsPerCourse(e.target.value)} type="number" min="1" inputMode="numeric" /></div>
          <div><label>Start course/post</label><input value={startCourse} onChange={(e) => setStartCourse(e.target.value)} type="number" min="1" max={postCount ?? undefined} inputMode="numeric" required /></div>
        </div>
        <label>Location</label><input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Optional" />

        <div className="quickScorePanel">
          <div className="sectionHeader compactSectionHeader"><div><p className="eyebrow">Order</p><h3>Course/post order</h3></div></div>
          <p className="quickOrderLine">{order.join(" → ")}</p>
          <p className={calculatedTargets !== null && calculatedTargets === targetTotal ? "small muted" : "small error"}>Targets assigned: {calculatedTargets ?? "—"} / {targetTotal ?? "—"}</p>
        </div>

        <div className="quickScorePanel">
          <div className="quickEntryHeader">
            <div><p className="eyebrow">Scores</p><h3>Enter {entryMode === "hits" ? "hits" : "misses"} per course/post</h3></div>
            <div className="segmentedControl" aria-label="Entry mode">
              <button type="button" className={entryMode === "hits" ? "activeSegment" : ""} onClick={() => setEntryMode("hits")}>Hits</button>
              <button type="button" className={entryMode === "misses" ? "activeSegment" : ""} onClick={() => setEntryMode("misses")}>Misses</button>
            </div>
          </div>
          <div className="quickScoreList">
            {rows.map((row) => (
              <div className="quickScoreRow" key={row.course}>
                <strong>Course/post {row.course}</strong>
                <label>Targets<input value={courseTargets[row.course] ?? (evenTargets === null ? "" : String(evenTargets))} onChange={(e) => setCourseTargets((items) => ({ ...items, [row.course]: e.target.value }))} type="number" min="1" inputMode="numeric" required /></label>
                <label>{entryMode === "hits" ? "Hits" : "Misses"}<input value={entries[row.course] ?? ""} onChange={(e) => setEntries((items) => ({ ...items, [row.course]: e.target.value }))} type="number" min="0" max={row.targets ?? undefined} inputMode="numeric" required /></label>
                <span className="small muted">{row.hits ?? "—"}/{row.targets ?? "—"} · misses {row.misses ?? "—"}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="quickScoreSummary"><strong>Total score {totalHits ?? "—"} / {calculatedTargets ?? "—"}</strong><span>Misses {totalMisses ?? "—"}</span></div>

        {!draft.submission ? <p className="small muted">Complete every course/post score. Enter 0 explicitly when that is the recorded result.</p> : null}
        <EquipmentUsedSelector
          value={equipmentSelection}
          onChange={(selection, snapshot) => { setEquipmentSelection(selection); setEquipmentSnapshot(snapshot); }}
        />
        <label>Notes</label><textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
        <SessionDataUse value={dataOrigin} onChange={setDataOrigin} />
        <DuplicateResultReview review={duplicateReview} />
        {err && <div className="error">{err}</div>}
        <div className="btns"><button disabled={saving}>{saving ? "Saving..." : "Save quick score"}</button><Link className="button secondary" href="/log-competition">Cancel</Link></div>
      </form>
    </main>
  );
}
