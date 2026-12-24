// Marks a spec sheet with a finished run's results, outside the browser (e.g. after an automation run):
//   node mark.mjs <sheet.csv> <events.jsonl> [out.csv] [--ignore key1,key2]
// events.jsonl: one app message per line, as the panel's "Export raw" writes them. Same matcher as
// the panel; the run is treated as finished, so events still pending become Missing.
// --ignore drops those params from every rule (logcat-captured events never carry sessionUsername).
import { readFileSync, writeFileSync } from 'node:fs';
import { parseCsv, importRows, markSheet, toCsv } from './extension/csv.js';
import { parseFrame, run } from './extension/matcher.js';

const args = process.argv.slice(2);
const at = args.indexOf('--ignore');
const ignore = at >= 0 ? args.splice(at, 2)[1].split(',').map(s => s.trim()).filter(Boolean) : [];
const [sheetPath, eventsPath, out] = args;
if (!sheetPath || !eventsPath) { console.error('usage: node mark.mjs <sheet.csv> <events.jsonl> [out.csv] [--ignore key1,key2]'); process.exit(2); }
const outPath = out ?? sheetPath.replace(/(\.csv)?$/i, '-results.csv');

const rows = parseCsv(readFileSync(sheetPath, 'utf8'));
const spec = { version: 1, screens: [] };
importRows(spec, rows);
for (const s of spec.screens) for (const e of s.events) for (const k of ignore) delete e.params[k];
const events = readFileSync(eventsPath, 'utf8').split(/\r?\n/).filter(l => l.trim()).flatMap(parseFrame);
const { state } = run(spec, [...events.map(event => ({ event })), { finish: true }]);
const LABEL = { pending: 'Pending', passed: 'Passed', wrong: 'Wrong params', duplicate: 'Duplicate', missing: 'Missing' };
const marked = markSheet(rows, spec, state, LABEL, ignore);
writeFileSync(outPath, toCsv(marked));

const statusCol = rows[0].length;
const counts = marked.slice(1).reduce((m, r) => (r[statusCol] ? m.set(r[statusCol].split(' (')[0], (m.get(r[statusCol].split(' (')[0]) ?? 0) + 1) : m), new Map());
console.log(`${events.length} UBA events -> ${outPath}`);
console.log([...counts].map(([k, n]) => `${k}: ${n}`).join(', ') + (ignore.length ? ` (not checked: ${ignore.join(', ')})` : ''));
