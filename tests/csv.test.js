import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, importRows } from '../extension/csv.js';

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
