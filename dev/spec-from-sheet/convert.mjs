// Analytics sheet (UBA sections) + code-events.json -> the extension's spec CSV, and a report of
// sheet-vs-code differences. Usage: node convert.mjs <sheet.csv> <code-events.json> <out.csv> <report.md>
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from '../../extension/csv.js';
const [sheetPath, codePath, outPath, reportPath] = process.argv.slice(2);
const code = JSON.parse(readFileSync(codePath, 'utf8'));
// every .dart file under lib/ next to code-events.json's source, for the "not found at all" check
const libDir = process.env.APP_LIB ?? new URL('../../../iimjobs-flutter/lib/', import.meta.url);
const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(f => f.isDirectory() ? walk(joinPath(d, f.name)) : f.name.endsWith('.dart') ? [joinPath(d, f.name)] : []);
let allDart = '';
try { allDart = walk(fileURLToPath(libDir)).map(f => readFileSync(f, 'utf8')).join('\n'); } catch { /* app checkout not next to this repo */ }
const rows = parseCsv(readFileSync(sheetPath, 'utf8'));

// ---- 1. sheet rows -> {event: {params: {key: [values] | '*'}, raw, old}} (UBA sections only)
const SKIP_KEYS = new Set(['analyticsSource', 'otherFields']);
// a value the sheet names by its code variable (card.wireName, the caller's source): any value passes
const VARIABLE = /^(\w+\.\w+|source)$/;
const ANY_VALUE = new Set(['pageName', 'sessionUsername']); // the screen already checks pageName; usernames differ per tester
const splitTop = s => { const r = []; let d = 0, cur = '';
  for (const c of s) { if (c === '[' || c === '{') d++; else if (c === ']' || c === '}') d--; else if (c === ',' && d === 0) { r.push(cur); cur = ''; continue; } cur += c; }
  r.push(cur); return r; };
function parseParams(text) {
  const out = {};
  // a missing comma before "key:" (e.g. "SaveAndProceed pageName:'Settings'") still starts a new param
  const tokens = splitTop(text).flatMap(t => t.split(/\s+(?=["']?\w+["']?\s*[:=])/));
  for (let t of tokens) {
    t = t.trim().replace(/^[^\w"'\[]+/, '')                               // stray characters before a key
      .replace(/^(["']?\w+["']?)\s+-\s+[^:=]*$/, '$1');                  // "jobID - integer": a note, not a value
    if (!t || t.startsWith('[')) continue;                                   // [source] = optional
    const m = t.match(/^["']*(\w+)["']*\s*(?:[:=]\s*([\s\S]*))?$/); if (!m) continue;
    const key = m[1]; if (SKIP_KEYS.has(key)) continue;
    if ((m[2] ?? '').trim().startsWith('{')) continue;                       // params: {jobId} | {...}: differs per button
    const vals = (m[2] ?? '').split(/[\/|]/).map(v => v.replace(/["'\[\]]/g, '').trim()).filter(Boolean);
    const rule = ANY_VALUE.has(key) || !vals.length || vals.some(v => VARIABLE.test(v)) ? '*' : vals;
    if (!(key in out) || out[key] === '*') out[key] = out[key] === '*' && rule !== '*' ? '*' : rule;
  }
  return out;
}
const sheet = {};
for (const r of rows) {
  const name = (r[0] ?? '').trim();
  if (name === 'AppsFlyer') break;                                          // UBA only: AppsFlyer and Firebase follow
  if (!/^[a-z]/.test(name)) continue;                                       // section headers start upper-case
  const old = /\bold\s*$/i.test(name), ev = name.replace(/[\s-]*old\s*$/i, '').trim();
  const params = parseParams(r[2] ?? '');
  if (sheet[ev]) {                                                          // listed twice: keep only what both rows ask for
    const a = sheet[ev].params, merged = {};
    for (const k of Object.keys(a)) if (k in params)
      merged[k] = a[k] === '*' || params[k] === '*' ? '*' : [...new Set([...a[k], ...params[k]])];
    sheet[ev].params = merged; sheet[ev].raw += ' || ' + (r[2] ?? '').trim();
  } else sheet[ev] = { params, raw: (r[2] ?? '').trim(), old };
}

// ---- 2. screens: pages joined by the events that share them; cross-screen events don't join pages
// Pages the extractor can't see. Category listing: pageName is the screen's own name
// (category_jobs_screen.dart _adSlotSource). Legacy events with no pageName: the panel counts them
// on the current screen, so list them on the screen whose code fires them.
// Apply Filters sends categoryPageClick with pageName Category / Tag / Search (category_jobs_filters_bottom_sheet _page).
const EXTRA = { categoryPageView: ['CategoryScreen', 'Category'], searchResultPageView: ['SearchScreen'],
  categoryPageClick: ['CategoryScreen', 'Category', 'SearchScreen', 'Search'], filterJobListingClick: ['CategoryScreen', 'SearchScreen'],
  ...Object.fromEntries(['registrationPersonalPageView', 'registrationPersonalPageClick', 'registrationResumeUploadPageView',
    'registrationEducationPageView', 'registrationEducationPageClick', 'registrationProfessionalPageView',
    'registrationProfessionalPageClick', 'registrationResumeSkillsRecomPageView', 'appRegistrationComplete',
    'tagselectionPageView', 'registrationTagsSelectionView'].map(e => [e, ['Personal Details']])),
  companyLogosView: ['Explore'], companyLogosClick: ['Explore'],
  companyBannerView: ['SimilarJobs', 'JobDetail'], companyBannerClick: ['SimilarJobs', 'JobDetail'],
  jsGoogleLoginClick: ['Login', 'Signup'],
  jdPageClick: ['JobDetail', 'JD'] }; // job detail views send pageName JD, its clicks JobDetail: one screen // its pageName key is spelt PageName, so it counts on the current screen
// sent without a pageName: placed where they fire, but they must not join pages into screens
const NO_PAGE = Object.keys(EXTRA).filter(e => !['categoryPageView', 'searchResultPageView', 'categoryPageClick', 'filterJobListingClick', 'jdPageClick'].includes(e));
const CROSS = new Set(['jobClick', 'surveyClick', 'surveyView', 'liveEventStoryClick', 'liveEventBannerClick',
  'liveEventBannerView', 'swipe_hint_shown', 'hiristPromemberPageClick', 'categoryPageClick', 'filterJobListingClick', ...NO_PAGE]);
const pagesOf = ev => [...(code[ev]?.pageName ?? []), ...(EXTRA[ev] ?? [])].filter(p => !p.startsWith('<'));
const profilePages = new Set([...pagesOf('myProfilePageView'), ...pagesOf('myProfilePageClick')]);
const placedPages = ev => pagesOf(ev).filter(p => !(ev.startsWith('onBoarding') && profilePages.has(p)));
const par = {}; const find = x => par[x] === x ? x : (par[x] = find(par[x]));
const join = (a, b) => { par[a] ??= a; par[b] ??= b; par[find(a)] = find(b); };
for (const ev of new Set([...Object.keys(code), ...Object.keys(EXTRA)])) {
  if (CROSS.has(ev)) continue;
  // onboarding and profile share a few page names; keep profile's pages out of onboarding's screen
  const ps = placedPages(ev);
  ps.forEach(p => par[p] ??= p); for (let i = 1; i < ps.length; i++) join(ps[0], ps[i]);
}
const groups = {}; for (const p in par) (groups[find(p)] ??= []).push(p);
const NAMES = { 'Chat List': 'Chat', 'Course Enquiry Info': 'Course', 'My Interviews': 'Interviews', JobDetail: 'Job Detail',
  'RoundZero Create': 'RoundZero', LoginHome: 'Login Home', 'Resume Preview': 'My Profile', 'Personal Details': 'Onboarding',
  'Early Applicant Activation': 'Early Applicant', SimilarJobs: 'Similar Jobs', CategoryScreen: 'Category Jobs', SimilarJobsApply: 'Similar Jobs Apply',
  jobfeed: 'Year Wrap' }; // Year Wrap's events send pageName 'jobfeed', lower-case: a screen apart from Jobfeed
const screens = Object.values(groups).map(pages => ({
  name: NAMES[pages.find(p => NAMES[p])] ?? pages.find(p => p === 'Settings') ?? pages[0], pages }));

// ---- 3. rows: each sheet event on every screen it fires on
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rule = vals => {
  if (vals === '*') return '*';
  const alts = vals.map(v => v.includes('$') ? v.split(/\$\w+/).map(esc).join('.+') : esc(v));
  return alts.length === 1 && !vals[0].includes('$') ? vals[0] : `re:^(${alts.join('|')})$`;
};
const out = [['Screen', 'PageNames', 'Event', 'Params', 'Min', 'Max', 'Note']];
const notPlaced = [];
const csvCell = s => /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
for (const [ev, s] of Object.entries(sheet)) {
  const on = screens.filter(sc => placedPages(ev).some(p => sc.pages.includes(p)));
  if (!on.length) { notPlaced.push(ev); continue; }
  const params = Object.entries(s.params).map(([k, v]) => `${k}=${rule(v)}`).join('; ');
  for (const sc of on) out.push([sc.name, sc.pages.join('; '), ev, params, '1', '', s.old ? 'old event name' : '']);
}
out.splice(1, Infinity, ...out.slice(1).sort((a, b) => a[0].localeCompare(b[0]) || a[2].localeCompare(b[2])));
writeFileSync(outPath, '\uFEFF' + out.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n');

// ---- 4. report: where the sheet and the code disagree
const lines = ['# UBA sheet vs app code', '',
  'Made by dev/spec-from-sheet from the analytics sheet and a static read of iimjobs-flutter\'s *_uba_events.dart files.',
  'A static read misses values built at run time, so treat each line as a lead to check, not a verdict.', ''];
const codeOnly = Object.keys(code).filter(ev => !sheet[ev] && pagesOf(ev).length);
// the code is searched as a whole: an event name the helper files miss may still be logged elsewhere
const inCode = e => code[e] || allDart.includes(`'${e}'`);
lines.push(`## In the sheet, but not found anywhere in the app code (left out of the spec; check the name)\n`, ...notPlaced.filter(e => !inCode(e)).map(e => `- ${e}`));
lines.push(`\n## In the sheet, sent from shared code with no fixed screen (left out of the spec; they show as Unexpected where they fire)\n`, ...notPlaced.filter(inCode).map(e => `- ${e}`));
lines.push(`\n## Sent without a pageName: checked on whichever screen the panel is on\n`, ...NO_PAGE.filter(e => sheet[e]).map(e => `- ${e} (listed on ${[...new Set(EXTRA[e].map(p => screens.find(sc => sc.pages.includes(p))?.name))].join(', ')})`));
lines.push(`\n## Sent by the app, not in the sheet (not checked: they show as Unknown or Unexpected)\n`, ...codeOnly.map(e => `- ${e}`));
lines.push(`\n## Values the app sends that the sheet doesn't allow (will show as Wrong params)\n`);
for (const [ev, s] of Object.entries(sheet)) {
  if (!code[ev]) continue;
  for (const [k, allowed] of Object.entries(s.params)) {
    if (!Array.isArray(allowed)) continue;
    const r = rule(allowed), re = r.startsWith('re:') ? new RegExp(r.slice(3)) : { test: v => v === r };
    const extra = (code[ev].values[k] ?? []).filter(v => !v.startsWith('<') && !re.test(v));
    if (extra.length) lines.push(`- ${ev} ${k}: ${extra.join(', ')}`);
  }
}
lines.push(`\n## Params the sheet asks for that the app code doesn't send (will show as Wrong params)\n`);
for (const [ev, s] of Object.entries(sheet)) {
  if (!code[ev]?.keys.length || notPlaced.includes(ev) || code[ev].dynamicKeys) continue; // keys added at run time can't be seen
  const miss = Object.keys(s.params).filter(k => !code[ev].keys.includes(k) && !['sessionUsername'].includes(k));
  if (miss.length) lines.push(`- ${ev}: ${miss.join(', ')}`);
}
writeFileSync(reportPath, lines.join('\n') + '\n');
console.log(`${out.length - 1} rows, ${screens.length} screens -> ${outPath}`);
console.log(screens.map(s => `${s.name} [${s.pages.length}]`).join(' | '));
