// pack.mjs's zip: what testers unzip. Read it back by hand, as an unzip tool would.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync, crc32 } from 'node:zlib';
import { zip } from '../pack.mjs';

test('zip writes entries an unzip tool reads back intact', () => {
  const files = [{ name: 'INSTALL.txt', data: 'hello\r\n' }, { name: 'uba-validator/manifest.json', data: '{"version": "1.2.3"}' },
    { name: 'uba-validator/baseline.csv', data: 'Screen,Event\r\nLogin,loginPageView\r\n'.repeat(50) }];
  const buf = zip(files, new Date(2026, 11, 28, 10, 30, 0));
  const end = buf.length - 22;
  assert.equal(buf.readUInt32LE(end), 0x06054b50);
  assert.equal(buf.readUInt16LE(end + 10), 3);
  let at = buf.readUInt32LE(end + 16);                                   // central directory
  for (const f of files) {
    assert.equal(buf.readUInt32LE(at), 0x02014b50);
    const nameLen = buf.readUInt16LE(at + 28), local = buf.readUInt32LE(at + 42);
    assert.equal(buf.toString('utf8', at + 46, at + 46 + nameLen), f.name);
    const size = buf.readUInt32LE(local + 18), lname = buf.readUInt16LE(local + 26);
    const data = inflateRawSync(buf.subarray(local + 30 + lname, local + 30 + lname + size));
    assert.equal(data.toString(), f.data);
    assert.equal(buf.readUInt32LE(local + 14), crc32(data));
    at += 46 + nameLen;
  }
});
