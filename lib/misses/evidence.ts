export const BROAD_MISS_REASONS=/^(technical|tactical|mental|target difficulty|other|unknown|fatigue|wind\/weather)$/i;
export function knownMissValue(value:unknown):string|null {
  if(typeof value!=="string") return null;
  const text=value.trim();
  return !text || /^(unknown|not sure|n\/?a|none|null|-|details not added)$/i.test(text) ? null : text;
}
type CauseFields={missed_target?:string|null;main_reason?:string|null;first_main_reason?:string|null;second_main_reason?:string|null};
function perClay(value:string|null|undefined,shared:string|null|undefined){return typeof value==="string" && value.trim() ? knownMissValue(value) : knownMissValue(shared);}
/** Explicit unknown observations never inherit a shared known label. */
export function missCauseValues(miss:CauseFields) {
  if(miss.missed_target==="Both targets in pair") return [perClay(miss.first_main_reason,miss.main_reason),perClay(miss.second_main_reason,miss.main_reason)];
  if(miss.missed_target==="First target in pair") return [perClay(miss.first_main_reason,miss.main_reason)];
  if(miss.missed_target==="Second target in pair") return [perClay(miss.second_main_reason,miss.main_reason)];
  return [knownMissValue(miss.main_reason)];
}

type ObservationFields={missed_target?:string|null;where_miss?:string|null;first_where_miss?:string|null;second_where_miss?:string|null};
/** Location is a recorded observation, never an inferred technical cause. */
export function missObservationValues(miss:ObservationFields) {
  return missCauseValues({missed_target:miss.missed_target,main_reason:miss.where_miss,first_main_reason:miss.first_where_miss,second_main_reason:miss.second_where_miss});
}
