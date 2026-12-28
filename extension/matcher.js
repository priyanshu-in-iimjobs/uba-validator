// Pure logic: parse inspector frames, match events to the screen spec, work out statuses.
// No chrome.* here, so `node --test` runs it as is.

const isObj = v => v !== null && typeof v === 'object';

// The inspector wraps the app's message in an envelope of its own. Rather than hard-code its
// shape, find every {eventName, ...} object inside the frame, however deep and even if a
// level is a JSON string, so a change to the envelope does not break the panel.
function collect(value, out, depth) {
  if (typeof value === 'string') {
    const t = value.trimStart();
    if (t[0] !== '{' && t[0] !== '[') return;
    try { value = JSON.parse(t); } catch { return; }
  }
  if (!isObj(value) || depth > 6) return;
  if (typeof value.eventName === 'string') { out.push(value); return; }
  for (const v of Object.values(value)) collect(v, out, depth + 1);
}

// One frame -> zero or more UBA events: {name, params, pageName, time, raw}.
// raw is the app's own message, so Export raw can be replayed into the inspector.
export function parseFrame(text) {
  const found = [];
  collect(text, found, 0);
  return found.flatMap(m => {
    if (m.type != null && m.type !== 'analytics') return [];
    let params = m.params;
    if (typeof params === 'string') { try { params = JSON.parse(params); } catch { params = {}; } }
    if (!isObj(params)) params = {};
    if ((params.analyticsSource ?? 'UBA') !== 'UBA') return []; // UBA only; Firebase and AppsFlyer are out of scope
    return [{ name: m.eventName, params, pageName: params.pageName ?? null, time: m.timestamp ?? null, raw: m }];
  });
}

const valueOf = (params, key) => key in params ? params[key]
  : key.split('.').reduce((o, k) => (isObj(o) ? o[k] : undefined), params);

// Rules: "x" exact text, "*" present and not empty, "" present and empty,
// "re:<regex>", "!absent". Compared as text, so 5 and "5" match.
export function checkRule(actual, rule) {
  rule = String(rule);
  if (rule === '!absent') return actual === undefined;
  if (actual === undefined) return false;
  const text = actual === null ? '' : isObj(actual) ? JSON.stringify(actual) : String(actual);
  if (rule === '*') return text !== '';
  if (rule.startsWith('re:')) { try { return new RegExp(rule.slice(3)).test(text); } catch { return false; } }
  return text === rule;
}

export const diff = (event, expected) => Object.entries(expected.params ?? {})
  .map(([key, rule]) => { const actual = valueOf(event.params, key);
                          return { key, rule, actual, ok: checkRule(actual, rule) }; });

const pageNamesOf = s => (s.pageNames?.length ? s.pageNames : [s.name]);

// An event belongs to the screen its own pageName names, not to whatever screen was on view.
export function screenFor(spec, event, current) {
  if (event.pageName == null || event.pageName === '') return current;
  return spec.screens.find(s => pageNamesOf(s).includes(String(event.pageName))) ?? null;
}

export const fresh = () => ({ screens: {}, unknown: [], closed: new Set() });

// Applies one event to state; returns the screen that is current afterwards.
// locked: the tester pinned `current`, so views do not move it or start visits.
export function apply(spec, state, event, current, locked = false) {
  const screen = screenFor(spec, event, current);
  if (!screen) { state.unknown.push(event); return current; }
  // newer app views are named *View (onBoardingView, twoFactorView) and all send actionType 'view'
  const isView = /PageView$/.test(event.name) || event.params.actionType === 'view';
  if (isView && !locked && current && current.name !== screen.name) {
    state.closed.add(current.name);                                 // pending there becomes missing
    state.closed.delete(screen.name);                               // back on this screen: open again,
  }                                                                 // its earlier results kept (user decision)
  const visit = (state.screens[screen.name] ??= { results: {}, unexpected: [] });
  const candidates = (screen.events ?? []).filter(x => x.event === event.name);
  if (!candidates.length) visit.unexpected.push(event);
  else {
    // The baseline's rows and the tester's own rows (a feature sheet) are judged apart, so a feature
    // row that tightens a baseline event gets its own verdict. Within a group, rows are alternatives
    // (one row per button): the copy counts for every row it fully passes, else the closest one is wrong.
    for (const group of [candidates.filter(c => c.baseline), candidates.filter(c => !c.baseline)]) {
      if (!group.length) continue;
      const scored = group.map(c => { const d = diff(event, c);
        return { c, d, passed: d.filter(r => r.ok).length, allOk: d.every(r => r.ok) }; });
      const full = scored.filter(x => x.allOk);
      for (const x of full) (visit.results[x.c.id] ??= { hits: 0, wrong: [] }).hits++;
      if (!full.length) {
        const best = scored.sort((a, b) => b.passed - a.passed)[0];
        (visit.results[best.c.id] ??= { hits: 0, wrong: [] }).wrong.push({ event, diff: best.d });
      }
    }
  }
  return locked ? current : isView ? screen : current;
}

// The panel keeps a log and recomputes everything from it, so a spec edit (say, adding an
// unexpected event to the spec) re-judges the whole session at once.
// Log items: {event} | {reset: screenName} | {finish: true} | {lock: screenName|null}.
export function run(spec, log) {
  const state = fresh();
  let current = null, locked = null;
  for (const item of log) {
    if ('lock' in item) locked = spec.screens.find(s => s.name === item.lock) ?? null;
    else if (item.reset) { delete state.screens[item.reset]; state.closed.delete(item.reset); }
    else if (item.finish) for (const name of Object.keys(state.screens)) state.closed.add(name);
    else if (item.event) {
      const next = apply(spec, state, item.event, locked ?? current, !!locked);
      if (!locked) current = next;
    }
  }
  return { state, current: locked ?? current, locked };
}

// Once an event has passed it stays passed for the session (user decision 2026-12-24): bad copies
// and copies beyond Max are still recorded, and shown, but do not change the status.
export function status(expected, result, closed) {
  const hits = result?.hits ?? 0, min = Number(expected.count?.min ?? 1);
  if (hits >= min) return 'passed';
  if (result?.wrong.length) return 'wrong';
  return closed ? 'missing' : 'pending';
}

// Notes on a passed event's other copies, for display: bad copies and copies beyond Max.
export const extraCopies = (expected, result) => {
  const max = expected.count?.max, hits = result?.hits ?? 0;
  return { wrong: result?.wrong ?? [], overMax: max != null && hits > max ? `fired ${hits} times, Max ${max}` : '' };
};
