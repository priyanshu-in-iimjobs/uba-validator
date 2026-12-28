// Builds the zip testers install: node pack.mjs
// Bumps the patch version in extension/manifest.json (so testers can tell versions apart), then
// writes dist/uba-validator-<version>.zip: the extension in a uba-validator/ folder, plus INSTALL.txt.
// Ship a new baseline this way: rebuild extension/baseline.csv, run this, share the zip.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { deflateRawSync, crc32 } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

// A zip of [{ name, data }]: deflated entries, UTF-8 names, no dependencies.
export function zip(entries, when = new Date()) {
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const locals = [], centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const raw = Buffer.from(data), packed = deflateRawSync(raw), file = Buffer.from(name, 'utf8'), crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(time, 10); local.writeUInt16LE(date, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(file.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10); central.writeUInt16LE(time, 12); central.writeUInt16LE(date, 14); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(file.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, file, packed);
    centrals.push(central, file);
    offset += local.length + file.length + packed.length;
  }
  const dir = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const install = version => `UBA Validator ${version}
====================

FIRST TIME
1. Unzip this file into a folder you will keep, e.g. Documents\\UBA. It holds a "uba-validator" folder.
2. In Chrome open chrome://extensions and turn on "Developer mode" (top right).
3. Click "Load unpacked" and pick the "uba-validator" folder.
4. Open the UBA inspector, reload it, then click the UBA Validator icon: the panel opens on the right.
   The baseline UBA events are already inside; there is nothing to import.

UPDATING (when you get a newer zip)
1. Unzip it into the SAME place, replacing the old files. (A different folder counts as a new
   extension and starts empty: your imported feature events and deletions would not carry over.)
2. chrome://extensions -> click Reload on UBA Validator, then reload the inspector tab.
   The panel footer shows the version: it should now read v${version}.

TESTING A FEATURE
- "Sample CSV" downloads the sheet format. Put only the feature's new events in it, then "Import CSV".
- Use the app. Each event shows Passed / Wrong params / Missing / Pending.
- "Export results" gives your sheet back with Status, Fired, Times fired, Missing params, Wrong values.
`;

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL('.', import.meta.url)), ext = join(root, 'extension');
  const manifestPath = join(ext, 'manifest.json'), manifestText = readFileSync(manifestPath, 'utf8');
  const [, a, b, c] = manifestText.match(/"version":\s*"(\d+)\.(\d+)\.(\d+)"/);
  const version = `${a}.${b}.${Number(c) + 1}`;
  writeFileSync(manifestPath, manifestText.replace(/"version":\s*"[\d.]+"/, `"version": "${version}"`));
  const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(f => f.isDirectory() ? walk(join(d, f.name)) : [join(d, f.name)]);
  const entries = [
    { name: 'INSTALL.txt', data: install(version).replace(/\n/g, '\r\n') },
    ...walk(ext).map(f => ({ name: `uba-validator/${relative(ext, f).split('\\').join('/')}`, data: readFileSync(f) })),
  ];
  mkdirSync(join(root, 'dist'), { recursive: true });
  const out = join(root, 'dist', `uba-validator-${version}.zip`);
  writeFileSync(out, zip(entries));
  console.log(`v${version}: ${entries.length - 1} extension files -> ${relative(root, out)}`);
  console.log('Commit extension/manifest.json so the next build counts on from here.');
}
