// Builds the zip testers install: node pack.mjs
// Bumps the patch version in extension/manifest.json (so testers can tell versions apart), then
// writes dist/uba-validator-<version>.zip: the extension in a uba-validator/ folder, plus INSTALL.txt,
// with uba-validator/relay/ (the inspector's relay compiled to relay.exe, checked on :4041, and its web build).
// It needs dart and the inspector's build/web (INSPECTOR=<dir>, default uba_event_tester_zip/uba_event_tester).
// Ship a new baseline this way: rebuild extension/baseline.csv, run this, share the zip.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync, mkdtempSync, copyFileSync, cpSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { execSync, execFileSync } from 'node:child_process';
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
4. Click the UBA Validator icon. The first time, the panel asks for a one-time setup: click
   "Set up", choose "Keep" if Chrome warns about the download, and open the file. If Windows
   asks, click "More info" -> "Run anyway". No admin rights needed. (Same thing: double-click
   uba-validator-setup.bat inside the uba-validator folder.) Do it again only if you move the folder.
5. Install Android platform-tools (adb) if you don't have it, or put adb.exe and its two
   AdbWin*.dll files into uba-validator\\relay.
   The baseline UBA events are already inside; there is nothing to import.

EACH SESSION
1. Plug the phone in by USB (USB debugging on) and open the test build of the app.
2. In Chrome click the UBA Validator icon. The inspector opens and the panel docks beside it.
   The panel footer shows: Relay :4040 running · phone: connected · app: connected.
   - "phone: no devices" -> check the cable and the USB debugging prompt on the phone.
   - "app: not connected" -> the app connects on its own within a few seconds; if it doesn't,
     its Test mode > UBA Tester must say 127.0.0.1, port 4040, web ticked.
   - "port 4040 is in use" -> another inspector is already running on this PC; close it.
   If Windows asks whether relay.exe may use the network, Cancel is fine: USB doesn't need it.
3. Closing Chrome stops the inspector.

UPDATING (when you get a newer zip)
1. Close Chrome (the relay runs from that folder), then unzip into the SAME place, replacing the
   old files. (A different folder counts as a new extension and starts empty: your imported
   feature events and deletions would not carry over.)
2. chrome://extensions -> click Reload on UBA Validator, then reload the inspector tab.
   The panel footer shows the version: it should now read v${version}.
3. Coming from v0.1.3 or older: this version has a new extension ID, so Chrome keeps your old
   spec under the old one. Before updating, click "Export JSON" in the old panel; afterwards click
   "Import JSON" with that file. Remove the old "UBA Validator" from chrome://extensions if two show.

TESTING A FEATURE
- "Sample CSV" downloads the sheet format. Put only the feature's new events in it, then "Import CSV".
- Use the app. Each event shows Passed / Wrong params / Missing / Pending.
- "Export results" gives your sheet back with Status, Fired, Times fired, Missing params, Wrong values.
`;

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL('.', import.meta.url)), ext = join(root, 'extension');
  // The relay helper: the inspector's relay as relay.exe plus its web build, started by the extension.
  const inspector = process.env.INSPECTOR ?? join(root, 'uba_event_tester_zip', 'uba_event_tester');
  const web = join(inspector, 'build', 'web');
  if (!existsSync(join(web, 'index.html'))) throw new Error(`No inspector web build in ${web}: run "flutter build web" there first.`);
  const tmp = mkdtempSync(join(tmpdir(), 'uba-relay-'));     // compile a copy: the inspector project stays as it is
  copyFileSync(join(inspector, 'bin', 'relay_server.dart'), join(tmp, 'relay.dart'));
  execSync('dart compile exe relay.dart -o relay.exe', { cwd: tmp, stdio: 'inherit' });
  execFileSync(process.execPath, [join(root, 'helper', 'check.mjs'), join(tmp, 'relay.exe')], { cwd: inspector, stdio: 'inherit' }); // serves its build/web
  // relay/ lives inside the extension (git-ignored there), so the repo's extension folder works like a tester's.
  // EBUSY here: Chrome is running relay.exe from it; close Chrome and pack again.
  const relayDir = join(ext, 'relay');
  rmSync(relayDir, { recursive: true, force: true });
  mkdirSync(relayDir);
  copyFileSync(join(tmp, 'relay.exe'), join(relayDir, 'relay.exe'));
  cpSync(web, join(relayDir, 'build', 'web'), { recursive: true });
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
  console.log(`v${version}: ${entries.length} files -> ${relative(root, out)}`);
  console.log('Commit extension/manifest.json so the next build counts on from here.');
}
