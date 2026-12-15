import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

writeFileSync('.coach-report-ai-test-tsconfig.json', JSON.stringify({ compilerOptions: { module: 'NodeNext', moduleResolution: 'NodeNext', target: 'ES2022', jsx: 'react-jsx', lib: ['ES2022','DOM'], outDir: '.coach-report-ai-test-build', skipLibCheck: true, rootDir: '.', baseUrl: '.', ignoreDeprecations: '6.0', paths: { '@/*': ['./*'] } }, include: ['lib/ai/coachReportPrompt.ts', 'lib/entitlements/**/*.ts', 'app/api/coach-report/generate/route.ts'] }));
execSync('rm -rf .coach-report-ai-test-build && npx tsc -p .coach-report-ai-test-tsconfig.json && mkdir -p .coach-report-ai-test-build/node_modules/@/lib && cp -R .coach-report-ai-test-build/lib/ai .coach-report-ai-test-build/node_modules/@/lib/ai && cp -R .coach-report-ai-test-build/lib/entitlements .coach-report-ai-test-build/node_modules/@/lib/entitlements', { stdio: 'inherit' });
const { buildCoachReportPrompt, COACH_REPORT_AI_SECTIONS } = await import('../.coach-report-ai-test-build/lib/ai/coachReportPrompt.js');
const { buildLabInsightsPrompt, LAB_INSIGHTS_AI_SECTIONS } = await import('../.coach-report-ai-test-build/lib/ai/labInsightsPrompt.js');
const { validateLabInsightsResult } = await import('../.coach-report-ai-test-build/lib/ai/labInsightsResult.js');
const { handleCoachReportGenerate, __test } = await import('../.coach-report-ai-test-build/app/api/coach-report/generate/route.js');

const prompt = buildCoachReportPrompt({ evidenceLevels: { currentAcceptedReflectionEvidence: [{ basis: 'self_report', sessionType: 'Competition' }] }, privacy: { rawPrivateNotesIncluded: false } });
for (const heading of ['Coach summary','Performance context','Main findings','Discipline-specific notes','What to train next','Data quality']) assert(prompt.includes(heading), `${heading} is required`);
for (const guardrail of ['The data suggests','This should be tested, not assumed','Compared with the field level','Do not compare only against the winning score','reviewed hypothesis','Never merge self-report and AI inference']) assert(prompt.includes(guardrail), `${guardrail} guardrail exists`);
assert.equal(COACH_REPORT_AI_SECTIONS.length, 6, 'AI route exposes required sections');
const shooterPrompt = buildLabInsightsPrompt({ evidenceLevels: { observedFacts: [{ discipline: 'Sporting', score: 19 }] } });
for (const heading of LAB_INSIGHTS_AI_SECTIONS) assert(shooterPrompt.includes(heading), `${heading} is required in Lab Insights`);
assert.match(shooterPrompt, /not just one prescribed training session/, 'Lab Insights covers longer development direction');
assert.match(shooterPrompt, /reviewed hypotheses, not observations/, 'Lab Insights keeps hypotheses separate from facts');

function deps({ user = { id: 'u1' }, openAiText = 'Coach summary\n- Good', capture = {}, profile = { user_id: 'u1', access_status: 'approved', system_role: 'user' }, profileError = null, entitlement = null, entitlementError = null, billingMode = 'beta_hidden' } = {}) {
  return {
    env: { NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon', OPENAI_API_KEY: 'openai', BILLING_MODE: billingMode },
    createSupabaseClient: (_url, _key, options) => {
      capture.supabaseOptions = options;
      return {
        auth: { getUser: async () => ({ data: { user } }) },
        from: (table) => ({
          select: () => ({ eq: () => ({ maybeSingle: async () => table === 'user_access_profiles' ? { data: profile, error: profileError } : { data: entitlement, error: entitlementError } }) }),
          insert: async () => ({ error: null }),
        }),
      };
    },
    openAiFetch: async (_url, init) => { capture.openAiBody = JSON.parse(init.body); return new Response(JSON.stringify({ output_text: openAiText }), { status: 200 }); },
  };
}
const aiReady={repeatedMissObservations:[{label:'Behind',discipline:'Sporting',sessionType:'Training',totalTargets:25,comparableObservationClays:6,count:6,sessionCount:2}],missCoverage:{specificReasonClays:6,registeredMissedClays:6,registeredMissRows:6,unknownReasonClays:0,completeSessions:2,selectedSessions:2},repeatedMissCategories:[{label:'Behind',isBroad:false,count:6,sessionCount:2,discipline:'Sporting'}]};
function req(packet, headers = {}) { return new Request('https://app.test/api/coach-report/generate', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ evidencePacket: {...aiReady,...packet} }) }); }

let response = await handleCoachReportGenerate(req({ selectedSessions: [] }), deps({ user: null }));
assert.equal(response.status, 401, 'unauthenticated API request returns 401');

const capture = {};
response = await handleCoachReportGenerate(req({ evidenceLevels: { currentAcceptedReflectionEvidence: [{ basis: 'self_report' }] } }, { authorization: 'Bearer token' }), deps({ capture }));
assert.equal(response.status, 200, 'approved beta user can generate report in beta_hidden');
assert.equal((await response.json()).reportText, 'Coach summary\n- Good', 'authenticated request returns generated report');
assert.equal(capture.supabaseOptions.global.headers.Authorization, 'Bearer token', 'request auth header is forwarded to Supabase auth');
assert(!JSON.stringify(capture.openAiBody).includes('RAW PRIVATE NOTE'), 'raw private note body is not forwarded to OpenAI');
assert(JSON.stringify(capture.openAiBody).includes('self_report'), 'structured evidence basis reaches OpenAI packet');
const shooterCapture = {};
const structuredInsights = { mainFocus: 'Observe the repeated presentation in FITASC Sporting', cards: LAB_INSIGHTS_AI_SECTIONS.map(title => ({ title, items: ['Evidence-supported example'] })) };
response = await handleCoachReportGenerate(req({ evidenceLevels: { observedFacts: [{ discipline: 'Sporting' }] } }, { authorization: 'Bearer token' }), deps({ capture: shooterCapture, openAiText: JSON.stringify(structuredInsights) }), 'shooter');
assert.equal(response.status, 200, 'Lab Insights uses the same authenticated and gated evidence path');
assert.deepEqual((await response.json()).sections, LAB_INSIGHTS_AI_SECTIONS, 'Lab Insights returns shooter-facing sections');
assert(JSON.stringify(shooterCapture.openAiBody).includes('How to train it'), 'shooter prompt reaches AI');
assert.equal(shooterCapture.openAiBody.text.format.type, 'json_schema');
assert.equal(shooterCapture.openAiBody.text.format.strict, true);
for (const value of [{ ...structuredInsights, mainFocus: '' }, { ...structuredInsights, cards: structuredInsights.cards.slice(1) }, { ...structuredInsights, cards: structuredInsights.cards.map(() => structuredInsights.cards[0]) }, { ...structuredInsights, cards: structuredInsights.cards.map(card => ({ ...card, items: [] })) }]) assert.throws(() => validateLabInsightsResult(value));
response = await handleCoachReportGenerate(req({ evidenceLevels: {} }), deps({ openAiText: 'What stands out\n- Partial' }), 'shooter');
assert.equal(response.status, 502, 'malformed or partial output is not a successful insight');
response = await handleCoachReportGenerate(req({ evidenceLevels: {} }), { ...deps(), openAiFetch: async () => { throw new DOMException('Timeout', 'TimeoutError'); } }, 'shooter');
assert.equal(response.status, 504, 'timeout leaves data untouched and returns a retryable error');
response = await handleCoachReportGenerate(req({ selectedSessions: [] }), deps({ billingMode: 'enabled', profile: null }), 'shooter');
assert.equal(response.status, 402, 'Lab Insights respects paid AI access');
response = await handleCoachReportGenerate(req({ body: 'RAW PRIVATE NOTE' }), deps(), 'shooter');
assert.equal(response.status, 400, 'Lab Insights rejects raw private note text');

response = await handleCoachReportGenerate(req({ selectedSessions: [] }), deps({ profile: null }));
assert.equal(response.status, 403, 'authenticated user without approved beta access cannot generate AI in beta_hidden');

response = await handleCoachReportGenerate(req({ selectedSessions: [] }), deps({ profile: null, profileError: { message: 'database unavailable' } }));
assert.equal(response.status, 403, 'failed access profile lookup does not grant AI access');

response = await handleCoachReportGenerate(req({ selectedSessions: [] }), deps({ billingMode: 'enabled', profile: null, entitlement: { plan: 'pro', status: 'active', valid_until: null } }));
assert.equal(response.status, 200, 'Pro user can generate report when billing is enabled');

response = await handleCoachReportGenerate(req({ selectedSessions: [] }), deps({ billingMode: 'enabled', profile: null, entitlement: null }));
assert.equal(response.status, 402, 'free user cannot generate AI report when billing is enabled');

response = await handleCoachReportGenerate(req({ selectedSessions: [] }), deps({ billingMode: 'enabled', profile: null, entitlementError: { message: 'database unavailable' } }));
assert.equal(response.status, 402, 'failed entitlement lookup does not grant Pro AI access');

response = await handleCoachReportGenerate(new Request('https://app.test/api/coach-report/generate', { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': String(__test.MAX_EVIDENCE_PACKET_BYTES + 1) }, body: '{}' }), deps());
assert.equal(response.status, 413, 'oversized evidence packet is rejected');

response = await handleCoachReportGenerate(req({ privateNoteBodies: ['RAW PRIVATE NOTE fatigue'], notesThemes: ['fatigue'] }), deps());
assert.equal(response.status, 400, 'raw private note body-like fields are rejected');
assert.throws(() => __test.sanitizeEvidencePacket({ notesThemes: ['fatigue'] }), /Raw private note-like field/, 'legacy raw-note-derived themes are rejected');
for (const key of ['body', 'text', 'content', 'rawPrivateNotes']) {
  assert.throws(() => __test.sanitizeEvidencePacket({ selectedSessions: [{ [key]: 'RAW PRIVATE NOTE fatigue' }] }), /Raw private note-like field/, `${key} raw note field is rejected`);
}
assert.doesNotThrow(() => __test.sanitizeEvidencePacket({ evidenceLevels: { explicitSelfReportTags: ['fatigue'] }, hasNotesContext: true, privacy: { rawPrivateNotesIncluded: false, reportBodyIncludedInAnalytics: false } }), 'structured reviewed context and safe privacy metadata are accepted');
const sanitized = __test.sanitizeEvidencePacket({ evidenceLevels: { explicitSelfReportTags: ['fatigue'] }, privacy: { rawPrivateNotesIncluded: false } });
assert(!JSON.stringify(sanitized).includes('RAW PRIVATE NOTE'), 'sanitized AI packet has no raw private note body');

const page = readFileSync('app/coach-report/page.tsx', 'utf8');
assert.match(page, /Generate Coach brief/, 'generate button exists');
assert.match(page, /supabase\.auth\.getSession\(\)/, 'client reads current Supabase session');
assert.match(page, /Authorization: `Bearer \$\{accessToken\}`/, 'client sends access token to AI route');
assert.match(page, /coach_report_ai_generate_clicked/, 'generate click analytics exists');
assert.match(page, /coach_report_ai_generated/, 'success analytics exists');
assert.match(page, /coach_report_ai_failed/, 'failure analytics exists');
assert.match(page, /setAiError/, 'AI failure shows an error');
assert.match(page, /setSelectedIds/, 'selected sessions remain managed locally when AI fails');
assert.doesNotMatch(page, /metadata: [^{]*reportText/, 'report body is not sent to analytics metadata');
const labPage = readFileSync('app/lab-insights/page.tsx', 'utf8');
assert.match(labPage, /PeriodAnalysisPage audience="shooter"/, 'Lab Insights opens the shooter view');
assert.match(page, /\/api\/lab-insights\/generate/, 'shooter view uses its own AI endpoint');
assert.match(page, /What to work on/, 'shooter view gives priorities');
assert.match(page, /How to train it/, 'shooter view gives training options');
assert.match(page, /Coach brief/, 'coach view remains distinct');
console.log('coach report AI focused tests passed');

assert.equal(__test.sanitizeEvidencePacket({observedFacts:Array.from({length:301},(_,id)=>({id}))}).observedFacts.length,301,"long histories are never silently truncated to 200 evidence rows");
const thinCapture={};
response=await handleCoachReportGenerate(req({evidenceLevels:{observedFacts:Array.from({length:65},(_,id)=>({id,discipline:'Compak Sporting',type:id<62?'Competition':'Training'}))},repeatedMissObservations:[],missCoverage:{selectedSessions:65,registeredMissRows:122,registeredMissedClays:123,specificReasonClays:0,unknownReasonClays:106,completeSessions:8},repeatedMissCategories:[{label:'Technical',discipline:'Compak Sporting',count:10,sessionCount:3,isBroad:true}]}),deps({capture:thinCapture}),'shooter');
assert.equal(response.status,200);
const thin=await response.json();
assert.equal(thin.origin,'deterministic','thin evidence produces a saved-data observation task, not a technical AI diagnosis');
assert.equal(thinCapture.openAiBody,undefined,'unsupported technical analysis is not sent to the model');
assert.match(thin.reportText,/123 missed clays/);
assert.match(thin.reportText,/106 have no known reason/);
assert.match(thin.mainFocus,/Compak Sporting/);
assert.doesNotMatch(thin.reportText,/timing.*not a primary issue/i);
response=await handleCoachReportGenerate(req(aiReady),deps({openAiText:JSON.stringify({...structuredInsights,cards:structuredInsights.cards.map((card,index)=>index===0?{...card,items:['No clear pattern emerges, indicating timing is not a primary issue.']}:card)})}),'shooter');
assert.equal(response.status,502,'the actual production causal-exclusion failure is rejected even for richer evidence');
const thinCoachCapture={};
response=await handleCoachReportGenerate(req({repeatedMissObservations:[],missCoverage:{specificReasonClays:0},repeatedMissCategories:[]}),deps({capture:thinCoachCapture}));
assert.equal((await response.json()).origin,'deterministic','Coach brief obeys the same technical-evidence gate');
assert.equal(thinCoachCapture.openAiBody,undefined);

for(const text of ['The available records do not rule out timing, fatigue, focus or another explanation.','We cannot conclude the cause is fatigue.']) {
 const result={...structuredInsights,cards:structuredInsights.cards.map((card,index)=>index===4?{...card,items:[text]}:card)};
 response=await handleCoachReportGenerate(req(aiReady),deps({openAiText:JSON.stringify(result)}),'shooter');
 assert.equal(response.status,200,'qualified uncertainty must not reject useful richer evidence');
}
