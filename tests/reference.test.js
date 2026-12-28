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
  assert.equal(used, 11);
  assert.deepEqual(spec.screens.map(s => s.name), ['Login Home', 'Login', 'TwoFactor', 'Jobfeed', 'Job Detail', 'Applied Jobs']);
  assert.deepEqual(spec.screens.find(s => s.name === 'Job Detail').pageNames, ['JobDetail', 'JD']);
});

test('each rule in the reference does what its Note says', () => {
  const r = judge(
    ev('homeWithoutLoginPageView', { actionType: 'view', actionSrc: 'LoginHomePage', pageName: 'LoginHome' }),
    ev('homeWithoutLoginPageClick', { actionType: 'click', actionSrc: 'ExploreJobs', pageName: 'LoginHome' }),
    ev('loginPageView', { actionType: 'view', actionSrc: 'LoginPage', pageName: 'Login', sessionUsername: '42' }),
    ev('twoFactorView', { actionType: 'view', actionSrc: 'TwoFactorPage', pageName: 'TwoFactor' }),
    ev('twoFactorClick', { actionType: 'click', actionSrc: 'Verify', pageName: 'TwoFactor' }),
    ev('twoFactorClick', { actionType: 'click', actionSrc: 'Verify', pageName: 'TwoFactor' }),
    ev('jobfeedPageView', { actionType: 'view', pageName: 'Jobfeed', sessionUsername: '42' }),
    ev('jobClick', { actionType: 'click', actionSrc: 'JobCard', pageName: 'Jobfeed', jobPos: 'first' }),
    ev('jobDescriptionPageView', { actionType: 'view', actionSrc: 'JDPage', pageName: 'JD', jobID: '1' }),
    ev('jdPageClick', { actionType: 'click', actionSrc: 'Insights', pageName: 'JobDetail', jobID: '1' }),
    ev('appliedJobsPageView', { actionType: 'view', actionSrc: 'AppliedJobs', pageName: 'Applied Jobs' }),
    ev('appliedJobsPageClick', { actionType: 'click', actionSrc: 'FilterChip_All', pageName: 'Applied Jobs' }));
  assert.equal(r['Login Home|homeWithoutLoginPageView|LoginHomePage'], 'passed');                     // exact value
  assert.equal(r['Login Home|homeWithoutLoginPageClick|re:^(Login|Signup|ExploreJobs)$'], 'passed');   // allowed values
  assert.equal(r['Login|loginPageView|'], 'wrong');                                                   // !absent, but sent
  assert.equal(r['TwoFactor|twoFactorClick|Verify'], 'passed');                                       // Max 1, sent twice: noted, still passed
  assert.equal(r['TwoFactor|twoFactorClick|Resend'], 'missing');                                      // never tapped, screen left
  assert.equal(r['Jobfeed|jobfeedPageView|'], 'passed');                                              // * with any value
  assert.equal(r['Jobfeed|jobClick|JobCard'], 'wrong');                                               // jobPos not a number
  assert.equal(r['Job Detail|jobDescriptionPageView|JDPage'], 'passed');                              // pageName JD ...
  assert.equal(r['Job Detail|jdPageClick|re:^(Apply|Save|SimilarRoles|Insights|Recruiter|Share)$'], 'passed'); // ... and JobDetail
  assert.equal(r['Applied Jobs|appliedJobsPageClick|re:^(FilterChip_.+|JobCard|Chat|FollowUp)$'], 'passed'); // .+ part
});
