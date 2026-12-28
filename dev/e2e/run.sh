#!/usr/bin/env bash
# End-to-end check without a phone or the real inspector (Git Bash on Windows):
# fake inspector on :4040 -> headless Chromium with the extension -> drive.mjs prints what the panel shows.
# Screenshots and the throwaway browser profile go to dev/e2e/out/ (git-ignored).
# Branded Chrome 137+ ignores --load-extension, so this uses Playwright's Chromium build.
set -u
here="$(cd "$(dirname "$0")" && pwd)"; ext="$(cd "${EXT:-$here/../../extension}" && pwd)"   # EXT=<folder>: test an unzipped build
chrome="${CHROME:-$(ls -d "$LOCALAPPDATA"/ms-playwright/chromium-*/chrome-win/chrome.exe 2>/dev/null | tail -1)}"
[ -x "$chrome" ] || { echo "No Chromium found; set CHROME=path/to/chrome.exe (unbranded Chromium)"; exit 1; }
rm -rf "$here/out"; mkdir -p "$here/out"; cd "$here/out"
# REAL=1: a real relay already runs on :4040 (dart run bin/relay_server.dart), so skip the fake one.
# PORT=4041: run the fake on another port, e.g. while a real relay holds 4040.
[ -n "${REAL:-}" ] || { node "$here/fake-inspector.mjs" > inspector.log 2>&1 & ins=$!; }
"$chrome" --headless=new --remote-debugging-port=9333 --user-data-dir="$(cygpath -w "$here/out/profile")" \
  --no-first-run --disable-gpu --load-extension="$(cygpath -w "$ext")" about:blank > chrome.log 2>&1 & ch=$!
sleep 3
timeout 60 node "$here/drive.mjs"; code=$?
kill $ch ${ins:-} 2>/dev/null; sleep 1; taskkill //F //PID $ch > /dev/null 2>&1
exit $code
