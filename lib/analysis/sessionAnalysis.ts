import { normalizePresentation } from "../misses/presentation";
import { knownMissValue, missCauseValues, BROAD_MISS_REASONS } from "../misses/evidence";

export type MissForAnalysis = {
  course_number: number | null;
  plate: number | null;
  target_number: number | null;
  target_type: string | null;
  target_label?: string | null;
  base_presentation?: string | null;
  actual_presentation?: string | null;
  presented_pair_label?: string | null;
  shooting_order_label?: string | null;
  is_reversed_order?: boolean | null;
  missed_target: string;
  where_miss: string | null;
  main_reason: string | null;
  target_read: string | null;
  first_where_miss?: string | null;
  first_main_reason?: string | null;
  first_target_read?: string | null;
  first_comment?: string | null;
  second_where_miss?: string | null;
  second_main_reason?: string | null;
  second_target_read?: string | null;
  second_comment?: string | null;
};

type DetailedMiss = {
  course_number: number | null;
  plate: number | null;
  target_number: number | null;
  target_type: string | null;
  target_label?: string | null;
  base_presentation?: string | null;
  actual_presentation?: string | null;
  presented_pair_label?: string | null;
  shooting_order_label?: string | null;
  is_reversed_order?: boolean | null;
  targetPosition: string;
  where_miss: string | null;
  main_reason: string | null;
};

function normalizeLabel(value: string | null | undefined) {
  if (!value) return value;
  return value
    .replace(/equal pair/gi, "Report pair")
    .replace(/repeated pair/gi, "Report pair");
}

function normalizeMissedTarget(value: string | null | undefined) {
  if (value === "First target in pair") return "First";
  if (value === "Second target in pair") return "Second";
  if (value === "Both targets in pair") return "Both";
  if (value === "Single target") return "Single";
  return normalizeLabel(value) || "Unknown";
}

export function analysisPresentation(miss: {
  actual_presentation?: string | null;
  target_type?: string | null;
  base_presentation?: string | null;
}) {
  return normalizePresentation(
    miss.actual_presentation ||
      miss.target_type ||
      miss.base_presentation ||
      "Unknown",
  );
}

function isPresentationOverride(miss: MissForAnalysis) {
  if (!miss.actual_presentation || !miss.base_presentation) return false;
  return (
    normalizePresentation(miss.actual_presentation) !==
    normalizePresentation(miss.base_presentation)
  );
}

function countBy(values: (string | number | null | undefined)[]) {
  const result: Record<string, number> = {};
  for (const value of values) {
    const key =
      value === null || value === undefined || value === ""
        ? "Unknown"
        : String(normalizeLabel(String(value)));
    result[key] = (result[key] || 0) + 1;
  }
  return result;
}

function topEntry(counts: Record<string, number>) {
  return (
    Object.entries(counts).sort((a, b) => b[1] - a[1])[0] ??
    (["", 0] as [string, number])
  );
}

function topKey(counts: Record<string, number>) {
  return topEntry(counts)[0];
}

function fmt(counts: Record<string, number>) {
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  return entries.length
    ? entries.map(([key, value]) => `${key}: ${value}`).join(", ")
    : "No data";
}

function expandMisses(misses: MissForAnalysis[]) {
  return misses.flatMap(miss=>{
    const causes=missCauseValues(miss);
    const base={course_number:miss.course_number,plate:miss.plate,target_number:miss.target_number,target_type:analysisPresentation(miss),target_label:normalizeLabel(miss.shooting_order_label || miss.presented_pair_label || miss.target_label)};
    const where=(value:string|null|undefined)=>knownMissValue(value?.trim() ? value : miss.where_miss);
    if(miss.missed_target==="Both targets in pair") return [
      {...base,targetPosition:"First",main_reason:causes[0],where_miss:where(miss.first_where_miss)},
      {...base,targetPosition:"Second",main_reason:causes[1],where_miss:where(miss.second_where_miss)},
    ];
    const position=normalizeMissedTarget(miss.missed_target);
    const location=position==="First" ? miss.first_where_miss : position==="Second" ? miss.second_where_miss : null;
    return [{...base,targetPosition:position,main_reason:causes[0],where_miss:where(location)}];
  });
}

function dominantMessage(
  counts: Record<string, number>,
  total: number,
  messageFor: (key: string) => string,
) {
  const [key, count] = topEntry(counts);
  if (!knownMissValue(key) || !total || count / total < 0.4) return null;
  return messageFor(key);
}

function buildMainPattern(args: {
  total: number;
  reversedCount: number;
  byMissedTarget: Record<string, number>;
  byTargetType: Record<string, number>;
  byTargetLabel: Record<string, number>;
  byReason: Record<string, number>;
  byWhere: Record<string, number>;
  byCourse: Record<string, number>;
  byPlate: Record<string, number>;
}) {
  if (!args.total) return ["No misses registered yet."];

  const messages = [
    args.reversedCount >= 3
      ? "Several misses were logged with reversed shooting order."
      : null,
    dominantMessage(args.byMissedTarget, args.total, (key) => {
      if (key === "Second") return "Most recorded missed clays are on second target in pairs.";
      if (key === "First") return "Most recorded missed clays are on first target in pairs.";
      if (key === "Both") return "Most recorded missed clays are on both targets in pairs.";
      if (key === "Single") return "Most recorded missed clays are on single targets.";
      return `Most recorded missed clays are logged as ${key}.`;
    }),
    dominantMessage(
      args.byTargetType,
      args.total,
      (key) => `Most recorded missed clays are connected to ${key.toLowerCase()}.`,
    ),
    dominantMessage(
      args.byTargetLabel,
      args.total,
      (key) => `Most recorded missed clays are on machine/target ${key}.`,
    ),
    dominantMessage(
      args.byCourse,
      args.total,
      (key) => `Most recorded missed clays are on course/post ${key}.`,
    ),
    dominantMessage(
      args.byPlate,
      args.total,
      (key) => `Most recorded missed clays are on plate/stand ${key}.`,
    ),
    dominantMessage(
      args.byReason,
      args.total,
      (key) => `The recorded reason ${key} is frequent among logged missed clays; it is not a proven cause.`,
    ),
    dominantMessage(
      args.byWhere,
      args.total,
      (key) => `Most recorded missed clays are ${key.toLowerCase()}.`,
    ),
  ].filter((message): message is string => Boolean(message));

  return messages.length
    ? messages
    : ["Misses are spread across several situations."];
}

function buildRecommendation(byReason:Record<string,number>,total:number) {
  const known=Object.entries(byReason).filter(([label])=>knownMissValue(label) && !BROAD_MISS_REASONS.test(label));
  const documented=known.reduce((sum,[,count])=>sum+count,0);
  const candidate=known.filter(([,count])=>count>=3).sort((a,b)=>b[1]-a[1])[0];
  if(!candidate || documented<total/2) return ["Record a complete comparable round with hits, misses and specific per-clay observations before choosing a technical change."];
  return [`Test whether the recorded ${candidate[0].toLowerCase()} observation recurs on 25–50 comparable targets. Record targets presented, hits and misses, and ask a coach to observe it before choosing a technical change.`];
}

export function analyzeMisses(misses: MissForAnalysis[]) {
  const normalizedMisses = misses.map((miss) => ({
    ...miss,
    target_type: analysisPresentation(miss),
    target_label:
      normalizeLabel(
        miss.shooting_order_label ||
          miss.presented_pair_label ||
          miss.target_label,
      ) || miss.target_label,
    missed_target: normalizeMissedTarget(miss.missed_target),
  }));
  const detailedMisses = expandMisses(misses);
  const byCourse = countBy(detailedMisses.map((miss) => miss.course_number));
  const byPlate = countBy(detailedMisses.map((miss) => miss.plate));
  const byTargetNumber = countBy(
    detailedMisses.map((miss) => miss.target_number),
  );
  const byTargetLabel = countBy(
    detailedMisses.map((miss) => miss.target_label),
  );
  const byTargetType = countBy(detailedMisses.map((miss) => miss.target_type));
  const byMissedTarget = countBy(
    normalizedMisses.flatMap((miss) => miss.missed_target==="Both" ? ["Both","Both"] : [miss.missed_target]),
  );
  const byTargetPosition = countBy(
    detailedMisses.map((miss) => miss.targetPosition),
  );
  const byWhere = countBy(detailedMisses.map((miss) => miss.where_miss));
  const byReason = countBy(detailedMisses.map((miss) => miss.main_reason));
  const byReversedOrder = countBy(
    misses.map((miss) =>
      miss.is_reversed_order ? "Reversed order" : "Scheme order",
    ),
  );
  const reversedCount = misses.filter((miss) => miss.is_reversed_order).length;
  const overrideCount = misses.filter(isPresentationOverride).length;
  const total = detailedMisses.length;
  const rowTotal = misses.length;
  const mainPattern = buildMainPattern({
    total,
    reversedCount,
    byMissedTarget,
    byTargetType,
    byTargetLabel,
    byReason,
    byWhere,
    byCourse,
    byPlate,
  });
  const recommendation = buildRecommendation(byReason,total);

  return {
    total,
    rowTotal,
    overrideCount,
    formatted: {
      byCourse: fmt(byCourse),
      byPlate: fmt(byPlate),
      byTargetNumber: fmt(byTargetNumber),
      byTargetLabel: fmt(byTargetLabel),
      byTargetType: fmt(byTargetType),
      byMissedTarget: fmt(byMissedTarget),
      byTargetPosition: fmt(byTargetPosition),
      byWhere: fmt(byWhere),
      byReason: fmt(byReason),
      byReversedOrder: fmt(byReversedOrder),
    },
    mainPattern,
    interpretation: mainPattern,
    recommendation,
  };
}
