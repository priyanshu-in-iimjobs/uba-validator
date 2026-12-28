// Checks a built relay.exe in native messaging mode, the way Chrome runs it:
//   node helper/check.mjs path/to/relay.exe [port]      (port defaults to 4041; it must be free)
// adb is hidden from it (PATH and LOCALAPPDATA without it), so it never touches a connected phone.
// PATH must be set: on Windows a child given no PATH still inherits the user's.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [exe, port = '4041'] = process.argv.slice(2);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const env = { SystemRoot: process.env.SystemRoot, PATH: `${process.env.SystemRoot}\\system32`, UBA_PORT: port, LOCALAPPDATA: mkdtempSync(join(tmpdir(), 'uba-')) };
assert.notEqual(spawnSync('where', ['adb'], { env }).status, 0, 'adb is still reachable: refusing to run next to a phone');

// Starts the helper and collects its native messaging frames (4-byte LE length + JSON).
function start() {
  const p = spawn(exe, ['chrome-extension://ojpfmibpaoobgcbdcdfdfckmggegemga/'], { env });
  const frames = [];
  let buf = Buffer.alloc(0);
  p.stdout.on('data', d => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
      frames.push(JSON.parse(buf.subarray(4, 4 + buf.readUInt32LE(0))));
      buf = buf.subarray(4 + buf.readUInt32LE(0));
    }
  });
  const exited = new Promise(r => p.on('exit', r));
  return { p, frames, exited, next: async () => { const n = frames.length; while (frames.length === n) await sleep(50); return frames.at(-1); } };
}

const h = start();
const first = await h.next();
assert.equal(first.port, Number(port));
assert.equal(first.relay, 'running');
assert.match(first.phone, /adb not found/);
assert.equal(first.apps, 0);

const page = await fetch(`http://localhost:${port}/`).then(r => r.text());
assert.match(page, /<html/i, 'serves the inspector page');

// A browser (Mozilla user agent) is the page; anything else is the app.
const pageWs = new WebSocket(`ws://localhost:${port}/ws`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
const app = new WebSocket(`ws://localhost:${port}/ws`, { headers: { 'User-Agent': 'Dart/3.7 (dart:io)' } });
await Promise.all([pageWs, app].map(w => new Promise(r => (w.onopen = r))));
const got = new Promise(r => (pageWs.onmessage = e => r(e.data)));
app.send('{"type":"analytics","eventName":"x"}');
assert.equal(await got, '{"type":"analytics","eventName":"x"}', 'relays app to page');
assert.equal((await h.next()).apps, 1, 'counts the app, not the page');

// A second helper finds the port taken and says so instead of dying.
const busy = start();
assert.match((await busy.next()).relay, new RegExp(`port ${port} is in use`));
busy.p.stdin.end();
await busy.exited;

pageWs.close(); app.close();
h.p.stdin.end();                       // Chrome closing the port
assert.equal(await Promise.race([h.exited, sleep(5000).then(() => 'still running')]), 0, 'exits when Chrome lets go');
console.log(`relay.exe ok on :${port}`);
