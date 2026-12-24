// Drives Chromium over CDP: opens the fake inspector, opens the real panel bound to that tab,
// plays app events, and prints what the panel shows. Screenshots go next to this file.
import { writeFileSync } from 'node:fs';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ver = await (await fetch('http://127.0.0.1:9333/json/version')).json();
const cdp = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise(r => (cdp.onopen = r));
let id = 0; const pending = new Map();
cdp.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}, sessionId) => new Promise(r => { const i = ++id; pending.set(i, r); cdp.send(JSON.stringify({ id: i, method, params, sessionId })); })
  .then(m => { if (m.error) throw new Error(`${method}: ${m.error.message}`); return m.result; });
const evalIn = async (s, expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, s);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
const attach = async targetId => (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;

let ext;
for (let i = 0; i < 20 && !ext; i++) {
  const { targetInfos } = await send('Target.getTargets');
  ext = targetInfos.find(t => t.url.startsWith('chrome-extension://') && t.url.endsWith('background.js'))?.url.split('/')[2];
  if (!ext) await sleep(250);
}
console.log('extension id', ext);

const inspector = await attach((await send('Target.createTarget', { url: `http://localhost:${process.env.PORT ?? 4040}/` })).targetId);
// The real inspector is Flutter: it opens its WebSocket only after the app has booted, and the
// relay keeps nothing for late joiners, so wait for Flutter's view before sending anything.
for (let i = 0; i < 60 && !(await evalIn(inspector, `!!document.querySelector('flutter-view, flt-glass-pane') || document.title === 'Fake inspector'`)); i++) await sleep(250);
await sleep(1500);
console.log('hook installed:', await evalIn(inspector, `[WebSocket.toString().slice(0, 40), Object.getPrototypeOf(WebSocket).name, Object.getPrototypeOf(WebSocket) === Function.prototype].join(' / ')`));

// Panel as a tab, told the inspector tab is the "active" one (a real side panel gets that for free).
const panel = await attach((await send('Target.createTarget', { url: 'about:blank' })).targetId);
await send('Page.enable', {}, panel);
await send('Emulation.setDeviceMetricsOverride', { width: 420, height: 1000, deviceScaleFactor: 1, mobile: false }, panel);
await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (globalThis.chrome?.tabs) { const q = chrome.tabs.query.bind(chrome.tabs);
  chrome.tabs.query = o => o?.active ? q({ url: 'http://localhost/*' }) : q(o); }` }, panel);
await send('Page.navigate', { url: `chrome-extension://${ext}/panel.html` }, panel);
await sleep(800);
const spec = { version: 1, screens: [
  { name: 'Login', pageNames: ['Login'], events: [
    { id: 'v', event: 'loginPageView', params: { pageName: 'Login' }, count: { min: 1 } },
    { id: 's', event: 'loginPageClick', params: { actionType: 'click', actionSrc: 'Submit' }, count: { min: 1, max: 1 }, note: 'Submit with valid credentials' },
    { id: 'f', event: 'loginPageClick', params: { actionType: 'click', actionSrc: 'Forgot password' } },
    { id: 'o', event: 'loginOtpSent', params: { method: 'email' } } ] },
  { name: 'Home', pageNames: ['Home'], events: [{ id: 'h', event: 'homePageView', params: {} }] } ] };
await evalIn(panel, `chrome.storage.local.set({ spec: ${JSON.stringify(spec)} })`);

const app = new WebSocket(`ws://localhost:${process.env.PORT ?? 4040}/ws`);
await new Promise(r => (app.onopen = r));
const emit = async (eventName, params, source = 'UBA') => { app.send(JSON.stringify({ type: 'analytics', eventName,
  params: { ...params, analyticsSource: source }, timestamp: new Date().toISOString() })); await sleep(120); };
await emit('loginPageView', { pageName: 'Login' });
await emit('loginPageClick', { pageName: 'Login', actionType: 'tap', actionSrc: 'Submit' });
await emit('loginPageClick', { pageName: 'Login', actionType: 'click', actionSrc: 'Submit' });
await emit('loginPageClick', { pageName: 'Login', actionType: 'click', actionSrc: 'Submit' });
await emit('loginOtpSent', { pageName: 'Login', method: 'sms' });
await emit('loginEmailTyped', { pageName: 'Login', actionType: 'type', actionSrc: 'Email' });
await emit('login', { pageName: 'Login' }, 'Firebase');
await emit('jobFeedPageView', { pageName: 'JobFeed' });
await sleep(600);

const read = () => evalIn(panel, `({ conn: document.querySelector('#conn').textContent,
  chips: [...document.querySelectorAll('.chip')].map(c => c.textContent.replace(/\\s+/g, ' ').trim()),
  rows: [...document.querySelectorAll('tr')].map(r => r.querySelector('.badge').textContent + ' | ' + r.querySelector('b').textContent + ' ' + (r.querySelector('.rules')?.textContent ?? '') + ' | ' + r.querySelector('.num').textContent + (r.querySelector('.diff') ? ' | ' + r.querySelector('.diff').textContent : '')),
  unexpected: [...document.querySelectorAll('.unexpected li b')].map(b => b.textContent),
  notice: document.querySelector('#notice').hidden ? null : document.querySelector('#notice').textContent })`);
const shot = async name => writeFileSync(name, Buffer.from((await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }, panel)).data, 'base64'));

console.log('ON LOGIN', JSON.stringify(await read(), null, 1));
await shot('panel-login.png');

// Save from live: add the unexpected loginEmailTyped with its default ticks.
await evalIn(panel, `document.querySelector('[data-action=pick]').click()`);
await sleep(100);
await evalIn(panel, `document.querySelector('#form button[type=submit]').click()`);
await sleep(400);
console.log('AFTER ADD TO SPEC', JSON.stringify((await read()).rows));

await emit('homePageView', { pageName: 'Home' });
await sleep(500);
await evalIn(panel, `(() => { const s = document.querySelector('#screen'); s.value = 'Login'; s.dispatchEvent(new Event('change')); })()`);
await sleep(300);
console.log('AFTER LEAVING LOGIN', JSON.stringify(await read(), null, 1));
await shot('panel-left.png');

// Reopen the panel mid-session: it must rebuild from the bridge buffer.
await send('Runtime.enable', {}, panel);
cdp.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') console.log('EXC', JSON.stringify(m.params.exceptionDetails).slice(0, 600)); if (m.method === 'Runtime.consoleAPICalled') console.log('CONSOLE', JSON.stringify(m.params.args).slice(0, 300)); });
await send('Page.reload', {}, panel);
await sleep(3000);
console.log('DOM after reload', await evalIn(panel, `document.readyState + ' ' + document.body.innerText.slice(0, 300)`));
const again = await read();
console.log('AFTER PANEL RELOAD chips', JSON.stringify(again.chips), 'conn', again.conn);
app.close(); cdp.close();
