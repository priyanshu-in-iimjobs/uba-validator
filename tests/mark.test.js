// mark.mjs: the command an automation run calls to mark the sheet with its events.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from '../extension/csv.js';

const dir = mkdtempSync(join(tmpdir(), 'uba-mark-'));
const sheet = join(dir, 'team.csv'), events = join(dir, 'run.jsonl'), out = join(dir, 'out.csv');
writeFileSync(sheet, 'Owner,Screen,Event,Params\r\n'
  + 'Asha,Login,loginPageView,pageName=Login\r\n'
  + 'Asha,Login,loginPageClick,actionSrc=Submit; sessionUsername=*\r\n'
  + 'Ravi,Login,loginHelpClick,\r\n'
  + 'Ravi,Home,homePageView,\r\n');
const msg = (eventName, params) => JSON.stringify({ type: 'analytics', eventName, params });
writeFileSync(events, [msg('loginPageView', { pageName: 'Login' }), msg('loginPageClick', { pageName: 'Login', actionSrc: 'Submit' }),
  msg('login', { analyticsSource: 'Firebase' })].join('\n') + '\n');
const mark = (...extra) => spawnSync(process.execPath, [fileURLToPath(new URL('../mark.mjs', import.meta.url)), sheet, events, out, '--no-baseline', ...extra], { encoding: 'utf8' });

test('mark.mjs writes the sheet back marked, and a finished run turns pending into Missing', () => {
  const r = mark();
  assert.equal(r.status, 0, r.stderr);
  const rows = parseCsv(readFileSync(out, 'utf8'));
  assert.deepEqual(rows[1].slice(4), ['Passed', 'Yes', '1', 'none', 'none']);
  assert.deepEqual(rows[2].slice(4), ['Wrong params', 'Yes', '1', 'sessionUsername', 'none']);
  assert.deepEqual(rows[3].slice(4), ['Missing', 'No', '0', '', '']);
  assert.deepEqual(rows[4].slice(4), ['Not visited', '', '', '', '']);
  assert.match(r.stdout, /2 UBA events/);                       // the Firebase event is not counted
});

test('mark.mjs --ignore skips a param logcat never carries, and rows still find their events', () => {
  const r = mark('--ignore', 'sessionUsername');
  assert.equal(r.status, 0, r.stderr);
  const rows = parseCsv(readFileSync(out, 'utf8'));
  assert.equal(rows[2][2], 'loginPageClick');
  assert.equal(rows[2][3], 'actionSrc=Submit; sessionUsername=*');  // the sheet's cell is kept as written
  assert.deepEqual(rows[2].slice(4), ['Passed', 'Yes', '1', 'none', 'none']);
  assert.match(r.stdout, /not checked: sessionUsername/);
});

test('mark.mjs explains its usage when arguments are missing', () => {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('../mark.mjs', import.meta.url))], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage/);
});

test('mark.mjs checks against the built-in baseline too: baseline events are not Unexpected', () => {
  const feature = join(dir, 'feature.csv'), run2 = join(dir, 'run2.jsonl'), out2 = join(dir, 'out2.csv');
  writeFileSync(feature, 'Screen,Event,Params\r\nJobfeed,jobfeedNewBannerView,bannerId=*\r\n');
  writeFileSync(run2, [msg('jobfeedPageView', { pageName: 'Jobfeed', actionType: 'view', actionSrc: 'JobfeedPage' }),
    msg('jobfeedNewBannerView', { pageName: 'Jobfeed', actionType: 'view' })].join('\n') + '\n');
  const cli = fileURLToPath(new URL('../mark.mjs', import.meta.url));
  const withBase = spawnSync(process.execPath, [cli, feature, run2, out2], { encoding: 'utf8' });
  assert.equal(withBase.status, 0, withBase.stderr);
  let rows = parseCsv(readFileSync(out2, 'utf8')).filter(r => r.length > 1);
  assert.deepEqual(rows[1].slice(3, 6), ['Wrong params', 'Yes', '1']);            // the feature row: bannerId missing
  assert.equal(rows[1][6], 'bannerId');
  assert.ok(!rows.some(r => r[1] === 'jobfeedPageView'));                         // a baseline event, so not Unexpected
  const alone = spawnSync(process.execPath, [cli, feature, run2, out2, '--no-baseline'], { encoding: 'utf8' });
  assert.equal(alone.status, 0, alone.stderr);
  rows = parseCsv(readFileSync(out2, 'utf8')).filter(r => r.length > 1);
  assert.ok(rows.some(r => r[1] === 'jobfeedPageView' && /^Unexpected/.test(r[3])));
});
