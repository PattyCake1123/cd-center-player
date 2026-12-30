// SPDX-License-Identifier: GPL-3.0-or-later
const test = require('node:test'), assert = require('node:assert/strict');
const { CDTags } = require('./load.js')(['tags.js']);
const read = async (...parts) => ({ ...await CDTags.readTags(new Blob(parts)) });
const B = Buffer, be = n => { const b = B.alloc(4); b.writeUInt32BE(n); return b; }, le = n => { const b = B.alloc(4); b.writeUInt32LE(n); return b; };
const JPG = B.concat([B.from([0xff, 0xd8, 0xff, 0xe0]), B.alloc(300, 7)]), PNG = B.concat([B.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), B.alloc(60, 1)]);
const synch = n => B.from([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);
const sound = B.alloc(400, 0xaa);
const same = async (blob, want, type) => { assert.ok(blob, 'has a cover'); assert.equal(blob.type, type); assert.deepEqual(B.from(await blob.arrayBuffer()), want); };

const frame = (v, id, data, flags = [0, 0]) => v === 2 ? B.concat([B.from(id), be(data.length).subarray(1), data]) : B.concat([B.from(id), v === 4 ? synch(data.length) : be(data.length), B.from(flags), data]);
const id3 = (v, frames, flags = 0) => { const b = B.concat([...frames, B.alloc(20)]); return B.concat([B.from('ID3'), B.from([v, 0, flags]), synch(b.length), b]); };
const latin = s => B.concat([B.from([0]), B.from(s, 'latin1')]), utf8 = s => B.concat([B.from([3]), B.from(s)]), utf16 = s => B.concat([B.from([1, 0xff, 0xfe]), B.from(s, 'utf16le')]);
const apic = (kind, data) => B.concat([latin('image/jpeg'), B.from([0, kind]), B.from('desc\0'), data]);

test('MP3, ID3 v2.3', async () => {
  const t = await read(id3(3, [frame(3, 'TIT2', utf16('Café 東京')), frame(3, 'TPE1', latin('Björk')), frame(3, 'TALB', latin('Album')), frame(3, 'TRCK', latin('3/12')), frame(3, 'TPOS', latin('2/2')), frame(3, 'TYER', latin('1987')), frame(3, 'TCON', latin('(17)Rock')), frame(3, 'APIC', apic(4, PNG)), frame(3, 'APIC', apic(3, JPG))]), sound);
  await same(t.cover, JPG, 'image/jpeg'); delete t.cover; // the front cover wins
  assert.deepEqual(t, { title: 'Café 東京', artist: 'Björk', album: 'Album', track: 3, disc: 2, year: 1987, genre: 'Rock' });
});
test('MP3, ID3 v2.4 and v2.2', async () => {
  let t = await read(id3(4, [frame(4, 'TIT2', utf8('Ünïcode')), frame(4, 'TPE2', utf8('Band')), frame(4, 'TDRC', utf8('2021-05-01')), frame(4, 'APIC', apic(3, JPG))]), sound);
  assert.deepEqual([t.title, t.albumArtist, t.year], ['Ünïcode', 'Band', 2021]); await same(t.cover, JPG, 'image/jpeg');
  t = await read(id3(2, [frame(2, 'TT2', latin('Old')), frame(2, 'TP1', latin('Timer')), frame(2, 'PIC', B.concat([B.from([0]), B.from('PNG'), B.from([3, 0]), PNG]))]), sound);
  assert.deepEqual([t.title, t.artist], ['Old', 'Timer']); await same(t.cover, PNG, 'image/png');
});
test('MP3 with v2.4 sizes written the v2.3 way', async () => {
  const wrong = B.concat([B.from('APIC'), be(apic(3, JPG).length), B.from([0, 0]), apic(3, JPG)]);
  const t = await read(id3(4, [wrong, frame(4, 'TIT2', utf8('After'))]), sound);
  assert.equal(t.title, 'After'); await same(t.cover, JPG, 'image/jpeg');
});
test('MP3 with unsynchronised labels', async () => {
  const body = frame(3, 'APIC', apic(3, JPG)), safe = []; for (let i = 0; i < body.length; i++) { safe.push(body[i]); if (body[i] === 0xff) safe.push(0); }
  const t = await read(id3(3, [B.from(safe)], 0x80), sound); await same(t.cover, JPG, 'image/jpeg');
});
test('MP3, ID3 v1 only', async () => {
  const b = B.alloc(128); b.write('TAG'); b.write('Tiny', 3); b.write('Artist', 33); b.write('Record', 63); b.write('1979', 93); b[126] = 9;
  assert.deepEqual(await read(sound, b), { title: 'Tiny', artist: 'Artist', album: 'Record', year: 1979, track: 9 });
});

const comments = list => B.concat([le(4), B.from('test'), le(list.length), ...list.flatMap(s => [le(B.byteLength(s)), B.from(s)])]);
const block = (kind, data, last) => B.concat([B.from([kind | (last ? 128 : 0)]), be(data.length).subarray(1), data]);
const picture = (kind, data) => B.concat([be(kind), be(10), B.from('image/jpeg'), be(0), B.alloc(16), be(data.length), data]);
const LIST = ['TITLE=Song', 'artist=Someone', 'ALBUM=Record', 'ALBUMARTIST=Various', 'TRACKNUMBER=07', 'DATE=1999-01-02', 'GENRE=Synthwave'];
const WANT = { title: 'Song', artist: 'Someone', album: 'Record', albumArtist: 'Various', track: 7, year: 1999, genre: 'Synthwave' };
test('FLAC', async () => {
  const flac = [B.from('fLaC'), block(0, B.alloc(34)), block(4, comments(LIST)), block(6, picture(3, JPG)), block(1, B.alloc(50), true), sound];
  for (const lead of [[], [id3(3, [])]]) { const t = await read(...lead, ...flac); await same(t.cover, JPG, 'image/jpeg'); delete t.cover; assert.deepEqual(t, WANT); }
});
function ogg(packets) { // splits long packets over pages, as real files do
  const lacing = [], data = B.concat(packets); for (const p of packets) { let n = p.length; for (; n >= 255; n -= 255) lacing.push(255); lacing.push(n); }
  const pages = []; let at = 0;
  for (let i = 0; i < lacing.length; i += 200) { const l = lacing.slice(i, i + 200), n = l.reduce((a, b) => a + b, 0), h = B.alloc(27); h.write('OggS'); h[26] = l.length; pages.push(h, B.from(l), data.subarray(at, at + n)); at += n; }
  return B.concat(pages);
}
test('Ogg Vorbis and Opus, with a cover over many pages', async () => {
  const big = B.concat([JPG, B.alloc(90000, 5)]), all = comments([...LIST, 'METADATA_BLOCK_PICTURE=' + picture(3, big).toString('base64')]);
  for (const file of [ogg([B.from('\x01vorbis....'), B.concat([B.from('\x03vorbis'), all]), sound]), ogg([B.from('OpusHead....'), B.concat([B.from('OpusTags'), all]), sound])]) {
    const t = await read(file); await same(t.cover, big, 'image/jpeg'); delete t.cover; assert.deepEqual(t, WANT);
  }
});
const atom = (name, ...parts) => { const d = B.concat(parts); return B.concat([be(d.length + 8), B.from(name, 'latin1'), d]); };
test('M4A, with the labels at the end', async () => {
  const data = (kind, d) => atom('data', be(kind), be(0), d), ilst = atom('ilst', atom('\xa9nam', data(1, B.from('Söng'))), atom('\xa9ART', data(1, B.from('Someone'))), atom('\xa9alb', data(1, B.from('Record'))), atom('trkn', data(0, B.from([0, 0, 0, 5, 0, 9, 0, 0]))), atom('covr', data(13, JPG)));
  const t = await read(atom('ftyp', B.from('M4A ')), atom('mdat', sound), atom('moov', atom('mvhd', B.alloc(20)), atom('udta', atom('meta', be(0), atom('hdlr', B.alloc(8)), ilst))));
  await same(t.cover, JPG, 'image/jpeg'); delete t.cover; assert.deepEqual(t, { title: 'Söng', artist: 'Someone', album: 'Record', track: 5 });
});
test('WAV', async () => {
  const chunk = (n, d) => B.concat([B.from(n), le(d.length), d, B.alloc(d.length & 1)]), list = chunk('LIST', B.concat([B.from('INFO'), chunk('INAM', B.from('Tone\0')), chunk('IART', B.from('Me\0'))]));
  assert.deepEqual(await read(B.from('RIFF'), le(0), B.from('WAVE'), chunk('fmt ', B.alloc(16)), chunk('data', sound), list), { title: 'Tone', artist: 'Me' });
});
test('damaged, empty and unlabelled files never cause an error', async () => {
  assert.deepEqual(await read(), {}); assert.deepEqual(await read(sound), {});
  const good = [id3(3, [frame(3, 'TIT2', latin('A')), frame(3, 'APIC', apic(3, JPG))]), B.concat([B.from('fLaC'), block(4, comments(LIST)), block(6, picture(3, JPG), true)]), ogg([B.from('OpusHead....'), B.concat([B.from('OpusTags'), comments(LIST)])]), atom('ftyp', B.from('M4A ')), B.concat([B.from('RIFF'), le(0), B.from('WAVELIST'), le(0xffffffff), B.from('INFO')])];
  let seed = 7; const rnd = n => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  for (const g of good) for (let i = 0; i < 300; i++) { const b = B.from(g.subarray(0, 1 + rnd(g.length))); for (let k = 0; k < 4; k++) b[rnd(b.length)] = rnd(256); assert.equal(typeof await read(b), 'object'); }
  assert.equal((await read(id3(3, [frame(3, 'APIC', apic(3, B.from('<svg onload=alert(1)></svg> not a picture')))]), sound)).cover, undefined);
});
