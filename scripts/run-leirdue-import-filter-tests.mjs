import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';

execSync('rm -rf .leirdue-filter-test-build && npx tsc lib/disciplines.ts lib/leirdue/normalize.ts --ignoreConfig --module NodeNext --moduleResolution NodeNext --target ES2022 --lib ES2022,DOM --outDir .leirdue-filter-test-build --skipLibCheck', { stdio: 'inherit' });
const disciplines = await import('../.leirdue-filter-test-build/disciplines.js');
const normalize = await import('../.leirdue-filter-test-build/leirdue/normalize.js');

assert.equal(disciplines.JEGERTRAP_NORDISK_TRAP, 'Jegertrap / Nordisk trap', 'shared canonical trap label remains stable');
assert.ok(disciplines.DISCIPLINE_OPTIONS.includes(disciplines.JEGERTRAP_NORDISK_TRAP), 'canonical trap label is part of shared discipline options');
assert.ok(disciplines.DISCIPLINE_OPTIONS.includes(disciplines.TRAP), 'generic Trap remains a shared discipline option');
assert.equal(normalize.normalizeLeirdueDisciplineLabel('Jegertrap 50 skudd').discipline, disciplines.JEGERTRAP_NORDISK_TRAP, 'Jegertrap alias normalizes to canonical label');
assert.equal(normalize.normalizeLeirdueDisciplineLabel('Nordisk trap').discipline, disciplines.JEGERTRAP_NORDISK_TRAP, 'Nordisk trap alias normalizes to canonical label');
assert.equal(normalize.normalizeLeirdueDisciplineLabel('Trap').discipline, disciplines.TRAP, 'generic Trap stays separate');
assert.equal(normalize.leirdueNameMatchReason('Kari Nordmann', 'Kari Anne Nordmann'), 'partial/initial match', 'middle-name differences remain an ambiguous match');
const ambiguousMiddleNameIdentity = normalize.sharedLeirdueCandidateIdentity(normalize.leirdueNameMatchReason('Kari Marie Nordmann', 'Kari Anne Nordmann'), true);
assert.deepEqual(ambiguousMiddleNameIdentity, { shooterMatchStatus: 'possible_match', shooterMatchReason: 'partial/initial match', category: 'review', importRecommended: false }, 'different middle names keep an otherwise valid shared row review-only');
const exactSharedIdentity = normalize.sharedLeirdueCandidateIdentity(normalize.leirdueNameMatchReason('Kari Anne Nordmann', 'Kari Anne Nordmann'), true);
assert.deepEqual(exactSharedIdentity, { shooterMatchStatus: 'matched_to_you', shooterMatchReason: 'exact normalized match', category: 'recommended', importRecommended: true }, 'a genuinely exact identity may still be recommended');
assert.equal(normalize.namesLikelyMatch('Kari Nordmann Oslo JFF', 'Kari Nordmann'), true, 'harmless club suffixes remain matchable');
assert.equal(normalize.namesLikelyMatch('Kari Nordmann', 'Ola Nordmann'), false, 'a shared surname alone remains ambiguous and is not automatically matched');
assert.equal(normalize.leirdueDisciplineMatchesSelection('compak sporting', ['Compak Sporting']), true, 'discipline matching ignores harmless casing differences');
assert.equal(normalize.leirdueDisciplineMatchesSelection('Nordisk trap', ['Jegertrap / Nordisk trap']), true, 'discipline aliases match the canonical profile value');
assert.equal(normalize.leirdueDisciplineMatchesSelection('Skeet', []), true, 'an empty optional preference searches Skeet');
assert.equal(normalize.leirdueDisciplineMatchesSelection('FITASC Sporting', []), true, 'an empty optional preference searches FITASC Sporting');

const page = readFileSync('app/import/leirdue/page.tsx', 'utf8');
assert.match(page, /prioritizedDisciplineOptions\(DISCIPLINE_OPTIONS, profileDisciplines, shooterCountry\)/, 'Leirdue checkbox choices use the complete shared discipline list');

const parser = readFileSync('lib/leirdue/parser.ts', 'utf8');
assert.match(parser, /d === normalizeText\(JEGERTRAP_NORDISK_TRAP\)[\s\S]*nordisk\\s\+trap\|jegertrap/, 'normal search matches Jegertrap/Nordisk trap only for canonical selection');
assert.match(parser, /d === normalizeText\(TRAP\)[\s\S]*!\/\(nordisk\\s\+trap\|jegertrap\|\\bnt\\b\)/, 'normal search keeps generic Trap separate from Jegertrap/Nordisk trap aliases');
assert.match(parser, /parseLeirdueSharedResultListHtml[\s\S]*JEGERTRAP_NORDISK_TRAP/, 'pasted-link shared parser defaults include canonical trap label');
assert.match(parser, /selectedJegertrap[\s\S]*selectedGenericTrap[\s\S]*nordisk\\s\+trap\|jegertrap/, 'unselected discipline checks distinguish canonical trap from generic Trap');

rmSync('.leirdue-filter-test-build', { recursive: true, force: true });
writeFileSync('.leirdue-save-test-tsconfig.json', JSON.stringify({
  compilerOptions: { module: 'NodeNext', moduleResolution: 'NodeNext', target: 'ES2022', lib: ['ES2022', 'DOM'], outDir: '.leirdue-save-test-build', skipLibCheck: true, rootDir: '.', baseUrl: '.', ignoreDeprecations: '6.0', paths: { '@/*': ['./*'] } },
  include: ['lib/leirdue/saveValidation.ts', 'lib/leirdue/types.ts'],
}));
execSync('rm -rf .leirdue-save-test-build && npx tsc -p .leirdue-save-test-tsconfig.json', { stdio: 'inherit' });
const saveValidation = await import('../.leirdue-save-test-build/lib/leirdue/saveValidation.js');
const validCachedCandidate = {
  date: '2026-05-03',
  name: 'Stavanger 100',
  discipline: 'Leirduesti',
  ownScore: 85,
  totalTargets: 100,
  winningScore: null,
  leirdueUrl: 'https://www.leirdue.net/?stevne=12811&liste=59400',
  listType: 'main result list',
  confidence: 'high',
  notes: 'shared cached result-only row',
  category: 'recommended',
  importRecommended: true,
  shooterName: 'Test Shooter',
};
assert.equal(saveValidation.isLeirdueSaveCandidate(validCachedCandidate), true, 'save endpoint accepts shared cached candidate with null winningScore');
assert.equal(saveValidation.leirdueWinningScoreForInsert(validCachedCandidate.winningScore), null, 'insert writes winning_score null when unknown');
assert.equal(saveValidation.isLeirdueSaveCandidate({ ...validCachedCandidate, ownScore: null }), false, 'save endpoint still rejects missing ownScore');
assert.equal(saveValidation.isLeirdueSaveCandidate({ ...validCachedCandidate, totalTargets: null }), false, 'save endpoint still rejects missing totalTargets');
assert.equal(saveValidation.isLeirdueSaveCandidate({ ...validCachedCandidate, ownScore: 101 }), false, 'save endpoint still rejects ownScore > totalTargets');
assert.equal(saveValidation.isLeirdueSaveCandidate({ ...validCachedCandidate, winningScore: 90 }), true, 'live parsed candidate with winningScore still saves unchanged');
assert.equal(saveValidation.leirdueWinningScoreForInsert(90), 90, 'known live parsed winningScore is preserved for insert');
const duplicateSource = readFileSync('lib/leirdue/duplicates.ts', 'utf8');
assert.match(duplicateSource, /sameSourceIds\) && exactShooter && sameDate && sameDiscipline/, 'exact duplicates require stable source identity and an exact shooter match independently of mutable scores');
assert.match(page, /function hasImportableResultScore[\s\S]*ownScore !== null && candidate\.totalTargets !== null/, 'candidateSelectedByDefault can use ownScore and totalTargets without winningScore');
assert.match(page, /candidateSelectedByDefault[\s\S]*hasImportableResultScore\(candidate\)[\s\S]*duplicateStatus !== "exact"/, 'default selection keeps exact duplicate protection');
assert.match(page, /Winning score: \{candidate\.winningScore \?\? "unknown"\}/, 'UI displays unknown winning score without blocking selection');
rmSync('.leirdue-save-test-build', { recursive: true, force: true });
rmSync('.leirdue-save-test-tsconfig.json', { force: true });
const recentRefreshRoute = readFileSync('app/api/leirdue/refresh-recent/route.ts', 'utf8');
const recentRefreshMigration = readFileSync('supabase/migrations/20260712120000_leirdue_recent_refresh_job_health.sql', 'utf8');
assert.match(recentRefreshRoute, /isAuthorizedLeirdueRefreshRequest\(request\)/, 'recent refresh endpoint uses the shared allowlist auth helper for configured cron secrets');
assert.match(recentRefreshRoute, /return NextResponse\.json\(\{ error: "Unauthorized\." \}, \{ status: 401 \}\)/, 'recent refresh endpoint rejects missing or incorrect secrets');
assert.match(recentRefreshRoute, /const RECENT_WINDOW_DAYS = 14/, 'recent refresh window defaults to approximately 14 days');
assert.match(recentRefreshRoute, /if \(eventDate && eventDate < cutoff\) continue;/, 'recent refresh excludes old dated events from daily discovery');
assert.match(recentRefreshRoute, /parseLeirdueSharedResultListHtml/, 'recent refresh reuses the existing shared Leirdue parser');
assert.match(recentRefreshRoute, /upsert\(rows, \{ onConflict: "result_identity" \}\)/, 'successful recent refresh upserts shared cache rows idempotently');
assert.match(recentRefreshRoute, /leirdue_job_health/, 'recent refresh records persistent job health');
assert.match(recentRefreshRoute, /status: "failed"/, 'recent refresh records failed job health safely');
assert.doesNotMatch(recentRefreshRoute, /from\("sessions"\)|from\("training_logs"\)|from\("personal_logs"\)/, 'recent refresh does not write saved user result/session rows');
assert.match(recentRefreshMigration, /job_name text primary key/, 'job health has a stable job_name key');
assert.match(recentRefreshMigration, /status text not null check \(status in \('success','partial','failed'\)\)/, 'job health records success, partial and failed statuses');
assert.match(recentRefreshMigration, /refreshed_count integer not null default 0/, 'job health records refreshed counts');
assert.match(recentRefreshMigration, /failure_reason text/, 'job health records failure reasons for future alerts');
assert.match(recentRefreshMigration, /affected_scope jsonb not null default '\{\}'::jsonb/, 'job health records affected refresh scope');

const leirdueSearchRoute = readFileSync('app/api/leirdue/search/route.ts', 'utf8');
assert.match(leirdueSearchRoute, /if \(shared\.stats\.reviewableCount > 0\)/, 'initial shared cache only returns early when reviewable candidates exist');
assert.match(leirdueSearchRoute, /Shared cache unavailable; live\/cached fallback continued\./, 'shared cache read errors continue into live/cached fallback');
assert.match(leirdueSearchRoute, /live\/cached fallback continued/, 'empty incomplete shared cache continues into fallback search');
const leirdueCache = readFileSync('lib/leirdue/cache.ts', 'utf8');
assert.match(leirdueCache, /sharedLeirdueNameRetrievalPattern[\s\S]*readNameRows\("variant", variantPattern\)/, 'shared-index lookup retrieves first/last variants before conservative matching');
assert.match(leirdueCache, /orderSharedRowsByDisciplinePreference\(nameMatchedRows, input\.disciplines\)/, 'shared-index discipline choices order rather than hide valid name matches');
assert.doesNotMatch(leirdueCache, /nameMatchedRows\.filter\(\(row\) => sharedDisciplineMatches/, 'shared-index lookup does not discard valid rows because of discipline defaults');
assert.match(page, /setDisciplines\(preferredDisciplines\)/, 'recognized profile disciplines replace the old hard-coded defaults');
assert.match(page, /Discipline preferences \(optional\)/, 'discipline controls describe their ordering semantics');
assert.match(page, /<button disabled=\{!profileReady \|\| busy\}>\{searching \? "Searching\.\.\." : "Search Leirdue\.net"\}<\/button>/, 'all-disciplines search remains available with no preferences selected');
assert.match(page, /<label htmlFor="leirdue-link">Leirdue\.net link<\/label>[\s\S]*Find result/, 'manual-link import is the primary action');

console.log('Leirdue import filter normalization tests passed');
