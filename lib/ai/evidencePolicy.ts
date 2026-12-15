import { LAB_INSIGHTS_AI_SECTIONS } from "./labInsightsPrompt";
import type { LabInsightsResult } from "./labInsightsResult";
function object(value:unknown):Record<string,any>{return value && typeof value==="object" && !Array.isArray(value) ? value as Record<string,any> : {};}
function rows(value:unknown):Record<string,any>[] {return Array.isArray(value) ? value.map(object) : [];}
function count(value:unknown):number|null {return typeof value==="number" && Number.isInteger(value) && value>=0 ? value : null;}
export function technicalTestSupported(packet:unknown) {
  const data=object(packet);
  return rows(data.repeatedMissObservations).some(pattern=>typeof pattern.label==="string" && Boolean(pattern.label.trim()) && typeof pattern.discipline==="string" && pattern.discipline!=="Unknown/Other" && count(pattern.totalTargets)!>0 && count(pattern.comparableObservationClays)!>=6 && count(pattern.count)!>=3 && count(pattern.sessionCount)!>=2);
}
/** A saved score is evidence of a result, never authority to exclude a possible cause. */
export function assertNoUnsupportedCausalExclusion(text:string) {
  // Strip explicit negations of the prohibited claim, not the rest of the sentence.
  const claims=text.replace(/\b(?:do(?:es)? not|did not|cannot|can not|can't|doesn't|don't|didn't|never)\s+(?:rule out|exclude|prove)\b/gi,"withholds conclusion about")
    .replace(/\b(?:cannot|can not|can't|do(?:es)? not|don't|doesn't)\s+(?:conclude|establish|say|show)\s+(?:that\s+)?the cause (?:is|was)\b/gi,"withholds causal conclusion about");
  if(/\b(?:this proves|the cause (?:is|was)|you miss(?:ed)? because|misses (?:are|were) caused by)\b/i.test(claims) || /\b(?:is|are)\s+not\s+(?:a|the)\s+(?:primary|key|main)\s+(?:issue|factor|problem|cause)\b/i.test(claims) || /\breduces?\s+(?:the\s+)?likelihood\s+that\b/i.test(claims) || /\b(?:rules? out|excludes?)\s+(?:timing|fatigue|focus|routine)\b/i.test(claims)) throw new Error("Unsupported causal exclusion");
}
/** Useful observation task when the selected records cannot support a technical test. */
export function buildObservationInsights(packet:unknown):LabInsightsResult {
  const data=object(packet), coverage=object(data.missCoverage), facts=rows(object(data.evidenceLevels).observedFacts);
  const patterns=rows(data.repeatedMissCategories).filter(pattern=>typeof pattern.label==="string").sort((a,b)=>(count(b.count)||0)-(count(a.count)||0));
  const groups=rows(data.disciplineGroups).filter(group=>typeof group.discipline==="string").sort((a,b)=>(count(b.selectedCount)||0)-(count(a.selectedCount)||0));
  const discipline=String(patterns[0]?.discipline || groups[0]?.discipline || "one discipline").slice(0,60);
  const sample=count(coverage.selectedSessions) ?? (Array.isArray(object(data.evidenceLevels).observedFacts) ? facts.length : null);
  const competitions=facts.filter(row=>row.type==="Competition").length, training=facts.filter(row=>row.type==="Training").length;
  const recorded=count(coverage.registeredMissedClays), missRows=count(coverage.registeredMissRows), specific=count(coverage.specificReasonClays), unknown=count(coverage.unknownReasonClays), complete=count(coverage.completeSessions);
  const summary=Array.isArray(object(data.evidenceLevels).observedFacts) ? `${sample} selected session records: ${competitions} Competition and ${training} Training. Results describe what happened; they do not identify a technical cause.` : "The supplied evidence does not include a complete selected-session summary. Reopen the saved-data view before interpreting results.";
  const detail=recorded!==null && specific!==null ? `${missRows ?? "Recorded"} miss records represent ${recorded} missed clays; ${specific} have a specific recorded reason${unknown!==null ? ` and ${unknown} have no known reason` : ""}.` : "The selected records do not establish repeated specific miss observations.";
  const pattern=patterns[0];
  const patternText=pattern && count(pattern.count)!>0 ? `${discipline}: ${pattern.label} was recorded for ${pattern.count} missed clays. A broad label or one-session repetition does not establish what to change.` : `No specific observation repeats reliably across comparable ${discipline} sessions.`;
  const items=[
    [summary,detail,patternText],
    [`In ${discipline}, collect one repeatable observation before changing technique. Choose a presentation you can describe and score completely.`],
    ["Shoot two blocks of up to 25 comparable targets. Record the actual number presented, every hit and every missed clay; keep the presentation and conditions as consistent as practical.","For each miss, record what you or an observer actually saw. Leave the cause unknown when it was not observed. For pairs, keep the first and second missed clay separate."],
    ["Compare the two blocks only when the discipline and presentation match. Check whether the same specific observation recurs; ask a coach to observe it before choosing a technical change."],
    [complete!==null && sample!==null ? `${complete}/${sample} selected sessions have reconciled miss logs. Reconciliation does not mean causes or target characteristics are complete.` : "Miss-log completeness is unknown. Recorded counts do not establish complete causes or target characteristics.","The available records do not rule out timing, fatigue, focus or another explanation. No target-specific weakness or failure rate is inferred from raw miss counts."],
  ];
  return {mainFocus:`Record a complete ${discipline} baseline and identify one repeatable miss observation.`.slice(0,140),cards:LAB_INSIGHTS_AI_SECTIONS.map((title,index)=>({title,items:items[index]}))};
}
export function observationCoachText(result:LabInsightsResult) {
  const headings=["Coach summary","Performance context","Main findings","Discipline-specific notes","What to train next","Data quality"];
  const paragraphs=[[result.mainFocus],result.cards[0].items.slice(0,2),[result.cards[0].items[2]],result.cards[1].items,[...result.cards[2].items,...result.cards[3].items],result.cards[4].items];
  return headings.map((heading,index)=>`${heading}\n${paragraphs[index].map(text=>`- ${text}`).join("\n")}`).join("\n\n");
}
