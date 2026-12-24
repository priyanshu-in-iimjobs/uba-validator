// Fake UBA inspector that behaves like the real relay (uba_event_tester bin/relay_server.dart):
// page at http://localhost:4040, every client on /ws, each text message forwarded unchanged to
// every other client. Set ENVELOPE=1 to wrap messages instead, to exercise parseFrame's unwrapping.
import http from 'node:http';
import crypto from 'node:crypto';
const clients = new Set();
let n = 0;
const PAGE = `<!DOCTYPE html><title>Fake inspector</title><h1>Fake inspector</h1><ol id=l></ol>
<script>const ws=new WebSocket('ws://'+location.host+'/ws');ws.onmessage=e=>{const li=document.createElement('li');li.textContent=e.data;l.append(li)}</script>`;
const frame = s => { const p = Buffer.from(s); let h;
  if (p.length < 126) h = Buffer.from([0x81, p.length]);
  else { h = Buffer.alloc(4); h[0] = 0x81; h[1] = 126; h.writeUInt16BE(p.length, 2); }
  return Buffer.concat([h, p]); };
const server = http.createServer((_q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(PAGE); });
server.on('upgrade', (req, sock) => {
  const acc = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acc}\r\n\r\n`);
  sock.on('error', () => {});
  clients.add(sock); sock.on('close', () => clients.delete(sock));
  let buf = Buffer.alloc(0);
  sock.on('data', d => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 2) {
      let len = buf[1] & 127, off = 2;
      if (len === 126) { len = buf.readUInt16BE(2); off = 4; }
      const mask = buf.subarray(off, off + 4); off += 4;
      if (buf.length < off + len) break;
      const op = buf[0] & 15, p = Buffer.from(buf.subarray(off, off + len));
      for (let i = 0; i < p.length; i++) p[i] ^= mask[i % 4];
      buf = buf.subarray(off + len);
      if (op === 8) { sock.end(); return; }
      if (op === 1) {
        const text = p.toString();
        const out = process.env.ENVELOPE ? JSON.stringify({ device: 'test', event: n++ % 2 ? text : JSON.parse(text) }) : text;
        for (const s of clients) if (s !== sock) s.write(frame(out));
      }
    }
  });
});
const port = Number(process.env.PORT ?? 4040);
server.listen(port, () => console.log(`fake inspector on http://localhost:${port}`));
