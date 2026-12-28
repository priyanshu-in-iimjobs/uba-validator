// CSV import: Excel's "Save as > CSV UTF-8" -> spec. Columns (any order, case ignored):
// Screen, PageNames, Event, Params, Min, Max, Note. Only Screen and Event are required.
// Also the results export: the uploaded sheet with each row's verdict added.
import { status, extraCopies } from './matcher.js';

export function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');                     // Excel's UTF-8 marker
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// "actionType=click; actionSrc=Submit" -> {actionType: 'click', actionSrc: 'Submit'}.
// shortcut: a value cannot contain ";", edit such a rule as JSON (Export, edit, Import).
export const parseRules = text => Object.fromEntries(String(text ?? '').split(';').map(s => s.trim())
  .filter(kv => kv.indexOf('=') > 0)
  .map(kv => [kv.slice(0, kv.indexOf('=')).trim(), kv.slice(kv.indexOf('=') + 1).trim()]));

export const ruleText = params => Object.entries(params ?? {}).map(([k, v]) => `${k}=${v}`).join('; ');

// Where each known column is in a sheet's header row (-1 when absent). Import and the marked-up
// export both use it, so an exported row finds the spec event it was imported as.
const columnsOf = head => {
  const col = name => head.findIndex(h => String(h).trim().toLowerCase() === name);
  return { screen: col('screen'), pages: col('pagenames'), event: col('event'),
           params: col('params'), min: col('min'), max: col('max'), note: col('note') };
};
const getter = (at, r) => k => (at[k] >= 0 ? String(r[at[k]] ?? '').trim() : '');
const eventId = (event, params) => `${event}|${JSON.stringify(params)}`;
const pagesOf = get => { const p = get('pages').split(';').map(s => s.trim()).filter(Boolean); return p.length ? p : [get('screen')]; };
// A row goes to the screen of its name, else to the screen that already answers to one of its pageNames
// (usually the baseline's), so a feature sheet's events are caught where the app sends them.
const screenOf = (spec, name, pages) => spec.screens.find(s => s.name === name)
  ?? spec.screens.find(s => pages.some(p => (s.pageNames?.length ? s.pageNames : [s.name]).includes(p)));

// Merges rows into spec in place and returns how many rows it used. Same Screen + Event +
// Params replaces, so importing one sheet twice adds nothing.
export function importRows(spec, rows) {
  const [head = [], ...body] = rows;
  const at = columnsOf(head);
  if (at.screen < 0 || at.event < 0) throw new Error('The CSV needs a Screen and an Event column.');
  let used = 0;
  for (const r of body) {
    const get = getter(at, r);
    if (!get('screen') || !get('event')) continue;
    let screen = screenOf(spec, get('screen'), pagesOf(get));
    if (!screen) spec.screens.push(screen = { name: get('screen'), pageNames: [], events: [] });
    for (const p of get('pages').split(';').map(s => s.trim()).filter(Boolean))
      if (!(screen.pageNames ??= []).includes(p)) screen.pageNames.push(p);
    const params = parseRules(get('params'));
    const id = eventId(get('event'), params);
    const expected = { id, event: get('event'), params, note: get('note'),
                       count: { min: Number(get('min') || 1), ...(get('max') ? { max: Number(get('max')) } : {}) } };
    const i = screen.events.findIndex(e => e.id === id);
    if (i >= 0) screen.events[i] = expected; else screen.events.push(expected);
    used++;
  }
  return used;
}

// The spec as sheet rows, in the import format: the sheet to mark up when none was uploaded.
export const specRows = spec => [['Screen', 'PageNames', 'Event', 'Params', 'Min', 'Max', 'Note'],
  ...spec.screens.flatMap(s => (s.events ?? []).map(e => [s.name, (s.pageNames ?? []).join('; '), e.event,
    ruleText(e.params), String(e.count?.min ?? 1), e.count?.max == null ? '' : String(e.count.max), e.note ?? '']))];

// Same rules in any key order: ids differ for events made in the panel, and chrome.storage reorders keys.
const sameRules = (a = {}, b = {}) => Object.keys(a).length === Object.keys(b).length
  && Object.entries(a).every(([k, v]) => String(b[k]) === String(v));
const shown = v => v === undefined ? '(absent)' : v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v);

// The uploaded sheet with this session's verdict added to every event row: Status, Fired, Times
// fired, Missing params, Wrong values. Every original column and row is kept as it was; events no
// row covers are added at the end. state is run(spec, log).state; label maps status() to the
// panel's words. Results add up over every visit to a screen. ignore: param names the caller removed from
// the spec's rules (mark.mjs --ignore), so rows still find their events.
export function markSheet(rows, spec, state, label, ignore = []) {
  const [head = [], ...body] = rows;
  const at = columnsOf(head), width = head.length;
  const pad = r => [...r, ...Array(Math.max(0, width - r.length)).fill('')].slice(0, Math.max(width, r.length));
  const out = [[...head, 'Status', 'Fired', 'Times fired', 'Missing params', 'Wrong values']];
  for (const r of body) {
    const get = getter(at, r);
    if (!get('screen') || !get('event')) { out.push(r); continue; }    // section titles, blank rows
    const screen = screenOf(spec, get('screen'), pagesOf(get));
    const want = Object.fromEntries(Object.entries(parseRules(get('params'))).filter(([k]) => !ignore.includes(k)));
    const e = screen?.events?.find(x => x.event === get('event') && sameRules(x.params, want));
    if (!e) { out.push([...pad(r), 'Not in spec']); continue; }       // removed in the panel since
    const visit = state.screens[screen.name], res = visit?.results[e.id];
    const times = (res?.hits ?? 0) + (res?.wrong.length ?? 0);
    const order = Object.keys(want);                                   // the uploaded row's order, not storage's
    const bad = (res?.wrong.at(-1)?.diff ?? []).filter(d => !d.ok).sort((x, y) => order.indexOf(x.key) - order.indexOf(y.key));
    const isMissing = d => d.actual === undefined && d.rule !== '!absent';
    const say = d => isMissing(d) ? `${d.key} missing` : `${d.key}: expected ${d.rule}, got ${shown(d.actual)}`;
    const st = visit ? status(e, res, state.closed.has(screen.name)) : null;
    let missingCol = '', wrongCol = '';
    if (st === 'passed') {                          // a good copy had every param: later problems are notes
      const { overMax } = extraCopies(e, res);
      missingCol = 'none';
      wrongCol = [bad.length ? `passed, but another copy had: ${bad.map(say).join('; ')}` : '', overMax].filter(Boolean).join('; ') || 'none';
    } else if (times) {
      missingCol = bad.filter(isMissing).map(d => d.key).join(', ') || 'none';
      wrongCol = bad.filter(d => !isMissing(d)).map(say).join('; ') || 'none';
    }
    out.push([...pad(r), st ? label[st] : 'Not visited', !visit ? '' : times ? 'Yes' : 'No', visit ? String(times) : '', missingCol, wrongCol]);
  }
  const extra = (screenName, eventName, n, st) => {
    const r = Array(width).fill('');
    if (at.screen >= 0) r[at.screen] = screenName;
    if (at.event >= 0) r[at.event] = eventName;
    return [...r, st, 'Yes', String(n), '', ''];
  };
  const tally = (events, key) => events.reduce((m, ev) => m.set(key(ev), (m.get(key(ev)) ?? 0) + 1), new Map());
  for (const screen of spec.screens)
    for (const [name, n] of tally(state.screens[screen.name]?.unexpected ?? [], ev => ev.name))
      out.push(extra(screen.name, name, n, 'Unexpected (not in the spec for this screen)'));
  for (const [k, n] of tally(state.unknown, ev => `${ev.name}\u0000${ev.pageName ?? ''}`)) {
    const [name, page] = k.split('\u0000');
    out.push(extra('Unknown', name, n, page ? `Unknown (pageName ${page} is on no screen)` : 'Unknown (sent without pageName)'));
  }
  return out;
}

// Rows -> CSV text for Excel: UTF-8 marker, CRLF, quoting, and a leading = + - @ made inert,
// since values come from the app and Excel would run them as formulas.
export const toCsv = rows => '\uFEFF' + rows.map(r => r.map(v => {
  let c = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(c)) c = "'" + c;
  return /[",\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c;
}).join(',')).join('\r\n') + '\r\n';

// ---------- the baseline shipped in the extension (extension/baseline.csv) ----------

// The baseline file as a spec; its events carry baseline: true, so the panel can tell them apart.
export function baselineSpec(text) {
  const spec = { version: 1, screens: [] };
  importRows(spec, parseCsv(text));
  for (const s of spec.screens) for (const e of s.events) e.baseline = true;
  return spec;
}

// A short fingerprint of the baseline file: when it changes, the panel rebuilds on the new one.
export const textVersion = text => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36) + '.' + text.length;

// The spec on a (new) baseline: the baseline minus the events the tester deleted ("screen|id"),
// plus the tester's own events from mine (imported feature rows, edits, picks). A baseline event
// the tester edited is their own now (no baseline flag) and wins over the baseline's copy.
export function withBaseline(base, mine, removed = []) {
  const out = JSON.parse(JSON.stringify(base));
  for (const s of out.screens) s.events = s.events.filter(e => !removed.includes(`${s.name}|${e.id}`));
  for (const s of mine?.screens ?? []) {
    const own = (s.events ?? []).filter(e => !e.baseline);
    let t = out.screens.find(x => x.name === s.name);
    if (!t) {
      if ((s.events ?? []).length && !own.length) continue;     // a screen the new baseline dropped
      out.screens.push(t = { name: s.name, pageNames: [...(s.pageNames ?? [])], events: [] });
    } else for (const p of s.pageNames ?? []) if (!t.pageNames.includes(p)) t.pageNames.push(p);
    for (const e of own) { const i = t.events.findIndex(x => x.id === e.id); if (i >= 0) t.events[i] = e; else t.events.push(e); }
  }
  return out;
}
