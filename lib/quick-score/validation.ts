import { generateCourseOrder, type QuickScoreCourse } from "./metadata";

export const MAX_QUICK_SCORE_COURSES = 200;
type Input = {totalTargets:string;courseCount:string;startCourse:string;targetsPerCourse:string;courseTargets:Record<number,string>;entries:Record<number,string>;entryMode:"hits"|"misses"};
export type QuickScoreDraftRow={course:number;targets:number|null;hits:number|null;misses:number|null};
function whole(value:string|undefined,min:number):number|null {
  if(typeof value!=="string" || !/^\d+$/.test(value.trim()))return null;
  const parsed=Number(value);return Number.isSafeInteger(parsed)&&parsed>=min?parsed:null;
}
/** Blank and invalid entries remain unknown. Only validated complete cards can be submitted. */
export function buildQuickScoreDraft(input:Input) {
  const errors:string[]=[];
  const targetTotal=whole(input.totalTargets,1);
  const requestedCount=whole(input.courseCount,1);
  const postCount=requestedCount!==null&&requestedCount<=MAX_QUICK_SCORE_COURSES?requestedCount:null;
  const requestedStart=whole(input.startCourse,1);
  const start=requestedStart!==null&&postCount!==null&&requestedStart<=postCount?requestedStart:null;
  if(targetTotal===null)errors.push("Total targets must be a positive whole number.");
  if(postCount===null)errors.push(`Courses/posts must be a whole number from 1 to ${MAX_QUICK_SCORE_COURSES}.`);
  if(start===null)errors.push("Start course/post must refer to one of the courses/posts.");
  // A bounded layout is safe to render while setup is being edited; it is never a saved fallback.
  const order=generateCourseOrder(postCount??1,start??1);
  const defaultTargets=targetTotal!==null&&postCount!==null&&targetTotal%postCount===0 ? targetTotal/postCount : whole(input.targetsPerCourse,1);
  const rows:QuickScoreDraftRow[]=order.map(course=>{
    const targets=input.courseTargets[course]===undefined?defaultTargets:whole(input.courseTargets[course],1);
    const entered=whole(input.entries[course],0);
    if(targets===null || targets<=0)errors.push(`Course/post ${course}: enter a positive whole target count.`);
    if(entered===null)errors.push(`Course/post ${course}: enter the recorded ${input.entryMode} as a whole number, including 0 when correct.`);
    else if(targets!==null&&entered>targets)errors.push(`Course/post ${course}: ${input.entryMode} cannot exceed its target count.`);
    const known=targets!==null&&targets>0&&entered!==null&&entered<=targets;
    return {course,targets:targets!==null&&targets>0?targets:null,hits:known?(input.entryMode==="hits"?entered:targets!-entered!):null,misses:known?(input.entryMode==="misses"?entered:targets!-entered!):null};
  });
  const sumTargets=rows.every(row=>row.targets!==null)?rows.reduce((sum,row)=>sum+row.targets!,0):null;
  const calculatedTargets=sumTargets!==null&&Number.isSafeInteger(sumTargets)?sumTargets:null;
  if(calculatedTargets===null || calculatedTargets!==targetTotal) errors.push("Course/post target counts must add up to the total targets before saving.");
  const complete=errors.length===0;
  const totalHits=complete?rows.reduce((sum,row)=>sum+row.hits!,0):null;
  const totalMisses=complete?rows.reduce((sum,row)=>sum+row.misses!,0):null;
  const submission=complete?{totalTargets:targetTotal!,totalHits:totalHits!,totalMisses:totalMisses!,startCourse:start!,courseOrder:order,breakdown:rows as QuickScoreCourse[]}:null;
  return {targetTotal,postCount,start,order,defaultTargets,rows,calculatedTargets,totalHits,totalMisses,errors,submission};
}
