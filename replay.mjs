// Plays the app's part without a phone: sends recorded UBA messages to the inspector the way the
// app does. Usage: node replay.mjs ws://<inspector host>:4040 session.jsonl [delayMs]
// session.jsonl is a panel "Export raw" file: one app message per line.
import { readFileSync } from 'node:fs';
const [url, file, delay = '300'] = process.argv.slice(2);
if (!url || !file) { console.error('usage: node replay.mjs ws://host:4040[/ws] session.jsonl [delayMs]'); process.exit(1); }
const lines = readFileSync(file, 'utf8').split('\n').map(l => l.trim()).filter(Boolean);
const ws = new WebSocket(url);                 // built into Node 22 and later
ws.onerror = () => { console.error(`cannot connect to ${url}`); process.exit(1); };
ws.onopen = async () => {
  for (const line of lines) { ws.send(line); await new Promise(r => setTimeout(r, Number(delay))); }
  console.log(`sent ${lines.length} messages`);
  ws.close();
};
