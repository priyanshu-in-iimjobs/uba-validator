import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFrame, checkRule, apply, run, status, fresh, extraCopies } from '../extension/matcher.js';

const appMsg = (eventName, params, source = 'UBA') =>
  ({ type: 'analytics', eventName, params: { ...params, analyticsSource: source }, timestamp: '2026-12-23T10:41:07.512' });
const view = { id: 'view', event: 'loginPageView', params: { pageName: 'Login' }, count: { min: 1 } };
const submit = { id: 'submit', event: 'loginPageClick', params: { actionType: 'click', actionSrc: 'Submit' }, count: { min: 1, max: 1 } };
const spec = { screens: [
  { name: 'Login', pageNames: ['Login'], events: [view, submit] },
  { name: 'Home', pageNames: ['Home'], events: [{ id: 'home', event: 'homePageView', params: {} }] },
] };
const ev = (name, params) => parseFrame(JSON.stringify(appMsg(name, params)))[0];
const events = (...list) => list.map(event => ({ event }));

test('parseFrame reads the app message bare, in any envelope, and as a JSON string inside one', () => {
  const msg = appMsg('loginPageClick', { pageName: 'Login' });
  for (const frame of [msg, { device: 'x', event: msg }, { data: { payload: msg } }, { message: JSON.stringify(msg) }, [msg]]) {
    const [e] = parseFrame(JSON.stringify(frame));
    assert.equal(e?.name, 'loginPageClick', JSON.stringify(frame));
    assert.equal(e.pageName, 'Login');
    assert.deepEqual(e.raw, msg);
  }
  assert.equal(parseFrame(JSON.stringify({ batch: [msg, msg] })).length, 2);
});

test('parseFrame keeps UBA only and ignores non-analytics and non-JSON frames', () => {
  assert.equal(parseFrame(JSON.stringify(appMsg('x', {}, 'Firebase'))).length, 0);
  assert.equal(parseFrame(JSON.stringify(appMsg('x', {}, 'Appsflyer'))).length, 0);
  assert.equal(parseFrame(JSON.stringify({ type: 'network', eventName: 'x' })).length, 0);
  assert.equal(parseFrame('ping').length, 0);
  assert.equal(parseFrame('{broken').length, 0);
});

test('param rules', () => {
  assert.ok(checkRule('Submit', 'Submit'));
  assert.ok(!checkRule('submit', 'Submit'));
  assert.ok(checkRule(5, '5') && checkRule('5', 5));
  assert.ok(checkRule('x', '*') && !checkRule('', '*') && !checkRule(null, '*') && !checkRule(undefined, '*'));
  assert.ok(checkRule('', '') && !checkRule('a', ''));
  assert.ok(checkRule('123', 're:^\\d+$') && !checkRule('12a', 're:^\\d+$'));
  assert.ok(!checkRule('x', 're:(')); // a broken regex fails the rule instead of throwing
  assert.ok(checkRule(undefined, '!absent') && !checkRule('x', '!absent'));
});

test('a nested key is read by dotted path', () => {
  const s = { screens: [{ name: 'Job', events: [{ id: 'j', event: 'jobClick', params: { 'data.jobId': 're:^\\d+$' } }] }] };
  const state = fresh();
  apply(s, state, ev('jobClick', { pageName: 'Job', data: { jobId: 42 } }), null);
  assert.equal(state.screens.Job.results.j.hits, 1);
});

test('a matching click passes; copies beyond Max are noted but it stays passed', () => {
  const state = fresh();
  apply(spec, state, ev('loginPageClick', { actionType: 'click', actionSrc: 'Submit', pageName: 'Login' }), null);
  const result = state.screens.Login.results.submit;
  assert.equal(status(submit, result, false), 'passed');
  assert.equal(extraCopies(submit, result).overMax, '');
  apply(spec, state, ev('loginPageClick', { actionType: 'click', actionSrc: 'Submit', pageName: 'Login' }), null);
  assert.equal(status(submit, result, false), 'passed');
  assert.equal(extraCopies(submit, result).overMax, 'fired 2 times, Max 1');
});

test('a wrong param is recorded with its diff; a correct copy later makes it passed', () => {
  const state = fresh();
  apply(spec, state, ev('loginPageClick', { actionType: 'tap', actionSrc: 'Submit', pageName: 'Login' }), null);
  const result = state.screens.Login.results.submit;
  assert.equal(status(submit, result, false), 'wrong');
  assert.deepEqual(result.wrong[0].diff.find(d => !d.ok), { key: 'actionType', rule: 'click', actual: 'tap', ok: false });
  apply(spec, state, ev('loginPageClick', { actionType: 'click', actionSrc: 'Submit', pageName: 'Login' }), null);
  assert.equal(status(submit, result, false), 'passed');
  assert.equal(result.wrong.length, 1);                                // the bad copy is still on record
});

test('once passed, a later wrong copy does not override it', () => {
  const state = fresh();
  apply(spec, state, ev('loginPageClick', { actionType: 'click', actionSrc: 'Submit', pageName: 'Login' }), null);
  apply(spec, state, ev('loginPageClick', { actionType: 'tap', actionSrc: 'Submit', pageName: 'Login' }), null);
  const result = state.screens.Login.results.submit;
  assert.equal(status(submit, result, true), 'passed');
  assert.equal(extraCopies(submit, result).wrong.length, 1);
});

test('no pageName goes to the current screen; an unknown pageName goes to unknown', () => {
  const { state } = run(spec, events(ev('loginPageView', { pageName: 'Login' }), ev('loginPageClick', { actionType: 'click', actionSrc: 'Submit' }),
    ev('mysteryClick', { pageName: 'Nowhere' })));
  assert.equal(state.screens.Login.results.submit.hits, 1);
  assert.equal(state.unknown.length, 1);
});

test('leaving a screen turns its pending events missing; a repeat view of the same screen keeps results', () => {
  const loginView = ev('loginPageView', { pageName: 'Login' });
  let { state, current } = run(spec, events(loginView, loginView, loginView));
  assert.equal(current.name, 'Login');
  assert.equal(state.screens.Login.results.view.hits, 3);           // not reset by the repeats
  assert.equal(status(submit, state.screens.Login.results.submit, state.closed.has('Login')), 'pending');
  ({ state, current } = run(spec, events(loginView, ev('homePageView', { pageName: 'Home' }))));
  assert.equal(current.name, 'Home');
  assert.equal(status(submit, state.screens.Login.results.submit, state.closed.has('Login')), 'missing');
});

test('a view not named *PageView still moves the screen when its actionType is view', () => {
  const { state, current } = run(spec, events(ev('loginPageView', { pageName: 'Login' }),
    ev('homeView', { pageName: 'Home', actionType: 'view' })));
  assert.equal(current.name, 'Home');
  assert.ok(state.closed.has('Login'));
  assert.equal(run(spec, events(ev('loginPageView', { pageName: 'Login' }),
    ev('homeBannerClick', { pageName: 'Home', actionType: 'click' }))).current.name, 'Login');
});

test('coming back to a screen reopens it and keeps what passed on earlier visits', () => {
  const { state } = run(spec, events(ev('loginPageView', { pageName: 'Login' }),
    ev('loginPageClick', { actionType: 'click', actionSrc: 'Submit', pageName: 'Login' }),
    ev('homePageView', { pageName: 'Home' }), ev('loginPageView', { pageName: 'Login' })));
  assert.equal(state.screens.Login.results.view.hits, 2);              // both visits count
  assert.ok(!state.closed.has('Login'));                              // open again: pending, not missing
  assert.equal(status(submit, state.screens.Login.results.submit, state.closed.has('Login')), 'passed');
});

test('lock pins the screen: views do not move it, events without pageName count there', () => {
  const log = [{ lock: 'Login' }, ...events(ev('homePageView', { pageName: 'Home' }), ev('loginPageClick', { actionType: 'click', actionSrc: 'Submit' }))];
  const { state, current, locked } = run(spec, log);
  assert.equal(current.name, 'Login');
  assert.equal(locked.name, 'Login');
  assert.equal(state.screens.Login.results.submit.hits, 1);
  assert.ok(!state.closed.has('Login'));
});

test('finish turns pending into missing; reset clears one screen', () => {
  const base = events(ev('loginPageView', { pageName: 'Login' }));
  let { state } = run(spec, [...base, { finish: true }]);
  assert.equal(status(submit, state.screens.Login.results.submit, state.closed.has('Login')), 'missing');
  ({ state } = run(spec, [...base, { finish: true }, { reset: 'Login' }]));
  assert.equal(state.screens.Login, undefined);
});

test('two candidates with the same name: the one whose rules all pass wins', () => {
  const back = { id: 'back', event: 'loginPageClick', params: { actionType: 'click', actionSrc: 'Back' } };
  const s = { screens: [{ name: 'Login', events: [submit, back] }] };
  const { state } = run(s, events(ev('loginPageClick', { actionType: 'click', actionSrc: 'Back', pageName: 'Login' })));
  assert.equal(state.screens.Login.results.back.hits, 1);
  assert.equal(state.screens.Login.results.submit, undefined);
});

test('a feature row that tightens a baseline event is judged on its own, next to the baseline row', () => {
  const base = { id: 'b', event: 'jobfeedPageView', params: { actionType: 'view' }, baseline: true };
  const strict = { id: 'f', event: 'jobfeedPageView', params: { actionSrc: 're:^JobfeedPage_.+$' } };
  const banner = { id: 'n', event: 'jobfeedPageView', params: { actionSrc: 'Banner' } };
  const s = { screens: [{ name: 'Jobfeed', pageNames: ['Jobfeed'], events: [base, strict] }] };
  let { state } = run(s, events(ev('jobfeedPageView', { pageName: 'Jobfeed', actionType: 'view', actionSrc: 'JobfeedPage_11-30' })));
  assert.equal(state.screens.Jobfeed.results.b.hits, 1);                // both rows credited
  assert.equal(state.screens.Jobfeed.results.f.hits, 1);
  ({ state } = run(s, events(ev('jobfeedPageView', { pageName: 'Jobfeed', actionType: 'view', actionSrc: 'Feed' }))));
  assert.equal(status(base, state.screens.Jobfeed.results.b, false), 'passed');
  assert.equal(status(strict, state.screens.Jobfeed.results.f, false), 'wrong');   // the feature's stricter rule fails
  // within the tester's own rows, rows stay alternatives: a copy for one button is not wrong for another
  s.screens[0].events.push(banner);
  ({ state } = run(s, events(ev('jobfeedPageView', { pageName: 'Jobfeed', actionType: 'view', actionSrc: 'JobfeedPage_1' }))));
  assert.equal(state.screens.Jobfeed.results.f.hits, 1);
  assert.equal(state.screens.Jobfeed.results.n, undefined);
});
