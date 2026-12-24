// Reads iimjobs-flutter UBA event helper files and prints, per UBA event name, the pageName /
// actionSrc / actionType values the code sends and the param keys it uses. Values that come from a
// helper's parameter are resolved through that helper's call sites in the same file.
// Usage: node extract.mjs <iimjobs-flutter/lib> > code-events.json
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
const walk = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(process.argv[2]).filter(f => /uba_events?\.dart$/.test(f));
const out = {};
const entry = ev => (out[ev] ??= { keys: new Set(), files: new Set(), values: {} });

// text from an opening bracket to its match
const block = (s, i) => { const open = s[i], close = { '{': '}', '(': ')' }[open]; let d = 0;
  for (let j = i; j < s.length; j++) { if (s[j] === open) d++; else if (s[j] === close && --d === 0) return s.slice(i + 1, j); } return s.slice(i + 1); };
// split on top-level commas
const split = s => { const r = []; let d = 0, q = null, cur = '';
  for (const c of s) { if (q) { if (c === q) q = null; } else if (c === "'" || c === '"') q = c;
    else if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (c === ',' && d === 0) { r.push(cur); cur = ''; continue; }
    cur += c; } if (cur.trim()) r.push(cur); return r.map(x => x.trim()).filter(Boolean); };

for (const f of files) {
  const src = readFileSync(f, 'utf8'), short = f.split(/[\\/]lib[\\/]/)[1];
  const consts = Object.fromEntries([...src.matchAll(/static const (?:String )?(\w+)\s*=\s*'([^']*)'/g)].map(m => [m[1], m[2]]));
  const lit = raw => { raw = raw.trim(); const s = raw.match(/^'([^']*)'$/); if (s) return s[1]; return consts[raw]; };
  // every method: name, params (positional then named), body
  const methods = [...src.matchAll(/static (?:void|Future<void>|[\w<>?]+) (\w+)\(/g)].map(m => {
    const sig = block(src, m.index + m[0].length - 1);
    const afterSig = m.index + m[0].length + sig.length;
    const bodyStart = src.slice(afterSig, afterSig + 40).search(/[{=]/) + afterSig;
    const body = src[bodyStart] === '{' ? block(src, bodyStart) : src.slice(bodyStart, src.indexOf(';\n', bodyStart));
    const namedStart = sig.search(/[{[]/);
    const names = s => split(s.replace(/[{}[\]]/g, '')).map(p => p.replace(/=.*$/, '').trim().split(/\s+/).pop()).filter(Boolean);
    return { name: m[1], pos: names(namedStart < 0 ? sig : sig.slice(0, namedStart)), named: names(namedStart < 0 ? '' : sig.slice(namedStart)), body };
  });
  // calls to a method: list of {param -> raw arg}
  const callsTo = name => [...src.matchAll(new RegExp(`(?<![\\w.])${name}\\(`, 'g'))].map(m => {
    const args = split(block(src, m.index + m[0].length - 1)); const meth = methods.find(x => x.name === name); const map = {};
    let k = 0; for (const a of args) { const n = a.match(/^(\w+):\s*([\s\S]*)$/); if (n) map[n[1]] = n[2]; else map[meth.pos[k++]] = a; }
    return map; }).filter(m => Object.keys(m).length);
  // resolve a raw value inside method `meth`: literal/const, or a param resolved through call sites (one level up, recursively)
  const resolve = (raw, meth, depth = 0) => {
    const v = lit(raw); if (v != null) return [v];
    raw = raw.trim();
    if (depth < 3 && (meth.pos.includes(raw) || meth.named.includes(raw)))
      return callsTo(meth.name).flatMap(c => c[raw] != null ? resolve(c[raw], methods.find(x => x.body.includes(`${meth.name}(`)) ?? meth, depth + 1) : []);
    return [`<${raw}>`];
  };
  for (const meth of methods) {
    for (const m of meth.body.matchAll(/eventName:\s*([^,\n)]+)/g)) {
      for (const ev of resolve(m[1], meth)) {
        if (ev.startsWith('<')) continue;
        const e = entry(ev); e.files.add(short);
        const ps = meth.body.indexOf('params:', m.index);
        if (ps < 0 || ps - m.index > 300) continue;
        // params: {...} inline, or params: name where name is a map built earlier in the method
        const after = meth.body.slice(ps + 7).match(/^\s*(?:<[^>]*>)?\s*(\{|(\w+))/);
        if (!after) continue;
        let open = after[1] === '{' ? ps + 7 + after[0].length - 1 : -1;
        if (after[2]) { const d = meth.body.match(new RegExp(`\\b${after[2]}\\s*=\\s*(?:<[^>]*>)?\\s*\\{`)); if (!d) continue; open = d.index + d[0].length - 1;
          if (/addAll\(|\.\.\./.test(meth.body.slice(d.index, meth.body.indexOf(';', open + block(meth.body, open).length)))) e.dynamicKeys = true; }
        const body = block(meth.body, open);
        if (/\.\.\.|addAll\(/.test(body) || after[2] && new RegExp(`\\b${after[2]}\\s*(\\.\\.|\\.)addAll\\(|${after[2]}\\[`).test(meth.body)) e.dynamicKeys = true;
        for (const p of body.matchAll(/'(\w+)':\s*([^,\n]+)/g)) {
          e.keys.add(p[1]);
          for (const v of resolve(p[2], meth)) (e.values[p[1]] ??= new Set()).add(v);
        }
      }
    }
  }
}
console.log(JSON.stringify(Object.fromEntries(Object.entries(out).sort().map(([k, e]) =>
  [k, { dynamicKeys: !!e.dynamicKeys, pageName: [...(e.values.pageName ?? [])], keys: [...e.keys], files: [...e.files],
    values: Object.fromEntries(Object.entries(e.values).map(([a, s]) => [a, [...s]])) }])), null, 1));
