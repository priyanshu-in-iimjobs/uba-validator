# UBA Validator

A Chrome extension that docks a panel beside the app's **UBA inspector** and checks every UBA event,
live, against a saved list of the events each screen must send. It needs no change to the inspector
or the app, and it runs in the same tab.

Full design, accuracy notes and rationale: the "UBA Validator Chrome extension: implementation guide" doc.

## Install (once per tester)

1. `git clone` this repo.
2. Chrome → `chrome://extensions` → turn on **Developer mode** → **Load unpacked** → pick the `extension/` folder.
3. If your inspector is not on `localhost`, `127.0.0.1` or `10.111.0.64`, add its host to the three
   host lists in `extension/manifest.json` (any port matches), then press **Reload** on the extension.

To update: `git pull`, then **Reload** on `chrome://extensions`, then reload the inspector tab.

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
node mark.mjs sheet.csv uba-raw-<time>.jsonl [out.csv] [--ignore sessionUsername]
```
- **Lock** pins the shown screen: views stop moving the panel, and events with no `pageName` count there.
- **Reset** clears one screen; **Reset all** starts a fresh session.
- The header turns amber after a minute with no events: check the IP and port in the app (Test mode → UBA Tester).
- Only UBA events are checked; Firebase and AppsFlyer events are ignored.
- **One phone per inspector.** Messages carry no device id, so two phones' events would mix.

## Screen memory (the spec)

**iimjobs:** `specs/iimjobs-uba.csv` is built from the analytics sheet ("UBA Events - iimjobs revamp"):
**Import CSV** it once. `specs/sheet-vs-code.md` lists where the sheet and the app disagree; those
show as Wrong params or Unexpected in the panel. After the sheet changes, save it as CSV and run:

```bash
node dev/spec-from-sheet/extract.mjs ../iimjobs-flutter/lib > code-events.json
node dev/spec-from-sheet/convert.mjs "<sheet>.csv" code-events.json specs/iimjobs-uba.csv specs/sheet-vs-code.md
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
