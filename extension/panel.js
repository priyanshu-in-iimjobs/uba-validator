// The side panel: receives frames from bridge.js, keeps the session log, draws the results and
// edits the screen memory (spec) in chrome.storage.local.
import { parseFrame, run, status, extraCopies } from './matcher.js';
import { parseCsv, importRows, parseRules, ruleText, specRows, markSheet, toCsv, baselineSpec, textVersion, withBaseline } from './csv.js';

const UNKNOWN = '\u0000unknown';               // select value for the "Unknown screens" view
const DEFAULT_PICK = ['actionType', 'actionSrc']; // params ticked by default in "Add to spec"
const STALE_MS = 60_000;
const LABEL = { pending: 'Pending', passed: 'Passed', wrong: 'Wrong params', missing: 'Missing' };

const $ = sel => document.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const show = v => v === undefined ? '(absent)' : v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v);
const time = ms => new Date(ms).toLocaleTimeString();

const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
let { spec, baseline: meta } = await chrome.storage.local.get(['spec', 'baseline']);
meta ??= { version: null, removed: [] };            // removed: baseline events the tester deleted, "screen|id"
// The baseline ships in the extension: testers never import it. A new baseline file (after a git pull
// and Reload) is merged in once, keeping the tester's own events and deletions.
const baseText = await fetch(chrome.runtime.getURL('baseline.csv')).then(r => (r.ok ? r.text() : ''), () => '');
if (baseText && meta.version !== textVersion(baseText)) {
  spec = withBaseline(baselineSpec(baseText), spec, meta.removed);
  meta.version = textVersion(baseText);
  await chrome.storage.local.set({ spec, baseline: meta });
}
spec ??= { version: 1, screens: [] };
// which build and baseline this tester has, so an update can be confirmed at a glance
const baseCount = baseText ? baselineSpec(baseText).screens.reduce((n, s) => n + s.events.length, 0) : 0;
document.getElementById('about').textContent = `v${chrome.runtime.getManifest().version} · baseline ${baseCount} events`;

let log = [];            // {event} | {reset} | {finish} | {lock}; every result is recomputed from it
let page = null, lastSeq = 0, lastAt = 0, ready = false;
const openedAt = Date.now();
let viewing = null;      // screen picked in the select; null follows the app
let armed = null;        // delete button waiting for its confirming second click
let pendingImport = null;
let selectHtml = '';
let queued = false;      // a draw is already scheduled
const early = [];

function render() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; draw(); });
}

function onFrame(msg) {
  if (msg.page !== page) { page = msg.page; lastSeq = 0; }   // inspector reloaded: keep results, restart seq
  if (msg.seq <= lastSeq) return;                            // seen already
  lastSeq = msg.seq;
  const events = parseFrame(msg.data);
  if (!events.length) return;
  lastAt = msg.at;
  for (const event of events) log.push({ event, at: msg.at });
  render();
}

chrome.runtime.onMessage.addListener((req, sender) => {
  if (req.kind !== 'frame' || sender.tab?.id !== tab?.id) return;
  if (ready) onFrame(req.msg); else early.push(req.msg);
});
const history = tab?.id == null ? null : await chrome.tabs.sendMessage(tab.id, { kind: 'history' }).catch(() => null);
if (!history) notice('This tab is not an inspector page the extension watches. Open the UBA inspector, '
  + 'reload it, then open this panel from that tab. (Hosts are listed in manifest.json.)');
for (const m of [...(history ?? []), ...early].sort((a, b) => a.seq - b.seq)) onFrame(m);
ready = true;

// The relay helper (background.js): start it, show its status, and when this panel was opened on some
// other tab, open the inspector it serves and rebind the panel to that tab.
let opening = false, setupShown = false;
const missing = r => /not found/i.test(r?.error ?? '');   // Chrome: "Specified native messaging host not found."
const relayText = r => !r ? 'Relay: starting…'
  : missing(r) ? 'Relay: one-time setup needed (see the note at the top)'
  : r.error ? `Relay: ${r.error}`
  : `Relay :${r.port} ${r.relay} · phone: ${r.phone} · app: ${r.apps ? 'connected' : 'not connected'}`;
async function openInspector(port) {
  const url = `http://localhost:${port}/`;
  if (opening || tab?.url?.startsWith(url)) return;      // already on it: the notice says to reload it
  opening = true;
  const [open] = await chrome.tabs.query({ url: `${url}*` });
  const t = open ? await chrome.tabs.update(open.id, { active: true }) : await chrome.tabs.create({ url });
  if (t.status === 'complete') return location.reload();
  chrome.tabs.onUpdated.addListener((id, info) => { if (id === t.id && info.status === 'complete') location.reload(); });
}
function showRelay(r) {
  $('#relay').textContent = relayText(r);
  if (missing(r) && !setupShown) {
    setupShown = true;
    notice('One-time setup: let this extension start the UBA inspector. Click <b>Set up</b>, choose <b>Keep</b> if Chrome '
      + 'warns about the download, then open the file. If Windows asks, click More info → Run anyway.',
      '<button data-action="setup-relay">Set up</button>');
  }
  if (r?.port && setupShown) { setupShown = false; notice(''); }
  if (!history && r?.port) openInspector(r.port);
}
chrome.storage.session.get('relay').then(x => showRelay(x.relay));
chrome.storage.onChanged.addListener((c, area) => { if (area === 'session' && c.relay) showRelay(c.relay.newValue); });
// asked again every 3 s: picks the helper up right after setup, and restarts it if it stops
chrome.runtime.sendMessage({ kind: 'start-relay' });
setInterval(() => chrome.runtime.sendMessage({ kind: 'start-relay' }), 3000);

chrome.storage.onChanged.addListener(c => { if (c.spec) { spec = c.spec.newValue ?? { version: 1, screens: [] }; render(); } });
const save = () => chrome.storage.local.set({ spec });
// a deleted baseline event must stay deleted when a newer baseline is merged in
const forget = (events, screenName) => {
  const keys = events.filter(e => e.baseline).map(e => `${screenName}|${e.id}`);
  if (keys.length) { meta.removed = [...new Set([...meta.removed, ...keys])]; chrome.storage.local.set({ baseline: meta }); }
};
const screenNamed = name => spec.screens.find(s => s.name === name);

function notice(html, buttons = '') {
  const n = $('#notice');
  n.hidden = !html;
  n.innerHTML = html ? `<span>${html}</span>${buttons}<button data-action="dismiss" aria-label="Close">×</button>` : '';
}

// ---------- drawing ----------

function draw() {
  const { state, current, locked } = run(spec, log);
  const shown = viewing === UNKNOWN || screenNamed(viewing) ? viewing : current?.name ?? spec.screens[0]?.name ?? null;

  const html = `<option value="">Follow the app${current ? ` (${esc(current.name)})` : ''}</option>`
    + spec.screens.map(s => `<option value="${esc(s.name)}">${esc(s.name)}</option>`).join('')
    + (state.unknown.length ? `<option value="${UNKNOWN}">Unknown screens</option>` : '');
  if (html !== selectHtml) { $('#screen').innerHTML = selectHtml = html; }
  $('#screen').value = viewing === shown ? viewing ?? '' : '';
  $('#lock').textContent = locked ? `Unlock ${locked.name}` : 'Lock';

  $('#main').innerHTML = overview(state, current, shown)
    + (shown === UNKNOWN ? unknownView(state) : shown ? screenView(screenNamed(shown), state, current) : emptyView());
  $('#recent').innerHTML = log.filter(i => i.event).slice(-50).reverse().map(({ event, at }) =>
    `<li><span class="muted">${time(at)}</span> <b>${esc(event.name)}</b> <span class="muted">${esc(event.pageName ?? '(no pageName)')}</span></li>`).join('');
  drawConn();
}

function drawConn() {
  const n = log.filter(i => i.event).length;
  const age = lastAt ? Date.now() - lastAt : Date.now() - openedAt;
  const el = $('#conn');
  el.classList.toggle('stale', age > STALE_MS);
  el.textContent = lastAt
    ? `${n} UBA event${n === 1 ? '' : 's'} · last ${Math.round(age / 1000)} s ago${age > STALE_MS ? ' · no events for a minute: is the app still connected?' : ''}`
    : age > STALE_MS ? 'No UBA events yet. Check the IP and port in the app: Test mode > UBA Tester.' : 'Waiting for UBA events…';
}
setInterval(drawConn, 1000);

function tally(screen, state) {
  const visit = state.screens[screen.name], closed = state.closed.has(screen.name);
  const t = { passed: 0, wrong: 0, missing: 0, pending: 0 };
  for (const e of screen.events ?? []) t[status(e, visit?.results[e.id], closed)]++;
  return { t, visited: !!visit, unexpected: visit?.unexpected.length ?? 0 };
}

function overview(state, current, shown) {
  if (!spec.screens.length) return '';
  const chips = spec.screens.map(s => {
    const { t, visited, unexpected } = tally(s, state);
    const bad = t.wrong + t.missing;
    const cls = !visited ? 'idle' : bad ? 'bad' : t.pending ? 'open' : 'good';
    return `<button class="chip ${cls}${s.name === shown ? ' shown' : ''}" data-action="view" data-name="${esc(s.name)}"
      title="${visited ? `${t.passed} passed, ${bad} failed, ${t.pending} pending, ${unexpected} unexpected` : 'not visited'}">
      ${s.name === current?.name ? '● ' : ''}${esc(s.name)} <span>${t.passed}/${(s.events ?? []).length}</span></button>`;
  }).join('');
  const unknown = state.unknown.length
    ? `<button class="chip bad${shown === UNKNOWN ? ' shown' : ''}" data-action="view" data-name="${UNKNOWN}">Unknown <span>${state.unknown.length}</span></button>` : '';
  return `<nav class="chips" aria-label="Screens">${chips}${unknown}</nav>`;
}

const emptyView = () => `<p class="empty">No screens yet. Add one, import a CSV or a JSON export, or just use the app:
  events from screens nobody listed appear under <b>Unknown</b>, ready to add in one click.</p>`;

function screenView(screen, state, current) {
  const visit = state.screens[screen.name], closed = state.closed.has(screen.name);
  const rows = (screen.events ?? []).map(e => {
    const r = visit?.results[e.id], st = status(e, r, closed);
    const min = Number(e.count?.min ?? 1), max = e.count?.max;
    const want = max == null ? `${min}+` : max === min ? `${min}` : `${min}–${max}`;
    const lastWrong = r?.wrong.at(-1), { overMax } = extraCopies(e, r);
    // on a passed row these are notes: the status stays Passed (user decision)
    const why = (lastWrong ? `${st === 'passed' ? '<div class="muted">Another copy had:</div>' : ''}<ul class="diff">${lastWrong.diff.filter(d => !d.ok).map(d =>
      `<li><code>${esc(d.key)}</code> expected <code>${esc(d.rule)}</code>, got <code>${esc(show(d.actual))}</code></li>`).join('')}</ul>` : '')
      + (overMax ? `<div class="muted">${esc(overMax)}</div>` : '');
    const key = `event:${screen.name}:${e.id}`;
    return `<tr class="st-${st}">
      <td><span class="badge ${st}">${LABEL[st]}</span></td>
      <td><b>${esc(e.event)}</b>${e.baseline ? ' <span class="muted" title="Built into the extension: the events this screen already sent before any new feature">baseline</span>' : ''}${e.params && Object.keys(e.params).length ? `<div class="rules">${esc(ruleText(e.params))}</div>` : ''}
        ${e.note ? `<div class="muted">${esc(e.note)}</div>` : ''}${why}</td>
      <td class="num" title="seen / wanted">${r?.hits ?? 0} / ${want}</td>
      <td class="acts"><button data-action="edit-event" data-name="${esc(screen.name)}" data-id="${esc(e.id)}">Edit</button>
        <button data-action="delete-event" data-name="${esc(screen.name)}" data-id="${esc(e.id)}">${armed === key ? 'Confirm' : 'Delete'}</button></td>
    </tr>`;
  }).join('');

  const groups = new Map();
  (visit?.unexpected ?? []).forEach((ev, i) => {
    const g = groups.get(ev.name) ?? { n: 0, i };
    groups.set(ev.name, { n: g.n + 1, i });            // keep the latest copy for "Add to spec"
  });
  const unexpected = [...groups].map(([name, g]) => {
    const ev = visit.unexpected[g.i];
    return `<li><b>${esc(name)}</b>${g.n > 1 ? ` ×${g.n}` : ''}
      <div class="rules">${esc(ruleText(Object.fromEntries(Object.entries(ev.params).filter(([k]) => k !== 'analyticsSource').map(([k, v]) => [k, show(v)]))))}</div>
      <button data-action="pick" data-name="${esc(screen.name)}" data-index="${g.i}">Add to spec</button></li>`;
  }).join('');

  return `<section class="screen">
    <div class="screen-head">
      <h2>${esc(screen.name)}${screen.name === current?.name ? ' <span class="tag">current</span>' : ''}${closed ? ' <span class="tag" title="Left or finished: pending events count as missing">closed</span>' : ''}</h2>
      <span class="muted">pageName: ${esc((screen.pageNames?.length ? screen.pageNames : [screen.name]).join('; '))}</span>
      <div class="acts">
        <button data-action="new-event" data-name="${esc(screen.name)}">Add event</button>
        <button data-action="edit-screen" data-name="${esc(screen.name)}">Edit</button>
        <button data-action="reset" data-name="${esc(screen.name)}">Reset</button>
        <button data-action="delete-screen" data-name="${esc(screen.name)}">${armed === `screen:${screen.name}` ? 'Confirm' : 'Delete'}</button>
      </div>
    </div>
    ${visit ? '' : '<p class="muted">Not visited in this session yet.</p>'}
    ${rows ? `<table><tbody>${rows}</tbody></table>` : '<p class="muted">No expected events. Add one, or add an unexpected event below.</p>'}
    ${unexpected ? `<h3>Unexpected on this screen</h3><ul class="unexpected">${unexpected}</ul>` : ''}
  </section>`;
}

function unknownView(state) {
  const groups = new Map();
  for (const ev of state.unknown) {
    const g = groups.get(ev.pageName) ?? { n: 0, names: new Set() };
    g.n++; g.names.add(ev.name); groups.set(ev.pageName, g);
  }
  return `<section class="screen"><h2>Unknown screens</h2>
    <p class="muted">Events whose pageName no screen lists. Add the screen, and its events are judged at once.</p>
    <ul class="unexpected">${[...groups].map(([pageName, g]) => `<li><b>${esc(pageName)}</b> ×${g.n}
      <div class="rules">${esc([...g.names].join(', '))}</div>
      <button data-action="add-unknown" data-name="${esc(pageName)}">Add screen</button></li>`).join('')}</ul></section>`;
}

// ---------- forms (kept outside #main, so live events do not wipe what is being typed) ----------

function openForm(html) {
  const f = $('#form');
  f.innerHTML = html;
  f.hidden = false;
  f.querySelector('input, select')?.focus();
}
const closeForm = () => { $('#form').hidden = true; $('#form').innerHTML = ''; };
const field = (label, name, value = '', extra = '') =>
  `<label>${label}<input name="${name}" value="${esc(value)}" ${extra}></label>`;
const formButtons = '<div class="acts"><button type="submit">Save</button><button type="button" data-action="close-form">Cancel</button></div>';

function screenForm(screen, pageName = '') {
  openForm(`<form data-form="screen" data-old="${esc(screen?.name ?? '')}">
    <h3>${screen ? 'Edit screen' : 'Add screen'}</h3>
    ${field('Name', 'name', screen?.name ?? pageName, 'required')}
    ${field('pageName values, separated by ;', 'pageNames', (screen?.pageNames ?? (pageName ? [pageName] : [])).join('; '), 'placeholder="defaults to the name"')}
    ${formButtons}</form>`);
}

function eventForm(screenName, e) {
  openForm(`<form data-form="event" data-name="${esc(screenName)}" data-id="${esc(e?.id ?? '')}">
    <h3>${e ? 'Edit' : 'Add'} expected event on ${esc(screenName)}</h3>
    ${field('Event name', 'event', e?.event, 'required placeholder="loginPageClick"')}
    ${field('Params, key=rule separated by ;', 'params', ruleText(e?.params), 'placeholder="actionType=click; actionSrc=Submit"')}
    <p class="hint">Rules: text must match exactly · <code>*</code> any non-empty value · <code>re:^\\d+$</code> regex · <code>!absent</code> must be missing · <code>data.jobId</code> nested key</p>
    <div class="pair">${field('Min times', 'min', e?.count?.min ?? 1, 'type="number" min="0"')}
      ${field('Max times', 'max', e?.count?.max ?? '', 'type="number" min="0" placeholder="no limit"')}</div>
    ${field('Note', 'note', e?.note)}
    ${formButtons}</form>`);
}

function pickForm(screenName, ev) {
  const keys = Object.keys(ev.params).filter(k => k !== 'analyticsSource' && k !== 'pageName');
  openForm(`<form data-form="pick" data-name="${esc(screenName)}" data-event="${esc(ev.name)}">
    <h3>Add ${esc(ev.name)} to ${esc(screenName)}</h3>
    <p class="hint">Ticked params must match these values exactly. Change a rule later with Edit.</p>
    ${keys.map(k => `<label class="check"><input type="checkbox" name="p" value="${esc(k)}" ${DEFAULT_PICK.includes(k) ? 'checked' : ''}>
      <code>${esc(k)}</code> = <code>${esc(show(ev.params[k]))}</code></label>`).join('') || '<p class="muted">This event has no params.</p>'}
    <div class="pair">${field('Min times', 'min', 1, 'type="number" min="0"')}${field('Max times', 'max', '', 'type="number" min="0" placeholder="no limit"')}</div>
    ${field('Note', 'note')}
    ${formButtons}</form>`);
  $('#form').pickParams = ev.params;
}

const count = (min, max) => ({ min: Number(min || 0), ...(max !== '' && max != null ? { max: Number(max) } : {}) });

document.addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target, d = Object.fromEntries(new FormData(form)), ds = form.dataset;
  if (ds.form === 'screen') {
    const name = d.name.trim();
    if (name !== ds.old && screenNamed(name)) return notice(`A screen named ${esc(name)} already exists.`);
    const pageNames = d.pageNames.split(';').map(s => s.trim()).filter(Boolean);
    const old = screenNamed(ds.old);
    if (old) Object.assign(old, { name, pageNames }); else spec.screens.push({ name, pageNames, events: [] });
    viewing = name;
  } else if (ds.form === 'event' || ds.form === 'pick') {
    const screen = screenNamed(ds.name);
    if (!screen) return closeForm();
    const params = ds.form === 'event' ? parseRules(d.params)
      : Object.fromEntries(new FormData(form).getAll('p').map(k => [k, show($('#form').pickParams[k])]));
    const expected = { id: ds.id || crypto.randomUUID(), event: (d.event ?? ds.event).trim(), params,
                       count: count(d.min, d.max), ...(d.note?.trim() ? { note: d.note.trim() } : {}) };
    screen.events ??= [];
    const i = screen.events.findIndex(x => x.id === expected.id);
    if (i >= 0) screen.events[i] = expected; else screen.events.push(expected);
  }
  closeForm();
  await save();
  render();
});

// ---------- buttons ----------

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');

let fileKind = null;
$('#file').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const text = await file.text();
  try {
    if (fileKind === 'csv') {
      const rows = parseCsv(text);
      const used = importRows(spec, rows);
      await save();
      await chrome.storage.local.set({ sheet: { name: file.name, rows } });   // Export results marks this file
      notice(`Imported ${used} row${used === 1 ? '' : 's'} from ${esc(file.name)}.`);
    } else {
      const next = JSON.parse(text.replace(/^\uFEFF/, ''));
      if (!Array.isArray(next?.screens)) throw new Error('This JSON has no "screens" list.');
      pendingImport = next;
      const events = s => s.screens.reduce((n, x) => n + (x.events?.length ?? 0), 0);
      notice(`Replace ${spec.screens.length} screens / ${events(spec)} events with ${next.screens.length} / ${events(next)} from ${esc(file.name)}?`,
        '<button data-action="confirm-import">Replace</button>');
    }
  } catch (err) { notice(`Import failed: ${esc(err.message)}`); }
  render();
});

$('#screen').addEventListener('change', e => { viewing = e.target.value || null; render(); });

document.addEventListener('click', async e => {
  const b = e.target.closest('button[data-action]');
  if (!b) return;
  const { action, name, id, index } = b.dataset;
  const confirmDelete = key => { if (armed === key) { armed = null; return true; } armed = key; setTimeout(() => { if (armed === key) { armed = null; render(); } }, 4000); render(); return false; };
  const { state, current } = run(spec, log);
  const shownName = $('#screen').value || current?.name;

  switch (action) {
    case 'view': viewing = name; break;
    case 'lock': {
      const locked = run(spec, log).locked;
      log.push({ lock: locked ? null : (screenNamed(shownName)?.name ?? null) });
      break;
    }
    case 'finish': log.push({ finish: true }); break;
    case 'reset-all': log = []; break;
    case 'reset': log.push({ reset: name }); break;
    case 'new-screen': screenForm(); return;
    case 'edit-screen': screenForm(screenNamed(name)); return;
    case 'add-unknown': screenForm(null, name); return;
    case 'delete-screen':
      if (!confirmDelete(`screen:${name}`)) return;
      forget(screenNamed(name)?.events ?? [], name);
      spec.screens = spec.screens.filter(s => s.name !== name);
      await save(); break;
    case 'new-event': eventForm(name); return;
    case 'edit-event': eventForm(name, screenNamed(name)?.events.find(x => x.id === id)); return;
    case 'delete-event': {
      if (!confirmDelete(`event:${name}:${id}`)) return;
      const s = screenNamed(name);
      forget(s.events.filter(x => x.id === id), name);
      s.events = s.events.filter(x => x.id !== id);
      await save(); break;
    }
    case 'pick': {
      const ev = state.screens[name]?.unexpected[Number(index)];
      if (ev) pickForm(name, ev);
      return;
    }
    case 'close-form': closeForm(); return;
    case 'dismiss': notice(''); pendingImport = null; return;
    case 'confirm-import': spec = pendingImport; pendingImport = null; notice(''); await save();
      await chrome.storage.local.remove('sheet'); break;               // the old sheet no longer describes the spec
    case 'import-csv': fileKind = 'csv'; $('#file').accept = '.csv,text/csv'; $('#file').click(); return;
    case 'import-json': fileKind = 'json'; $('#file').accept = '.json,application/json'; $('#file').click(); return;
    case 'export-json': download('uba-specs.json', JSON.stringify(spec, null, 2) + '\n', 'application/json'); return;
    case 'export-results': {
      const { sheet } = await chrome.storage.local.get('sheet');
      const base = sheet ? sheet.name.replace(/\.csv$/i, '') : 'uba-spec';
      download(`${base}-results-${stamp()}.csv`, toCsv(markSheet(sheet?.rows ?? specRows(spec), spec, run(spec, log).state, LABEL)), 'text/csv');
      return;
    }
    case 'sample-csv':
    case 'setup-relay': {   // a file shipped in the extension, saved to Downloads
      const file = action === 'sample-csv' ? 'uba-spec-sample.csv' : 'uba-validator-setup.bat';
      const a = document.createElement('a');
      a.href = chrome.runtime.getURL(file);
      a.download = file;
      a.click();
      return;
    }
    case 'export-raw':
      download(`uba-raw-${stamp()}.jsonl`, log.filter(i => i.event).map(i => JSON.stringify(i.event.raw)).join('\n') + '\n', 'application/x-ndjson');
      return;
  }
  render();
});

draw();
