import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,rmSync} from 'node:fs';
const build='.quick-score-validation-test-build';
try {
 execFileSync('npx',['tsc','lib/quick-score/validation.ts','--ignoreConfig','--module','NodeNext','--moduleResolution','NodeNext','--target','ES2022','--outDir',build,'--skipLibCheck'],{stdio:'inherit'});
 const {buildQuickScoreDraft:validate,MAX_QUICK_SCORE_COURSES}=await import(`../${build}/validation.js`);
 const base={totalTargets:'75',courseCount:'3',startCourse:'1',targetsPerCourse:'25',courseTargets:{},entries:{},entryMode:'hits'};
 const empty=validate(base);assert.equal(empty.totalHits,null);assert.equal(empty.totalMisses,null);assert.equal(empty.submission,null);assert.equal(empty.rows[0].hits,null);
 assert.equal(validate({...base,entryMode:'misses'}).totalHits,null,'blank miss entries never imply a full house');
 const partial=validate({...base,entries:{1:'0'}});assert.equal(partial.rows[0].hits,0);assert.equal(partial.rows[0].misses,25);assert.equal(partial.totalHits,null);
 const complete=validate({...base,entries:{1:'23',2:'25',3:'24'}});assert.equal(complete.totalHits,72);assert.equal(complete.totalMisses,3);assert.equal(complete.submission.totalTargets,75);
 const missMode=validate({...base,entryMode:'misses',entries:{1:'2',2:'0',3:'1'}});assert.deepEqual(missMode.submission,complete.submission,'hits/misses entry modes describe the same complete card');
 const zero=validate({...base,entries:{1:'0',2:'0',3:'0'}});assert.equal(zero.submission.totalHits,0,'explicit true zero is valid');
 const perfect=validate({...base,entryMode:'misses',entries:{1:'0',2:'0',3:'0'}});assert.equal(perfect.submission.totalHits,75);
 for(const value of ['82','-1','24.5','NaN','Infinity',' ','1e2']) {
  const draft=validate({...base,entries:{1:value,2:'25',3:'24'}});assert.equal(draft.submission,null,value);assert.equal(draft.rows[0].hits,null,'invalid value is never clamped or rounded');
 }
 const unusual=validate({...base,totalTargets:'78',courseCount:'4',startCourse:'3',courseTargets:{1:'20',2:'20',3:'20',4:'18'},entries:{1:'19',2:'18',3:'20',4:'15'}});
 assert.deepEqual(unusual.submission.courseOrder,[3,4,1,2]);assert.equal(unusual.submission.totalHits,72);assert.equal(unusual.submission.totalMisses,6);
 for(const changes of [{totalTargets:''},{totalTargets:'0'},{courseCount:''},{courseCount:'2.5'},{courseCount:String(MAX_QUICK_SCORE_COURSES+1)},{startCourse:'0'},{startCourse:'4'},{courseTargets:{1:'24'}},{courseTargets:{1:'0'}},{courseTargets:{1:''}}]) assert.equal(validate({...base,entries:{1:'23',2:'25',3:'24'},...changes}).submission,null);
 const large=validate({...base,totalTargets:'3000',courseCount:'120',startCourse:'117',entries:Object.fromEntries(Array.from({length:120},(_,i)=>[i+1,'25']))});assert.equal(large.submission.breakdown.length,120);assert.equal(large.submission.totalHits,3000);
 const page=readFileSync('app/results/quick/page.tsx','utf8');assert.match(page,/const submission = draft.submission/);assert.match(page,/own_score: submission.totalHits/);assert.doesNotMatch(page,/Math\.min\(entered|entries\[course\] \?\? "0"/);
 console.log('Quick score unknowns, true zeros, both entry modes, invalid values, nonstandard layouts and 120-course cards passed');
} finally {rmSync(build,{recursive:true,force:true});}
