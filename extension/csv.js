// CSV import: Excel's "Save as > CSV UTF-8" -> spec. Columns (any order, case ignored):
// Screen, PageNames, Event, Params, Min, Max, Note. Only Screen and Event are required.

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

// Merges rows into spec in place and returns how many rows it used. Same Screen + Event +
// Params replaces, so importing one sheet twice adds nothing.
export function importRows(spec, rows) {
  const [head = [], ...body] = rows;
  const col = name => head.findIndex(h => h.trim().toLowerCase() === name);
  const at = { screen: col('screen'), pages: col('pagenames'), event: col('event'),
               params: col('params'), min: col('min'), max: col('max'), note: col('note') };
  if (at.screen < 0 || at.event < 0) throw new Error('The CSV needs a Screen and an Event column.');
  let used = 0;
  for (const r of body) {
    const get = k => (at[k] >= 0 ? (r[at[k]] ?? '').trim() : '');
    if (!get('screen') || !get('event')) continue;
    let screen = spec.screens.find(s => s.name === get('screen'));
    if (!screen) spec.screens.push(screen = { name: get('screen'), pageNames: [], events: [] });
    for (const p of get('pages').split(';').map(s => s.trim()).filter(Boolean))
      if (!screen.pageNames.includes(p)) screen.pageNames.push(p);
    const params = parseRules(get('params'));
    const id = `${get('event')}|${JSON.stringify(params)}`;
    const expected = { id, event: get('event'), params, note: get('note'),
                       count: { min: Number(get('min') || 1), ...(get('max') ? { max: Number(get('max')) } : {}) } };
    const i = screen.events.findIndex(e => e.id === id);
    if (i >= 0) screen.events[i] = expected; else screen.events.push(expected);
    used++;
  }
  return used;
}
