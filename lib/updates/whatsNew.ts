export type WhatsNewEntry = {
  id: string;
  title: string;
  bullets: readonly string[];
  href?: string;
  linkLabel?: string;
};

export type ParsedWhatsNewId = {
  sequence: number;
  month: number;
  year: number;
  monthKey: string;
};

const ID_PATTERN = /^v([1-9]\d*)\.(0[1-9]|1[0-2])\.(\d{2})$/;

export function parseWhatsNewId(id: string): ParsedWhatsNewId {
  const match = ID_PATTERN.exec(id);
  if (!match) throw new Error(`Invalid What's new ID: ${id}`);
  const sequence = Number(match[1]);
  const month = Number(match[2]);
  const year = 2000 + Number(match[3]);
  return { sequence, month, year, monthKey: `${match[3]}-${match[2]}` };
}

export function compareWhatsNewIdsNewestFirst(left: string, right: string) {
  const a = parseWhatsNewId(left);
  const b = parseWhatsNewId(right);
  return b.year - a.year || b.month - a.month || b.sequence - a.sequence;
}

export function whatsNewMonthHeading(id: string) {
  const { month, year } = parseWhatsNewId(id);
  return new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(year, month - 1, 1)));
}

export function validateWhatsNewEntries(entries: readonly WhatsNewEntry[]) {
  const ids = new Set<string>();
  const monthlySequences = new Map<string, number[]>();
  for (const entry of entries) {
    const parsed = parseWhatsNewId(entry.id);
    if (ids.has(entry.id)) throw new Error(`Duplicate What's new ID: ${entry.id}`);
    ids.add(entry.id);
    monthlySequences.set(parsed.monthKey, [...(monthlySequences.get(parsed.monthKey) ?? []), parsed.sequence]);
  }
  for (const [monthKey, sequences] of monthlySequences) {
    const ordered = [...sequences].sort((a, b) => a - b);
    ordered.forEach((sequence, index) => {
      if (sequence !== index + 1) throw new Error(`Invalid What's new sequence for ${monthKey}`);
    });
  }
  return true;
}

export function groupWhatsNewEntries(entries: readonly WhatsNewEntry[]) {
  validateWhatsNewEntries(entries);
  const sorted = [...entries].sort((a, b) => compareWhatsNewIdsNewestFirst(a.id, b.id));
  const groups: Array<{ key: string; heading: string; entries: WhatsNewEntry[] }> = [];
  for (const entry of sorted) {
    const { monthKey } = parseWhatsNewId(entry.id);
    let group = groups.at(-1);
    if (!group || group.key !== monthKey) {
      group = { key: monthKey, heading: whatsNewMonthHeading(entry.id), entries: [] };
      groups.push(group);
    }
    group.entries.push(entry);
  }
  return groups;
}

export function latestWhatsNewEntry(entries: readonly WhatsNewEntry[]) {
  validateWhatsNewEntries(entries);
  return [...entries].sort((a, b) => compareWhatsNewIdsNewestFirst(a.id, b.id))[0] ?? null;
}

export const WHATS_NEW_ENTRIES: readonly WhatsNewEntry[] = [
  { id: "v33.12.26", title: "Prepare a score sheet from the list", bullets: ["Opening a saved training or competition sheet online now prepares its page for offline reload in the background.", "Keep the same tab and stay signed in. Reloading still needs a local copy of your scores and space on the device."], href: "/training-score-sheets", linkLabel: "Open Training Score Sheets" },
  { id: "v32.12.26", title: "Reopen a cached score sheet offline", bullets: ["If your connection drops, a cached score sheet can reopen in the same tab while your sign-in is still valid.", "Your account is checked again before local work can sync."], href: "/training-score-sheets", linkLabel: "Open Training Score Sheets" },
  { id: "v31.12.26", title: "Safer score sheet loading", bullets: ["Returning to the app as your connection comes back now starts a single refresh.", "If scores cannot be loaded and no local copy is available, tap Retry loading to reopen the sheet safely."], href: "/training-score-sheets", linkLabel: "Open Training Score Sheets" },
  { id: "v30.12.26", title: "Easier to read Excel exports", bullets: ["The summary wraps longer explanations so you can read them alongside the totals.", "Wider timestamp columns show both the date and time, including when results were imported.", "Long notes keep their emoji and other special characters."], href: "/settings", linkLabel: "Open settings" },
  { id: "v29.12.26", title: "Compare scores before discarding local work", bullets: ["If a connection drops during conflict review, your local scores stay on screen for review. Reload the server version to try again.", "Check the saved scores and confirm before discarding your local changes."], href: "/training-score-sheets", linkLabel: "Open Training Score Sheets" },
  { id: "v28.12.26", title: "More reliable score sheet loading", bullets: ["When your phone runs out of space for cached pages, a successful online load still opens the current score sheet.", "If neither a connection nor a cached page is available, the app tells you to reconnect."], href: "/training-score-sheets", linkLabel: "Open Training Score Sheets" },
  { id: "v27.12.26", title: "Keep scoring while a save finishes", bullets: ["When the connection returns, an open score sheet retries with the latest scores.", "If you enter more scores during a save, they stay marked as waiting to sync. Sync again before leaving.", "A connection change keeps unresolved conflicts visible for review."], href: "/training-score-sheets", linkLabel: "Open Training Score Sheets" },
  { id: "v26.12.26", title: "Separate score sheet drafts on shared phones", bullets: ["Training and competition drafts reopen only for the account that saved them.", "Switching accounts clears the previous score sheet from view. Sign back in with the original account to continue."], href: "/training-score-sheets", linkLabel: "Open Training Score Sheets" },
  { id: "v25.12.26", title: "Review history at your own pace", bullets: ["Leirdue searches now pause for review before checking additional lists. Use Continue search when you want more results.", "Changing the year or shooter keeps the previous search separate from your new results."], href: "/import/leirdue", linkLabel: "Open Leirdue import" },
  { id: "v24.12.26", title: "Clearer score sheet exports", bullets: ["Each post shows whether its result is complete, partial, blank or inconsistent.", "Hit percentages use complete posts only. A confirmed all-miss post still shows 0%, and stored values remain available for checking."], href: "/settings", linkLabel: "Open settings" },
  { id: "v23.12.26", title: "More reliable Leirdue searches", bullets: ["If part of a name search fails, available matches stay visible for review.", "Continue searching for missing results or refresh a preview from the original source before saving."], href: "/import/leirdue", linkLabel: "Open Leirdue import" },
  { id: "v22.12.26", title: "Consistent scores throughout your history", bullets: ["Results history uses recorded scores; a partial miss log no longer becomes a guessed final result.", "Competition filters include imported competitions, with ClayArena sources and Test/Demo records identified correctly.", "Dashboard, Performance and Results load your complete history and offer retry if a read fails."], href: "/results", linkLabel: "Open results" },
  { id: "v21.12.26", title: "Training volume follows recorded shooting", bullets: ["Blank scorecard programmes no longer count as targets you have shot.", "Scorecard volume uses your participant row and recorded target marks or known post totals; partial and unmatched records are identified separately.", "Your full training history remains available to review and complete."], href: "/stats?type=training", linkLabel: "View Training performance" },
  { id: "v20.12.26", title: "Training history included in your spreadsheet", bullets: ["Exports now include your practice logs, owned score sheets, recorded post scores and individual target marks.", "Stable sheet and shooter IDs link the new worksheets; summary counts distinguish detailed sessions, practice logs and unfinished score sheets.", "Long notes and snapshots are preserved in linked text parts, with unknown scores kept blank."], href:"/settings", linkLabel:"Open settings" },
  { id: "v19.12.26", title: "Safer Training scorecard saves", bullets: ["A new Training photo import saves its sheet, post scores and target marks together.", "Retrying the same photo row returns its existing score sheet instead of creating another copy.", "Changed reviews open the existing import for checking and keep later corrections intact."], href:"/import/scorecard", linkLabel:"Open scorecard import" },
  { id: "v18.12.26", title: "Keep scorecard corrections when changing rows", bullets: ["Each shooter row keeps its reviewed targets and setup when you switch between shooters.", "Unknown marks stay unresolved after returning to a row; a new photo starts a fresh review."], href:"/import/scorecard", linkLabel:"Open scorecard import" },
  { id: "v17.12.26", title: "Scorecard reviews keep uncertainty visible", bullets: ["Unknown targets show as incomplete instead of a lower final post score.", "Resolve unknown marks before creating a Training Score Sheet, and explicitly choose your row on multi-shooter cards.", "Replacing a photo clears its old review; failed analysis and save requests return control to you."], href:"/import/scorecard", linkLabel:"Open scorecard import" },
  { id: "v16.12.26", title: "Clearer account setup and recovery", bullets: ["Account setup follows the actual sign-in result and only asks for email confirmation when needed.", "Failed sign-in and password-reset requests leave the form ready to try again.", "Invalid recovery links stay blocked even when a previous sign-in is stored."], href:"/login", linkLabel:"Open login" },
  { id: "v15.12.26", title: "Clearer verification of older history", bullets: ["Year searches only report complete coverage when stored results use the current source checks.", "Older cached entries keep their original-source refresh option without being presented as verified."], href:"/import/leirdue", linkLabel:"Open Leirdue import" },
  { id: "v14.12.26", title: "Verified daily results and complete source series", bullets: ["Each contributing day is checked before a multi-day score can be combined.", "Recorded post and round series keep their source order, including unknown values.", "Daily winners and places are kept separate from the overall event result."], href:"/import/leirdue", linkLabel:"Open Leirdue import" },
  { id: "v13.12.26", title: "Quick scores keep missing entries unknown", bullets: ["Blank scores stay incomplete in both hits and misses mode until every course/post has a recorded value.", "Invalid scores are rejected rather than reduced to fit the target count. Enter a real zero explicitly when correct.", "Cached imports stay tied to their source snapshot while keeping your reviewed corrections."], href:"/results/quick", linkLabel:"Open Quick score" },
  { id: "v12.12.26", title: "Safer searches through older results", bullets: ["Older cached results require a fresh check of the original result list before they can be imported.", "Unverified target totals and winning scores stay unknown while you review the source.", "Large history searches avoid repeating the same account check for every source row."], href:"/import/leirdue", linkLabel:"Open Leirdue import" },
  { id: "v11.12.26", title: "Clearer spreadsheet summaries", bullets: ["Export summaries keep the number of scored results as a whole number alongside percentage metrics.", "The export timestamp is stored as a spreadsheet date for sorting and filtering."], href:"/help", linkLabel:"Open help" },
  { id: "v10.12.26", title: "Miss observations without assumed causes", bullets: ["New miss details start unknown until you choose what you observed.", "Repeated miss locations can guide a focused training test while remaining separate from technical causes.", "Lab Insights keeps observations within the same discipline, session type and competition length."], href:"/lab-insights", linkLabel:"Open Lab Insights" },
  { id: "v9.12.26", title: "Training priorities that match your evidence", bullets: ["Thin miss data produces a specific observation plan from your saved records instead of a speculative technical diagnosis.", "Broad labels and unknown causes stay separate from specific observations, including both clays in a pair.", "Lab Insights and Coach brief keep unsupported timing and target-rate conclusions out of the analysis."], href:"/lab-insights", linkLabel:"Open Lab Insights" },
  { id: "v8.12.26", title: "Refresh analysis details without waiting", bullets: ["Update saved Lab and Coach brief evidence immediately when you change the selected history.", "Optional competition field information loads separately and cannot replace a newer selection with stale results."], href:"/lab-insights", linkLabel:"Open Lab Insights" },
  { id: "v7.12.26", title: "Safer repeat imports", bullets: ["Previously imported results remain recognised when marked Test or Demo.", "These existing records no longer prevent new results in the same Leirdue import from saving."], href:"/import/leirdue", linkLabel:"Open Leirdue import" },
  { id: "v6.12.26", title: "Review possible duplicate results", bullets: ["Manual, quick-score and imported competition results check for existing records across entry methods.", "Open a possible match before choosing to save a separate result. Your existing corrections are preserved.", "Leirdue import summaries count each candidate once."], href:"/results", linkLabel:"Open My results" },
  { id: "v5.12.26", title: "More reliable Lab Insights", bullets: ["Target-specific miss rates require complete reviewed target and miss records.", "Unknown causes stay unknown, and double misses preserve each clay’s recorded cause.", "Different disciplines and programme lengths are kept apart when comparing training and competition."], href:"/lab-insights", linkLabel:"Open Lab Insights" },
  { id: "v4.12.26", title: "Clearer source details and miss totals", bullets: ["New result imports keep technical source details separate from your own notes.", "Reviewed corrections are protected when checking results against the source.", "Session totals distinguish calculated misses from individually logged missed clays. A partial miss log no longer supplies a final score."], href:"/results", linkLabel:"Open My results" },
  { id: "v3.12.26", title: "Keep test sessions out of your statistics", bullets: ["Choose Test or Demo under Data use when adding or editing a session.", "These records stay in your history and export, while your statistics and Lab Insights use your actual shooting data. Change the record type back whenever you need to."], href:"/results", linkLabel:"Open My results" },
  { id: "v2.12.26", title: "Safer result validation", bullets: ["Leirduesti post scores no longer use the target count for 25-clay rounds.", "New and edited result scores are checked against the target count before saving."], href:"/import", linkLabel:"Open import" },
  { id: "v1.12.26", title: "More trustworthy imports and Excel exports", bullets: ["Result imports no longer use the winning score as the event length or ranking positions as series scores.", "Export a genuine Excel workbook with session IDs linking its sheets. Imported competitions count towards the competition total."], href: "/dashboard", linkLabel: "Open Dashboard" },
  { id: "v1.11.26", title: "More reliable competition saves", bullets: ["If a connection fails while saving a competition, the form becomes available again with a clear error.", "If an optional shared target setup fails after saving, your saved competition still opens so you can continue."], href: "/results/new", linkLabel: "Log competition" },
  { id: "v7.10.26", title: "Your full performance picture", bullets: ["Dashboard Performance trend starts with all disciplines together.", "Open Filter chart to focus on one discipline, or choose All disciplines to return to the full view."], href: "/dashboard", linkLabel: "Open Dashboard" },
  { id: "v6.10.26", title: "A trend that stays with your discipline", bullets: ["Dashboard trends now show one discipline at a time, starting with your latest scored result. Switch disciplines without blending different shooting formats.", "Custom date choices stay selected, and missing final scores are no longer guessed from incomplete miss logs."], href: "/dashboard", linkLabel: "Open Dashboard" },
  { id: "v5.10.26", title: "Put your insights to work", bullets: ["Take a Lab Insights suggestion into a new training log and choose whether to add it to your note. Your existing text is preserved and no result is invented.", "Prepare a separate Coach brief with the same period and discipline, then review it before sharing."], href: "/lab-insights", linkLabel: "Open Lab Insights" },
  { id: "v4.10.26", title: "A clearer answer from Lab Insights", bullets: ["See one main development priority at the top, followed by evidence, ways to practise and what to check next.", "Incomplete AI responses now show a retry message instead of being presented as finished insights; long-running requests time out safely."], href: "/lab-insights", linkLabel: "Open Lab Insights" },
  { id: "v3.10.26", title: "Choose the right view for your development", bullets: ["Switch Lab Insights to 3, 6 or 12 months, or your full saved session history, without typing dates.", "Choose one discipline to explore; custom dates and individual session selection remain available."], href: "/lab-insights", linkLabel: "Open Lab Insights" },
  { id: "v2.10.26", title: "More reliable analysis evidence", bullets: ["Missing scores stay unknown instead of being estimated from a potentially incomplete miss log.", "Repeated miss categories stay within their discipline and distinguish one-session repetition from patterns across several sessions."], href: "/lab-insights", linkLabel: "Open Lab Insights" },
  { id: "v1.10.26", title: "Find your focus in Lab Insights", bullets: ["Start with one clear action to generate your development direction; dates, sessions and reviewed context are together under Analysis settings.", "Keep AI insights separate from data summaries, with clearer limits when your records do not support a technical conclusion.", "Read the page more comfortably on your phone, with compact navigation and date fields that stay within the screen."], href: "/lab-insights", linkLabel: "Open Lab Insights" },
  { id: "v35.09.26", title: "See the bigger picture in Lab Insights", bullets: ["Start with a full year of results when exploring training priorities, and adjust the dates whenever you need.", "Find Dashboard actions and the Performance trend with less clutter on your phone; chart details remain available when you open them."], href: "/lab-insights", linkLabel: "Open Lab Insights" },
  { id: "v34.09.26", title: "Turn results into a training direction", bullets: ["Open Lab Insights to explore patterns, priorities and ways to train, with AI suggestions kept separate from observed results.", "Use Performance for the numbers and Coach brief when you want to bring evidence and questions to a coach."], href: "/lab-insights", linkLabel: "Open Lab Insights" },
  { id: "v33.09.26", title: "Review reflections from your journal", bullets: ["Open a saved competition note and review optional coaching suggestions without leaving Personal notes.", "Only the suggestions you accept can support Coach Report; your raw note is not silently interpreted."], href: "/notes", linkLabel: "Open personal notes" },
  { id: "v32.09.26", title: "Find your personal notes", bullets: ["See your saved competition and training notes together in a private journal.", "Filter by discipline, search your loaded notes and open the session to edit or review your reflection."], href: "/notes", linkLabel: "Open personal notes" },
  { id: "v31.09.26", title: "Get started right away", bullets: ["Create an account, confirm your email and start using Clay Performance Lab without waiting for beta approval.", "Your results and training remain private to your account."], href: "/login?signup=1", linkLabel: "Create an account" },
  { id: "v30.09.26", title: "Finish an imported result in one place", bullets: ["Add your personal note right on the saved competition, then confirm the gun and ammunition you actually used.", "Choose recently used equipment, add a new profile without leaving the result, and record more than one ammunition type when needed.", "Older imported competitions keep equipment suggestions separate from saved historical facts."], href: "/results", linkLabel: "Open your results" },
  { id: "v29.09.26", title: "Clearer progress for Leirdue.net year searches", bullets: ["An unfinished year now stays marked as incomplete while the shared result index catches up.", "The daily background update processes more of the remaining results, so older competitions become available sooner without restarting your search."], href: "/import/leirdue", linkLabel: "Search Leirdue.net results" },
  { id: "v28.09.26", title: "Import results from large ClayArena competitions", bullets: ["Open public results pages with hundreds of shooters, including the Compak Sporting World Championship.", "Find your result when ClayArena shows your surname first with an extra profile initial, then review the score before saving."], href: "/import/clayarena", linkLabel: "Import a ClayArena result" },
  { id: "v27.09.26", title: "Import a full year of Leirdue.net results faster", bullets: ["Searches load all matching rows from the shared year index, including busy seasons with hundreds of source rows.", "Selected results are checked and saved together, while already imported results stay protected from duplicates."] },
  { id: "v26.09.26", title: "A calmer overview of your shooting", bullets: ["Dashboard shows recent results with one path to the full history and keeps coach reports close at hand.", "Result history focuses on saved results; competition activity lives on Performance, with less-used result actions under Details."] },
  { id: "v25.09.26", title: "Pick up training faster", bullets: ["Continue a draft or incomplete score sheet directly from Log training.", "Start a simple log or new score sheet with fewer choices on screen; detailed logging remains available when needed."] },
  { id: "v24.09.26", title: "Save competition scores with less setup", bullets: ["Enter your score and target count right on the competition form, or leave both blank until the result is known.", "Find optional winning score, source link and shared target setup when you need them; saved results no longer repeat the same next-step prompts."] },
  { id: "v23.09.26", title: "Import a result from one link", bullets: ["Paste a Leirdue.net or ClayArena link first; we open its results automatically for review.", "Choose a Leirdue.net result list only when the event link needs it. Search earlier Leirdue.net results when you do not have a link."] },
  { id: "v22.09.26", title: "Reliable Leirdue.net source checks", bullets: ["If a source comparison cannot be saved, see a clear error and retry the check.", "Only saved comparisons are shown as ready for review and update."] },
  { id: "v21.09.26", title: "Match the right Leirdue.net shooter", bullets: ["A source check now requires the saved shooter and result list to match before suggesting an update.", "If the source contains equally likely rows, review the result manually instead of applying an uncertain change."] },
  { id: "v20.09.26", title: "Review the latest result before updating", bullets: ["If you edit a result after checking Leirdue.net, refresh the source before applying its changes.", "Your newer corrections stay intact until you review a fresh comparison."] },
  { id: "v19.09.26", title: "Safer Leirdue.net source updates", bullets: ["Keep your saved score and event details when a value is missing from the source page.", "Review unavailable source fields without accidentally applying an empty value."] },
  { id: "v18.09.26", title: "Clearer Leirdue.net search recovery", bullets: ["If your sign-in has expired, see that immediately instead of waiting through a long search.", "Sign in again, then search your results as usual."] },
  { id: "v17.09.26", title: "Continue when sign analysis fails", bullets: ["Go straight to manual post setup if a sign photo cannot be analyzed.", "Keep the saved sign photo available while entering the targets yourself."] },
  { id: "v16.09.26", title: "Read repeated pairs on post signs", bullets: ["A clearly marked count such as four report pairs can fill four presentations in the sign review.", "Check the proposed order and labels against your photo before applying the setup."] },
  { id: "v15.09.26", title: "Keep the right post sign with its review", bullets: ["Replace a post sign photo without a late analysis from the previous photo taking over.", "Review the latest photo before applying its target setup."] },
  { id: "v14.09.26", title: "Keep shooters separate in scorecard review", bullets: ["Recognize separate named shooters when a scorecard has short rows.", "Review each person’s result before applying scorecard details."] },
  { id: "v13.09.26", title: "Select a scorecard crop by dragging", bullets: ["Drag across a scorecard photo to mark the area you want to keep, including on a phone.", "Move or resize the selected area before analyzing the photo."] },
  { id: "v12.09.26", title: "Choose where to import a result", bullets: ["Open Import and choose Leirdue.net or ClayArena before searching.", "Already have a results link? Paste it to open the right import page."] },
  { id: "v11.09.26", title: "Short guides when you need them", bullets: ["Getting started now gives you a simple path from your profile to your first result and Performance.", "Follow short guides for result import, scorecard photos and Training Score Sheets.", "Reopen page help with How this works, even after choosing Got it or Skip."] },
  { id: "v10.09.26", title: "Save competitions with fewer choices", bullets: ["Start with one recommended Add competition action and add detail only when it is useful.", "Import a published ClayArena or Leirdue.net result from Log competition or Results history.", "Find live score sheets, quick scoring and detailed setup under Other ways to start."] },
  { id: "v9.09.26", title: "Find more Leirdue.net results", bullets: ["Find results when your Leirdue.net name includes or omits a middle name or harmless club suffix.", "See matching results even when a discipline uses a different spelling or is not one of the previous defaults.", "Keep uncertain name matches out of automatic selection and review every result before importing."] },
  { id: "v8.09.26", title: "Import public ClayArena results", bullets: ["Paste a public ClayArena competition results link and find your shooter row.", "Review and correct the score, target total, discipline and venue before saving.", "Keep shoot-off scores separate from the base competition score and avoid importing the same result twice."], href: "/import/clayarena", linkLabel: "Import a ClayArena result" },
  { id: "v7.09.26", title: "Import FITASC Sporting scorecards", bullets: ["Add a scorecard photo to a FITASC Sporting competition without setting up every target first.", "Review the stands and target counts detected from the card before applying the result.", "Keep missing target details unknown instead of filling them with guesses."] },
  { id: "v6.09.26", title: "Review Leirdue results more clearly", bullets: ["Focus on the event, score, series and shooter match before importing a result.", "Use a simpler review flow without technical import details getting in the way.", "Read import, result and analysis screens more reliably in both Light and Dark appearance."] },
  { id: "v5.09.26", title: "Bring clearer evidence to Coach Report", bullets: ["See recurring self-reports separately from reviewed AI hypotheses across selected sessions.", "Understand report confidence through plain-language reasons and source sessions.", "Take focused questions to your coach without private note text becoming an unsupported diagnosis."] },
  { id: "v4.09.26", title: "Keep reflection evidence clear in Analysis", bullets: ["See your selected context and accepted self-reports separately from observed scorecard facts.", "Treat accepted AI suggestions as reviewed hypotheses to investigate, never proven causes.", "Keep raw private reflection text from silently creating training priorities."] },
  { id: "v3.09.26", title: "Review insights from your competition reflection", bullets: ["Choose when to interpret a saved private Competition reflection.", "Edit, accept or reject each suggestion before it can support coaching analysis.", "Keep your own reports separate from reviewed AI hypotheses and observed results."] },
  { id: "v2.09.26", title: "Add quick context after a competition", bullets: ["Mark conditions, focus, target types or equipment changes in seconds.", "Save a short private reflection without setting up targets or logging every miss.", "Use your own context in private analysis while keeping it separate from proven scorecard facts."] },
  { id: "v1.09.26", title: "Keep scoring through connection loss", bullets: ["Continue using an opened Training or Competition Score Sheet when your connection drops.", "See when changes are saved on your device and sync them safely when you reconnect.", "Review both versions before deciding what to keep if the server changed elsewhere."] },
  { id: "v14.08.26", title: "Add scored competition results to your profile", bullets: ["Review a finalized Competition Score Sheet result when an organizer linked your CPL profile.", "Add it to your own Results with known missed target positions ready for personal review.", "Claiming is explicit and duplicate-safe while the organizer's scored result remains separate."] },
  { id: "v13.08.26", title: "Use the programme that was actually shot", bullets: ["Start from built-in Compak or Sporttrap programme structures.", "Correct a competition programme when an older or locally modified setup was used.", "Build a custom programme when the event does not match a standard template."] },
  { id: "v12.08.26", title: "Cleaner setup across shooting disciplines", bullets: ["Use one consistent discipline model across Training and Competition Score Sheets.", "See discipline-appropriate Post, Stand or Plate wording throughout setup and results.", "Keep current Compak and Leirduesti behavior while preparing other shooting formats for dedicated support later."] },
  { id: "v11.08.26", title: "Find CPL shooters faster", bullets: ["Search opted-in CPL profiles by name when adding shooters to a score sheet.", "Keep guest shooters fully supported when no account should be linked.", "Linked profiles keep the event name as a snapshot, so old results do not change after profile edits."] },
  { id: "v10.08.26", title: "Export finalized competition results", bullets: ["Open a clean finalized result view with every shooter, course or post score and overall total.", "Print the result or save it as a PDF through your browser.", "Download a UTF-8 CSV while ties, corrections and incomplete coverage stay clearly marked."] },
  { id: "v9.08.26", title: "Finalize competition results", bullets: ["Review scoring coverage before locking a Competition Score Sheet.", "Finalize the result as read-only, with incomplete targets clearly flagged when you explicitly accept them.", "Reopen deliberately for corrections, then finalize again when the result is ready."] },
  { id: "v8.08.26", title: "Score competitions live", bullets: ["Create a Competition Score Sheet and score shooters target by target from your phone or tablet.", "Use fast Field Mode, Compak sequencing and automatic running totals.", "Keep scoring through temporary connection loss with Competition-specific local recovery."] },
  { id: "v7.08.26", title: "Review one course from a saved scorecard photo", bullets: ["Analyze a saved scorecard photo for one Compak course without requiring the full Competition card.", "Keep other courses unknown while saving the course score and reviewed target detail you actually know.", "Your overall Competition result stays unchanged while you add course detail later."] },
  { id: "v6.08.26", title: "Keep scorecard photos with your result", bullets: ["Attach multiple scorecard photos directly to a Competition.", "Link each photo to a course or keep it with the whole session.", "Open, reassign, replace or remove your private scorecard evidence later."] },
  { id: "v5.08.26", title: "Save partial Compak programmes", bullets: ["Save a known Compak presentation pattern without choosing a guessed FITASC scheme.", "Keep each course clearly marked as Exact, Partial or Unknown.", "Add an exact scheme later without losing the programme information you remembered."] },
  { id: "v4.08.26", title: "Official CPL app icon", bullets: ["Clay Performance Lab now uses the gold CP and clay mark as its app icon.", "Fresh home-screen installations and browser tabs use the new branding.", "Existing iPhone installations may need to be removed and added again to refresh the icon."] },
  { id: "v3.08.26", title: "What’s new in the app", bullets: ["Recent meaningful improvements are now collected in one place.", "Open What’s new from Menu → Support.", "A small New marker shows when an update has not been opened on this device."] },
  { id: "v2.08.26", title: "Safer result import review", bullets: ["Review and correct imported Leirdue.net results before saving.", "Edit total targets, winning score and individual series values.", "Duplicate checking is repeated using the reviewed values."] },
  { id: "v1.08.26", title: "More useful training logs", bullets: ["Upgrade a quick training log into a detailed Training session.", "Keep the original date, score, location, notes and equipment.", "Continue adding posts, targets and miss details later."] },
  { id: "v3.07.26", title: "Better mobile app experience", bullets: ["Install Clay Performance Lab directly from the app menu.", "Use safer in-app back navigation on mobile.", "Enjoy improved layouts and controls on narrow phone screens."] },
  { id: "v2.07.26", title: "Faster scorecard review", bullets: ["Review a complete scorecard in one compact overview.", "Correct individual Hit, Miss or Unknown values before saving.", "Keep the original scorecard photo close while reviewing."] },
  { id: "v1.07.26", title: "Live training score sheets", bullets: ["Record each shooter’s hits and misses target by target.", "Move quickly between shooters and posts while scoring.", "Keep local progress during temporary connection problems."] },
];

validateWhatsNewEntries(WHATS_NEW_ENTRIES);
