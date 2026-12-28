// extension/uba-spec-sample.csv (the panel's Sample CSV button) is the BI team's reference: each row's Note says what its rule
// does. These checks keep the file importable and the Notes true.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCsv, importRows } from '../extension/csv.js';
import { parseFrame, run, status } from '../extension/matcher.js';

const spec = { screens: [] };
const used = importRows(spec, parseCsv(readFileSync(new URL('../extension/uba-spec-sample.csv', import.meta.url), 'utf8')));
const ev = (eventName, params) => parseFrame(JSON.stringify({ type: 'analytics', eventName, params: { ...params, analyticsSource: 'UBA' } }))[0];
const judge = (...events) => {
  const { state } = run(spec, events.map(event => ({ event })));
  return Object.fromEntries(spec.screens.flatMap(s => s.events.map(e =>
    [`${s.name}|${e.event}|${e.params.actionSrc ?? ''}`, status(e, state.screens[s.name]?.results[e.id], state.closed.has(s.name))])));
};

test('the reference imports every row into its screens', () => {
  assert.equal(used, 4);
  assert.deepEqual(spec.screens.map(s => s.name), ['Jobfeed', 'Login']);
});

test('each rule in the reference does what its Note says', () => {
  const r = judge(
    ev('loginPageView', { actionType: 'view', actionSrc: 'LoginPage', pageName: 'Login', sessionUsername: '42' }),
    ev('jobfeedPageView', { actionType: 'view', pageName: 'Jobfeed', sessionUsername: '42' }),
    ev('jobfeedPageClick', { actionType: 'click', actionSrc: 'Filter', pageName: 'Jobfeed' }),
    ev('jobClick', { actionType: 'click', actionSrc: 'JobCard', pageName: 'Jobfeed' }));
  assert.equal(r['Login|loginPageView|'], 'wrong');                                         // !absent, but sent
  assert.equal(r['Jobfeed|jobfeedPageView|'], 'passed');                                    // exact value, and * with any value
  assert.equal(r['Jobfeed|jobfeedPageClick|re:^(Search|Filter|Banner)$'], 'passed');        // any one of the listed values
  assert.equal(r['Jobfeed|jobClick|JobCard'], 'wrong');                                     // all rules must pass: jobID not sent
});
