# UBA Validator

A Chrome extension that docks a panel beside the app's **UBA inspector** and checks every UBA event,
live, against a saved list of the events each screen must send. It needs no change to the inspector
or the app, and it runs in the same tab.

Full design, accuracy notes and rationale: the "UBA Validator Chrome extension: implementation guide" doc.

## Install (testers)

Testers get a zip, not this repo. Its `INSTALL.txt` says the same as here:

1. Unzip `uba-validator-<version>.zip` into a folder you keep (it holds a `uba-validator` folder).
2. Chrome → `chrome://extensions` → turn on **Developer mode** → **Load unpacked** → pick `uba-validator`.
3. Click the extension icon. The first time, the panel asks for a one-time setup: **Set up** downloads
   `uba-validator-setup.bat`; Keep it, open it (Windows may want More info → Run anyway). It finds the
   extension's folder in Chrome's profile and registers `uba-validator\relay\relay.exe` with Chrome
   (HKCU, no admin). The panel picks the helper up by itself within 3 s. Double-clicking the same file
   inside the folder does the same. Again only if the folder moves.
4. Have adb (Android platform-tools), or drop `adb.exe` + `AdbWinApi.dll` + `AdbWinUsbApi.dll` into `uba-validator\relay`.

Each session: plug the phone in (USB debugging), open the test build, click the extension icon. The
panel starts the **relay helper**: the inspector's own relay as `relay.exe`, serving the inspector on
`:4040` and running `adb reverse tcp:4040 tcp:4040` every 3 s (a replug drops it). It opens the
inspector tab and docks beside it. The footer shows `Relay :4040 running · phone: connected · app: connected`.
The app (iimjobs-flutter branch `feature/uba-tester-usb`) defaults to `127.0.0.1`, port 4040, web, and
reconnects every 2 s, so nobody types an IP or restarts the app. Closing Chrome stops the relay. If a
relay already runs on 4040 (`dart run bin/relay_server.dart`), the footer says the port is in use and
the panel works with that one.

Coming from v0.1.3 or older: v0.1.4 has a fixed extension ID (the helper only answers that ID), so
Chrome keeps the old spec under the old ID. **Export JSON** before updating, **Import JSON** after.

To update: unzip the newer zip into the **same** place, **Reload** on `chrome://extensions`, reload the
inspector tab. The panel footer shows the version (`v0.1.1 · baseline 92 events`). Unzipping somewhere
else makes Chrome treat it as a new extension, which starts without the tester's feature events.

The inspector must be on `localhost`, `127.0.0.1` or `10.111.0.64` (any port); another host has to be
added to the three host lists in `extension/manifest.json` before building.

## Releasing a build (owner)

```bash
# 1. if the baseline sheet changed: rebuild extension/baseline.csv (see "Screen memory" below)
node pack.mjs          # 2. bumps the version, compiles relay.exe and checks it on :4041, writes the zip
                       #    (needs dart and the inspector's build/web; INSPECTOR=<dir> to use another checkout)
git commit -am "Release v<version>" && git push   # 3. so the next build counts on from here
```

Then share the zip with the testers (Drive, Slack). `dist/` is git-ignored.

## Use

1. Open the UBA inspector, **reload it** (the extension starts watching at page load), connect the phone.
2. Click the extension icon: the panel opens on the right.
3. Use the app. The panel follows the screen the app reports (`*PageView` events) and marks each
   expected event:

| Status | Meaning |
|---|---|
| Pending | screen visited, event not seen yet |
| Passed | seen with every param rule passing, at least Min times. **Once passed it stays passed** for the session: a later bad copy, or more copies than Max, is shown under the row as a note |
| Wrong params | seen, but never yet with every rule passing; the row shows expected vs actual |
| Missing | you left the screen, or pressed **Finish**, while it was still pending |

Results add up over every visit to a screen: coming back to it reopens it without losing what already passed.

Events no one listed show under **Unexpected on this screen** (one click: **Add to spec**).
Events whose `pageName` no screen lists go to **Unknown** (one click: **Add screen**).

- **Export results** gives back the CSV you imported, every column and row as it was, with five columns
  added to each event row: **Status**, **Fired** (Yes / No / Not visited), **Times fired**, **Missing
  params** and **Wrong values** (expected vs actual). Unexpected and unknown events are added at the end.
  With no imported CSV (a spec built in the panel or loaded from JSON) it marks the spec in CSV form.
  Results add up over every visit. Like raw exports, it can hold real values from failing params
  (ids, search text): keep it inside the team.
- **Sample CSV** downloads a worked example of the spec format; each row's Note explains its rule.

**Automation runs** need no browser. The Appium suite (IimjobsFlutterAndroidAutomation) reads each
session's UBA events from logcat and marks the sheet at suite end when run with `-Duba.sheet`:

```bash
mvn test -P revamp-regression,local -Duba.sheet=path/to/sheet.csv     # result: test-output/uba/<sheet>-results.csv
```

It needs an app built with `AppConfig.DEBUG = true` in iimjobs-flutter (only then does the app log
UBA events; a plain debug build does not) and this repo checked out next to it
(`-Duba.validator=<path>` otherwise). `sessionUsername` is not checked there: logcat never carries it.
The same marking works on any saved run, e.g. a manual run's **Export raw** file:

```bash
node mark.mjs sheet.csv uba-raw-<time>.jsonl [out.csv] [--ignore sessionUsername] [--no-baseline]
```
- **Lock** pins the shown screen: views stop moving the panel, and events with no `pageName` count there.
- **Reset** clears one screen; **Reset all** starts a fresh session.
- The header turns amber after a minute with no events: check the IP and port in the app (Test mode → UBA Tester).
- Only UBA events are checked; Firebase and AppsFlyer events are ignored.
- **One phone per inspector.** Messages carry no device id, so two phones' events would mix.

## Screen memory (the spec)

**iimjobs baseline, built in:** `extension/baseline.csv` holds the UBA events every screen already
sends, built from the analytics sheet **"Current Uba Events"** (Excel). The panel loads it by itself:
**testers never import it**, and its rows are tagged *baseline*. When a newer baseline arrives (a
newer zip, then **Reload** on `chrome://extensions`), the panel merges it in and keeps each tester's own
events and deletions. `specs/sheet-vs-code.md` lists where the sheet and the app disagree; those
show as Wrong params or Unexpected in the panel.

**A new feature:** import a sheet with only its new events, in the **Sample CSV** format. Its rows are
added to their screens next to the baseline, and everything is checked together. Delete baseline
events the feature makes irrelevant with the row's **Delete** button. **Export results** marks the
feature sheet.

**When the baseline sheet changes:** in Excel, File → Save as → *CSV UTF-8*, then run:

```bash
node dev/spec-from-sheet/extract.mjs ../iimjobs-flutter/lib > code-events.json
node dev/spec-from-sheet/convert.mjs "<sheet>.csv" code-events.json extension/baseline.csv specs/sheet-vs-code.md
```

The sheet is the source of truth for params and allowed values; the app code only supplies each
event's real `pageName`s, which the sheet doesn't give. One row per event: `actionSrc` lists become
`re:^(A|B)$`, `$var` parts become `.+`, `[source]` (optional) is skipped.

Kept in the browser (`chrome.storage.local`). Share it through git: **Export JSON** →
commit `uba-specs.json` → teammates **Import JSON**. See `examples/` for both formats; [examples/README.md](examples/README.md) is the guide to writing a spec, with a worked reference file (`extension/uba-spec-sample.csv`, also the panel's **Sample CSV** button).

Each expected event has params, written as rules:

| Rule | Passes when the param is |
|---|---|
| `Submit` | exactly this text (`5` and `"5"` both match `5`) |
| `*` | present and not empty |
| *(empty)* | present and empty |
| `re:^\d+$` | matching the regular expression |
| `!absent` | missing from the event |
| key `data.jobId` | a nested value, by dotted path |

Params the spec does not name are ignored. Leave **Max** empty for view events: the app re-sends
some views when it returns to the foreground.

**From Excel:** File → Save as → *CSV UTF-8*, then **Import CSV**. Columns, any order:
`Screen` (required), `PageNames` (`;`-separated, defaults to Screen), `Event` (required),
`Params` (`actionType=click; actionSrc=Submit`), `Min` (default 1), `Max`, `Note`.
Importing the same sheet again replaces rows instead of duplicating them.

## Develop

```bash
npm test                                            # unit tests (Node 22+, no packages)
node helper/check.mjs path/to/relay.exe [4041]      # the relay helper as Chrome runs it; adb hidden, phone untouched
node replay.mjs ws://<inspector host>:4040 file.jsonl   # replay an "Export raw" file into the inspector, no phone needed
```

| File | Job |
|---|---|
| `extension/hook.js` | runs inside the inspector page, copies every WebSocket message |
| `extension/bridge.js` | buffers the last 5000 messages, passes them to the panel |
| `extension/matcher.js` | parsing, matching, statuses: pure functions, unit-tested |
| `extension/csv.js` | CSV import |
| `extension/panel.*` | the side panel |

The inspector's relay passes the app's message to the page unchanged. `parseFrame` still finds
every `{eventName, …}` object inside any wrapper, so a future envelope would not break it.

Raw exports (`uba-raw-*.jsonl`) hold real user data and are git-ignored. Keep them inside the team.
