// SPDX-License-Identifier: GPL-3.0-or-later
const test = require('node:test'), assert = require('node:assert/strict'), zlib = require('node:zlib');
const { CDFile } = require('./load.js')(['cdfile.js']);
const cd = { id: 'x1', title: 'A/B: "Test"', artist: 'Me', genre: 'Pop', year: 2020, colors: ['#ff71ce', '#01cdfe'], explicit: true, cover: new Blob(['pic'], { type: 'image/png' }), songs: [{ title: 'One', secs: 61.4, ext: 'mp3', blob: new Blob(['aaa']) }, { title: 'Two', secs: 5, ext: 'flac', blob: new Blob(['bbbb']) }] };
function zip(files) { // an ordinary compressed zip, like the ones music sites make
  const parts = [], dir = []; let at = 0;
  for (const [name, text] of files) {
    const n = Buffer.from(name), d = zlib.deflateRawSync(text), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50); h.writeUInt16LE(8, 8); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(text.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(text.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, d); dir.push(c, n); at += 30 + n.length + d.length;
  }
  const cen = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cen.length, 12); e.writeUInt32LE(at, 16);
  return new File([...parts, cen, e], 'Artist - Album.zip');
}
test('a saved CD opens again exactly as it was', async () => {
  const { cd: back } = await CDFile.readZip(await CDFile.makeCd(cd));
  assert.deepEqual([back.id, back.title, back.artist, back.genre, back.year, back.explicit, [...back.colors]], [cd.id, cd.title, cd.artist, cd.genre, cd.year, true, cd.colors]);
  assert.equal(await back.cover.text(), 'pic'); assert.equal(back.cover.type, 'image/png');
  assert.deepEqual([...await Promise.all(back.songs.map(async s => [s.title, s.secs, s.ext, await s.blob.text()].join()))], ['One,61,mp3,aaa', 'Two,5,flac,bbbb']);
});
test('an album from another site comes with its cover', async () => {
  const { loose } = await CDFile.readZip(zip([['back.jpg', 'no'], ['cover.jpg', 'yes'], ['01 One.flac', 'aaa'], ['CD2/02 Two.mp3', 'bbb'], ['CD2/scan.png', 'two'], ['__MACOSX/._01 One.flac', 'junk'], ['notes.txt', 'x']]));
  assert.deepEqual([...await Promise.all(loose.map(async s => [s.name, s.dir, await s.blob.text(), await s.art.text()].join('|')))], ['01 One.flac|Artist - Album.zip/|aaa|yes', '02 Two.mp3|Artist - Album.zip/CD2/|bbb|two']);
});
test('zips with no songs, and files that aren’t zips, are explained', async () => {
  await assert.rejects(CDFile.readZip(zip([['a.txt', 'x']])), e => e.friendly); await assert.rejects(CDFile.readZip(new File(['nope'], 'a.zip')), e => e.friendly);
});
