import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, importRows, specRows, markSheet, toCsv, baselineSpec, textVersion, withBaseline } from '../extension/csv.js';
import { parseFrame, run } from '../extension/matcher.js';

const sheet = '\uFEFFScreen,PageNames,Event,Params,Min,Max,Note\r\n'
  + 'Login,Login; LoginOtp,loginPageClick,actionType=click; actionSrc=Submit,1,1,"Submit, valid ""creds"""\r\n'
  + 'Login,,loginPageView,,,,"two\nlines"\r\n'
  + ',,,,,,\r\n';

test('parseCsv handles the UTF-8 marker, quotes, commas and newlines in cells', () => {
  const rows = parseCsv(sheet);
  assert.equal(rows[0][0], 'Screen');
  assert.equal(rows[1][6], 'Submit, valid "creds"');
  assert.equal(rows[2][6], 'two\nlines');
});

test('importRows builds screens and events, and a second import adds nothing', () => {
  const spec = { screens: [] };
  assert.equal(importRows(spec, parseCsv(sheet)), 2);
  importRows(spec, parseCsv(sheet));
  assert.equal(spec.screens.length, 1);
  const [login] = spec.screens;
  assert.deepEqual(login.pageNames, ['Login', 'LoginOtp']);
  assert.equal(login.events.length, 2);
  assert.deepEqual(login.events[0].params, { actionType: 'click', actionSrc: 'Submit' });
  assert.deepEqual(login.events[0].count, { min: 1, max: 1 });
  assert.deepEqual(login.events[1].count, { min: 1 });
});

test('importRows refuses a sheet without Screen and Event columns', () => {
  assert.throws(() => importRows({ screens: [] }, parseCsv('Name,Value\nx,y')), /Screen and an Event/);
});

test('markSheet returns the uploaded sheet as it was, with each event row marked', () => {
  const sheet = parseCsv('Owner,Screen,Event,Params,Max\r\n'
    + 'BI,Login Flow,,,\r\n'                                                            // a section title row
    + 'Asha,Login,loginPageView,pageName=Login,\r\n'
    + 'Asha,Login,loginPageClick,actionSrc=re:^(Submit|Google)$; jobName=*; sessionUsername=!absent,1\r\n'
    + 'Ravi,Login,loginHelpView,,\r\n'
    + 'Ravi,Home,homePageView,,\r\n');
  const spec = { screens: [] };
  importRows(spec, sheet);
  for (const s of spec.screens) s.pageNames = [s.name];
  const click = spec.screens[0].events[1];                          // as if made in the panel and stored:
  click.id = 'e7'; click.params = Object.fromEntries(Object.entries(click.params).reverse()); // own id, keys reordered
  const ev = (eventName, params) => ({ event: parseFrame(JSON.stringify({ type: 'analytics', eventName, params: { ...params, analyticsSource: 'UBA' } }))[0] });
  const { state } = run(spec, [ev('loginPageView', { pageName: 'Login' }),
    ev('loginPageClick', { pageName: 'Login', actionSrc: 'ModeToggle', sessionUsername: '42' }),
    ev('loginSkipClick', { pageName: 'Login' }), ev('=1+1', { pageName: 'Nowhere' })]);
  const out = markSheet(sheet, spec, state, { passed: 'Passed', wrong: 'Wrong params', pending: 'Pending', missing: 'Missing' });
  assert.deepEqual(out[0], ['Owner', 'Screen', 'Event', 'Params', 'Max', 'Status', 'Fired', 'Times fired', 'Missing params', 'Wrong values']);
  assert.deepEqual(out[1], ['BI', 'Login Flow', '', '', '']);                                  // untouched
  assert.deepEqual(out[2].slice(0, 1).concat(out[2].slice(5)), ['Asha', 'Passed', 'Yes', '1', 'none', 'none']);
  assert.deepEqual(out[3].slice(5), ['Wrong params', 'Yes', '1', 'jobName',
    'actionSrc: expected re:^(Submit|Google)$, got ModeToggle; sessionUsername: expected !absent, got 42']);
  assert.deepEqual(out[4].slice(5), ['Pending', 'No', '0', '', '']);                            // not fired yet
  assert.deepEqual(out[5].slice(5), ['Not visited', '', '', '', '']);
  assert.deepEqual(out[6], ['', 'Login', 'loginSkipClick', '', '', 'Unexpected (not in the spec for this screen)', 'Yes', '1', '', '']);
  assert.deepEqual(out[7].slice(1, 3).concat(out[7][5]), ['Unknown', '=1+1', 'Unknown (pageName Nowhere is on no screen)']);
  assert.match(toCsv(out), /,'=1\+1,/);                                                         // Excel shows it as text
  assert.ok(toCsv(out).startsWith('\uFEFF'));
});

test('specRows writes the spec in the import format, so a spec built in the panel can be marked too', () => {
  const spec = { screens: [{ name: 'Login', pageNames: ['Login', 'LoginOtp'], events: [
    { id: 'x', event: 'loginPageClick', params: { actionSrc: 'Submit' }, count: { min: 1, max: 1 }, note: 'n' }] }] };
  const rows = specRows(spec);
  assert.deepEqual(rows, [['Screen', 'PageNames', 'Event', 'Params', 'Min', 'Max', 'Note'],
    ['Login', 'Login; LoginOtp', 'loginPageClick', 'actionSrc=Submit', '1', '1', 'n']]);
  const again = { screens: [] };
  importRows(again, rows);
  assert.deepEqual(again.screens[0].events[0].params, { actionSrc: 'Submit' });
});

test('markSheet keeps a passed row Passed and lists later problems as notes', () => {
  const sheet = parseCsv('Screen,Event,Params,Max\r\nLogin,loginPageClick,actionSrc=Submit; jobName=*,1\r\n');
  const spec = { screens: [] };
  importRows(spec, sheet);
  const ev = (params) => ({ event: parseFrame(JSON.stringify({ type: 'analytics', eventName: 'loginPageClick', params: { pageName: 'Login', ...params } }))[0] });
  const { state } = run(spec, [ev({ actionSrc: 'Submit', jobName: 'PM' }), ev({ actionSrc: 'Submit' }), ev({ actionSrc: 'Submit', jobName: 'PM' })]);
  const [, row] = markSheet(sheet, spec, state, { passed: 'Passed', wrong: 'Wrong params', pending: 'Pending', missing: 'Missing' });
  assert.deepEqual(row.slice(4), ['Passed', 'Yes', '3', 'none', 'passed, but another copy had: jobName missing; fired 2 times, Max 1']);
});

test('the built-in baseline merges with the tester\'s own events and deletions', () => {
  const v1 = 'Screen,PageNames,Event,Params\r\nLogin,Login,loginPageView,actionType=view\r\nLogin,Login,loginPageClick,actionSrc=*\r\nPromember,Promember,proView,\r\n';
  const base1 = baselineSpec(v1);
  assert.ok(base1.screens.every(s => s.events.every(e => e.baseline)));
  assert.deepEqual(withBaseline(base1, undefined), base1);                    // first run: just the baseline

  // the tester imports a feature row, adds an empty screen, edits one baseline event, deletes another
  const mine = withBaseline(base1, undefined);
  importRows(mine, parseCsv('Screen,Event,Params\r\nLogin,loginOtpClick,actionSrc=GetOtp\r\n'));
  mine.screens.push({ name: 'Drafts', pageNames: ['Drafts'], events: [] });
  const click = mine.screens[0].events.find(e => e.event === 'loginPageClick');
  Object.assign(click, { note: 'edited' }); delete click.baseline;
  const removed = [`Login|${mine.screens[0].events.find(e => e.event === 'loginPageView').id}`];

  // a new baseline arrives: loginPageView's rule changed, Promember was dropped, Jobfeed is new
  const v2 = 'Screen,PageNames,Event,Params\r\nLogin,Login,loginPageView,actionType=view\r\nLogin,Login,loginPageClick,actionSrc=*\r\nJobfeed,Jobfeed,jobfeedPageView,\r\n';
  assert.notEqual(textVersion(v1), textVersion(v2));
  const next = withBaseline(baselineSpec(v2), mine, removed);
  const names = s => s.events.map(e => `${e.event}${e.baseline ? '' : '*'}${e.note ? '(' + e.note + ')' : ''}`);
  assert.deepEqual(next.screens.map(s => s.name), ['Login', 'Jobfeed', 'Drafts']);           // Promember gone, Drafts kept
  assert.deepEqual(names(next.screens[0]), ['loginPageClick*(edited)', 'loginOtpClick*']);    // deleted stays deleted
  assert.deepEqual(names(next.screens[1]), ['jobfeedPageView']);
});

test('a feature row under another Screen name joins the screen that already has its pageName, and is marked there', () => {
  const spec = baselineSpec('Screen,PageNames,Event,Params\r\nJob Detail,JobDetail; JD,jdPageClick,actionType=*\r\n');
  const sheet = parseCsv('Screen,PageNames,Event,Params\r\nJD screen,JD,jdShareClick,actionSrc=Share\r\nJobDetail,,jdPageClick,actionSrc=Apply\r\n');
  assert.equal(importRows(spec, sheet), 2);
  assert.deepEqual(spec.screens.map(s => `${s.name}:${s.events.length}`), ['Job Detail:3']);
  const ev = (eventName, params) => ({ event: parseFrame(JSON.stringify({ type: 'analytics', eventName, params: { pageName: 'JobDetail', ...params } }))[0] });
  const { state } = run(spec, [ev('jdShareClick', { actionSrc: 'Share' }), ev('jdPageClick', { actionType: 'click', actionSrc: 'Save' })]);
  const out = markSheet(sheet, spec, state, { passed: 'Passed', wrong: 'Wrong params', pending: 'Pending', missing: 'Missing' });
  assert.deepEqual(out.slice(1).map(r => r[4]), ['Passed', 'Wrong params']);   // the baseline's looser row passes alone
});
