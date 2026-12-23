// Runs in the extension's isolated world on the inspector page: buffers what hook.js copies and
// passes it to the panel. The buffer lets a panel opened mid-session replay what it missed.
const page = crypto.randomUUID();   // tells the panel the inspector was reloaded (seq restarts)
const buffer = [];
let seq = 0;
window.addEventListener('message', e => {
  if (e.source !== window || e.data?.source !== 'uba-validator') return;
  const msg = { page, seq: ++seq, at: Date.now(), url: e.data.url, data: e.data.data };
  buffer.push(msg);
  if (buffer.length > 5000) buffer.shift();
  try { chrome.runtime.sendMessage({ kind: 'frame', msg }).catch(() => {}); } // panel closed: kept in buffer
  catch { /* extension reloaded: this page needs a reload too */ }
});
chrome.runtime.onMessage.addListener((req, _sender, reply) => {
  if (req.kind === 'history') reply(buffer);
});
