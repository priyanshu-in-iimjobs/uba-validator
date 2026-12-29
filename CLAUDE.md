# CLAUDE.md

Context for Claude Code sessions in this repo. It was built in a session started from the
automation repo (`../IimjobsFlutterAndroidAutomation`), so this file carries what that session knew.

## What this is

A Chrome extension (MV3, plain JS, no build step, no dependencies) for IIM Jobs app testers. It docks
a side panel beside the **UBA inspector** ("Analytics Tester", a Flutter web app) and checks each UBA
event live against a saved list of the events each screen must send ("screen memory"). It runs in the
inspector's own tab and changes neither the inspector nor the app. README.md has the user guide.
The full design is in the Claude Doc "UBA Validator Chrome extension: implementation guide":
https://claude.ai/artifact/VmSjAeUdeitfum4zijTsMM. Its "Open questions" section is answered below.

## Decisions the user made (2026-12-23)

- **Chrome extension in the inspector tab**, not a separate dashboard tab and not a change to the inspector.
- **UBA only**: `parseFrame` drops events whose `params.analyticsSource` is Firebase or Appsflyer.
- **One phone per inspector at a time**: messages carry no device id, so there is no device filter.
- **Its own repo** (this one; remote: github.com/priyanshu-in-iimjobs/uba-validator, branch main).

## How events flow (verified from source)

1. The app, in Test mode, sends each analytics event over a WebSocket (iimjobs-flutter
   `lib/src/features/test_mode/testing_mode.dart`, called from `lib/src/uba/uba_sdk.dart`):
   `{"type":"analytics","eventName":"loginPageClick","params":{...,"pageName":"Login","analyticsSource":"UBA"},"timestamp":"..."}`.
   The IP and port are set in the app under Test mode > UBA Tester (default 10.111.0.64:4040, `/ws` when "web" is ticked).
2. The inspector's relay (`inspector/bin/relay_server.dart`, run with
   `dart run bin/relay_server.dart` after `flutter build web`) listens on **0.0.0.0:4040**. It serves the
   web build at `/` and relays WebSocket text on **`/ws`** to *every other client, unchanged*.
   So the inspector page receives the app's message exactly as sent, with **no envelope**. That holds
   on the checked-out branch and on `feature/web_app_v2`; the user had guessed there was an envelope.
   `parseFrame` copes with either: it finds every `{eventName,...}` object at any depth.
3. The page (`lib/server.dart`) connects to `ws://<page host>:4040/ws`, keeps `type == "analytics"`,
   and has its own per-event check (`assets/events.json`: `requiredParams` per event name, and
   company id/name `valueValidation`). It has no idea of screens; that is what this extension adds.

`inspector/` is the inspector's source (the Analytics Tester, a Flutter web app). It was a separate repo
(`uba_event_tester`, branch `feature/validator-helper`) until the user folded it in here on 2026-12-29
(`git subtree`, history kept). Its own `.gitignore` keeps `build/` and `.dart_tool/` out.

## Architecture

| File | Job |
|---|---|
| `extension/hook.js` | MAIN world, `document_start`: subclasses `window.WebSocket` and `postMessage`s every incoming frame |
| `extension/bridge.js` | isolated world: buffers the last 5000 frames (`page` id + `seq`), forwards them to the panel, answers `history` |
| `extension/matcher.js` | pure functions, unit-tested: `parseFrame`, `checkRule`, `screenFor`, `apply`, `run`, `status` |
| `extension/csv.js` | CSV import (Excel "CSV UTF-8"), `parseRules` / `ruleText`, `markSheet` / `specRows` / `toCsv` (Export results: the last imported CSV, kept in `chrome.storage.local` `sheet`, comes back with Status / Fired / Times fired / Missing params / Wrong values per row; rows match spec events by event + rules in any order, not by id; cells starting `= + - @` get a `'` so Excel can't run them) |
| `extension/panel.*` | side panel UI, spec stored in `chrome.storage.local` under `spec` |
| `extension/background.js` | on the panel's `start-relay` message, `connectNative('com.iimjobs.uba_relay')`; the helper's status goes to `chrome.storage.session` `relay` |
| `extension/uba-validator-setup.bat` | one-time helper registration, downloaded by the panel's Set up button (shown when Chrome says the host is not found). A cmd/PowerShell polyglot: finds the extension folder next to itself, else from `extensions.settings.<id>.path` in any Chrome profile's `Secure Preferences` / `Preferences` (old Chromium keeps it in `Preferences`), writes `%LOCALAPPDATA%\UBA Validator\com.iimjobs.uba_relay.json` (allows only ID `ojpfmibpaoobgcbdcdfdfckmggegemga`) and the HKCU key. The panel retries `start-relay` every 3 s, so it picks the helper up without a reload |
| `helper/check.mjs` | runs a relay.exe as Chrome would, adb hidden |

**Relay helper** (user decision 2026-12-28: testers just install the extension, USB phone). The inspector's
`bin/relay_server.dart` (`inspector/`) doubles as a Chrome native messaging
host: given a `chrome-extension://` arg it logs to stderr, sends `{port, relay, phone, apps}` frames every
3 s, keeps `adb reverse tcp:P tcp:P` up (adb: next to the exe, `%LOCALAPPDATA%\Android\Sdk`, then PATH),
counts non-Mozilla WebSocket clients as the app, serves `build/web` next to the exe, and exits when stdin
closes. `UBA_PORT` sets the port (default 4040); the page now connects to its own port. `pack.mjs` compiles
it into `extension/relay/` (git-ignored; with `build/web`, so the repo folder works like a tester's), runs `check.mjs` on :4041, and zips `extension/`. The manifest's `key` fixes the extension ID (the
private key was not kept; unpacked loading doesn't need it). The app side (iimjobs-flutter branch
`feature/uba-tester-usb`) defaults to 127.0.0.1 / 4040 / web and reconnects every 2 s.
Testing next to a live run: use port 4041 and hide adb. On Windows a child process given an env with
no PATH still inherits the user's PATH (that leaked once and added a harmless `adb reverse tcp:4041`),
so `check.mjs` sets PATH explicitly and refuses to run if `where adb` succeeds. Headless Chromium reads
native hosts from `HKCU\Software\Chromium\NativeMessagingHosts`, not the Google Chrome key.

Design points that are easy to break:
- **The state is recomputed, never mutated in place.** The panel keeps a `log` of
  `{event} | {reset} | {finish} | {lock}` and calls `run(spec, log)` on every draw. Editing the spec
  therefore re-judges the whole session (that is how "Add to spec" turns an event Passed at once).
- An event's screen comes from **its own `pageName`**; with no pageName it goes to the current
  screen. A view (`*PageView`, or any event with `actionType: 'view'`, since the app's newer views are
  named `*View`) from a *different* screen closes the current one (pending becomes missing)
  and reopens the new one. **Results add up over every visit** (user decision 2026-12-24): a revisit
  never wipes what passed.
- **Once passed, always passed** (user decision 2026-12-24, replacing "any wrong copy wins"): `status()` is
  Passed as soon as hits >= Min. Later bad copies and copies beyond Max are kept and shown as notes
  (`extraCopies`): under the row in the panel, in Wrong values in the marked sheet. There is no Duplicate status.
- **Baseline rows and the tester's own rows are judged apart** (`apply`): a copy counts for every row it
  fully passes in each group, else the closest row of that group gets it as wrong. So a feature row that
  tightens a baseline event gets its own verdict, while rows within one group stay alternatives (per button).
- **An imported row joins the screen of its name, else the screen that already has one of its pageNames**
  (`screenOf` in csv.js, used by import and Export results), so a feature sheet's own Screen names can't
  split a pageName across two screens (`screenFor` would only ever pick the first).
- **Forms live in `#form`, outside `#main`**, because `#main` is redrawn on every event and would wipe typing.
- In panel.js, everything `render()` touches must be declared **before** the history replay
  (top-level `await`). A `let` after it caused a TDZ crash when the panel reopened mid-session.
- `[hidden] { display: none !important }` is needed because `#notice` / `#form` set `display`.
- `chrome.storage` hands objects back with keys reordered, so don't rely on param order.
- Manifest host patterns without a port match every port. Hosts: localhost, 127.0.0.1, 10.111.0.64.

## Commands

```bash
npm test                      # node --test "tests/*.test.js" (Node 22+; no packages)
bash dev/e2e/run.sh           # headless end-to-end check, see below
REAL=1 bash dev/e2e/run.sh    # same, against a real relay you started on :4040
EXT=<unzipped>/uba-validator bash dev/e2e/run.sh   # same, on a build from the zip
node pack.mjs                 # release: bump version, write dist/uba-validator-<v>.zip for testers
node replay.mjs ws://localhost:4040/ws file.jsonl   # replay an "Export raw" file into a real inspector
node mark.mjs sheet.csv events.jsonl [out.csv] [--ignore k]   # mark a sheet with a finished run (automation)
```

`extension/baseline.csv` is the iimjobs **baseline** (the events each screen already sends), **built into the
extension** (user decision 2026-12-28: testers never import it), built by
`dev/spec-from-sheet/` from the analytics sheet **"Current Uba Events.xlsx"** (the user's Documents
folder; last rebuilt 2026-12-28 from the user's pasted update (live event, Hirist map, Dream Companies, Year Wrap: 110 rows)
against iimjobs-flutter `origin/master` of 2026-12-24, exported with `git archive` and passed as `APP_LIB`, since the local
checkout is older and has a local change; Excel → CSV UTF-8 first, the generator reads CSV). Earlier source:
"UBA Events - iimjobs revamp". How it is built in: on start the panel fetches `baseline.csv`; when its
`textVersion` differs from `chrome.storage.local` `baseline.version`, `withBaseline` rebuilds the spec as
the new baseline minus `baseline.removed` (baseline events the tester deleted, "screen|id") plus the
tester's own events (no `baseline: true` flag: imports, edits, picks). `mark.mjs` loads it too
(`--no-baseline` to skip). **Testers have no repo access** (user, 2026-12-28): they get the zip from
`node pack.mjs` (bumps the manifest patch version, writes `dist/uba-validator-<v>.zip` with INSTALL.txt;
`zip()` there is dependency-free and tested), unzip it over the same folder and click Reload. The panel
footer shows `v<version> · baseline <n> events`. Only the user sets the baseline. Chrome Web Store
(auto-update) was offered and declined for now. Workflow the user set (2026-12-28): per
feature, import a sheet of only the new events (added next to the baseline, checked together);
remove obsolete baseline events with the panel's Delete button (no remove column in sheets);
Export results marks only the feature sheet. (README, "Screen memory"). The user decided (2026-12-24): the **sheet is the source of truth**, and
**one row per event** (an `actionSrc` list is one regex rule, not a row per button). Screens are groups
of the app's `pageName`s; `convert.mjs` `EXTRA` holds page names the static read can't see.
Never commit the sheet itself: its examples hold real user ids.
Automation: `../IimjobsFlutterAndroidAutomation` `com.utils.UbaRun` (opt-in, `-Duba.sheet=`) saves each session's
logcat UBA events (its `UbaEvents`) to `test-output/uba/events.jsonl` in `BaseTest.tearDown`, and `BaseTest.stopSuite`
runs `mark.mjs ... --ignore sessionUsername` (logcat's params line comes before the SDK adds sessionUsername).
`extension/uba-spec-sample.csv` (the panel's Sample CSV button) + `examples/README.md` are the BI team's guide to writing a spec;
`tests/reference.test.js` keeps each row doing what its Note says.

`dev/e2e/`: `fake-inspector.mjs` mimics the real relay on :4040 (`ENVELOPE=1` wraps messages).
`drive.mjs` drives Chromium over CDP (port 9333): it opens the inspector page, opens `panel.html`
as a tab (with `chrome.tabs.query` patched to return the inspector tab, since a side panel can't be
opened over CDP), seeds a spec, sends app events and prints what the panel shows. Screenshots go to
`dev/e2e/out/`. It needs **unbranded Chromium**, because Chrome 137+ ignores `--load-extension`. Use
Playwright's `%LOCALAPPDATA%/ms-playwright/chromium-1091`. Ports 4040 and 9333 must be free, so stop
a real relay first (or keep it and use `REAL=1`, or run the fake elsewhere with `PORT=4041`). `drive.mjs` waits for Flutter's view before sending,
because the relay keeps nothing for late joiners. Last full pass, 2026-12-24, against both the fake and
the **real** inspector: live statuses, wrong-param diff, duplicate, missing on leave, Unknown,
Add to spec, and the panel rebuilding on reopen.

## Not done yet

1. ~~Run against the real inspector~~: done 2026-12-24 (`flutter build web`, `dart run bin/relay_server.dart`,
   `REAL=1 bash dev/e2e/run.sh`). The hook catches Flutter's `web_socket_channel` socket.
   ~~Real phone~~: done 2026-12-24 with a revamp debug build (iimjobs-flutter master, `TESTING_MODE = true`,
   `flutter build apk --debug --flavor iimjobs -t lib/main_iimjobs.dart`) over `adb reverse tcp:4040 tcp:4040`
   and app IP 127.0.0.1. The Play build 7.4.20 is pre-revamp: its events carry no params, so they all go
   to Unknown. The app connects only at launch and never reconnects: after a relay restart or USB drop,
   redo `adb reverse` and force-stop/reopen the app. Office Wi-Fi blocks phone-to-PC, so use USB.
2. `events.json` from the inspector could be imported as rules (`requiredParams` would become `"*"` rules). Not asked for yet.
3. Reset/Finish/Lock markers are lost when the panel closes (events come back from the bridge buffer).

## Rules

- Raw exports (`uba-raw-*.jsonl`) and UBA params hold real user data (ids, emails, searches). Never commit them or send them anywhere.
- The extension makes no network calls. Keep it that way, and load no remote code (MV3 forbids it).
  Its one outside contact is the local relay helper over native messaging.
- Keep it dependency-free with no build step. New logic goes in `matcher.js` or `csv.js` with a test.
