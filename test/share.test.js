// SPDX-License-Identifier: GPL-3.0-or-later
const test = require('node:test'), assert = require('node:assert/strict'), zlib = require('node:zlib');
const load = require('./load.js'), box = load(['share.js']), { CDShare: share } = box;
const plain = v => JSON.parse(JSON.stringify(v));
const cds = [{ title: 'Neon <b>Nights</b>', artist: 'Björk & 東京', year: 1987, explicit: true, colors: ['#ff71ce', '#01cdfe'], cover: null, songs: [{ title: 'One' }, { title: 'Two' }] }, { title: 'B', artist: 'C', year: null, colors: ['#ffffff', '#000000'], songs: [{ title: 'X' }] }];
const friendly = p => assert.rejects(p, e => e.friendly === true);
const code = v => zlib.deflateRawSync(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

test('a link holds the whole list, and nothing but the list', async () => {
  const link = await share.visitLink('Sam', cds); assert.match(link, /^https:\/\/me\.example\/player\/#\/visit\/[\w-]+$/);
  const s = plain(await share.unpack(link.split('/').pop()));
  assert.equal(s.name, 'Sam'); assert.ok(Math.abs(Date.now() - s.updated) < 5000);
  assert.deepEqual(s.cds[0], { title: cds[0].title, artist: cds[0].artist, year: 1987, explicit: true, songs: [], count: 2, colors: null, cover: null });
  assert.equal(share.key(s.cds[0]), share.key(cds[0]));
});
test('100 CDs still fit in a reasonable link', async () => {
  const many = Array.from({ length: 100 }, (_, i) => ({ title: `Album number ${i * 7919 % 1000}`, artist: `Artist ${i * 31 % 97}`, songs: Array(10).fill({ title: 'x' }) }));
  assert.ok((await share.visitLink('Sam', many)).length < 4000);
});
test('the installed apps make links to the web player', async () => {
  const app = load(['share.js'], { origin: 'app://cdcenter', pathname: '/index.html' }); app.CDApp = {};
  assert.match(await app.CDShare.visitLink('Sam', cds), /^https:\/\/.+\/#\/visit\//);
});
test('a file keeps song names, and reads back the same', async () => {
  const s = plain(share.read(await (await share.file('Sam', cds)).text()));
  assert.deepEqual(s.cds[0].songs, ['One', 'Two']); assert.deepEqual(s.cds[0].colors, cds[0].colors); assert.equal(s.cds.length, 2);
});
test('damaged and hostile shelves are refused or cleaned', async () => {
  for (const bad of ['', 'null', '[]', '{}', '{"format":"cdcenter-shelf"}', 'x'.repeat(50)]) assert.throws(() => share.read(bad), e => e.friendly);
  assert.throws(() => share.read(JSON.stringify({ format: 'cdcenter-shelf', version: 2, cds: [] })), /newer version/);
  const s = plain(share.read(JSON.stringify({ format: 'cdcenter-shelf', version: 1, name: { a: 1 }, updated: 1e99, cds: [null, 5, { title: ['x'], artist: 'y'.repeat(900), year: '19x', colors: ['red;background:url(//evil)', '#fff'], cover: 'https://evil.example/track.png', songs: [{}, 'ok'] }, { cover: 'data:image/svg+xml;base64,AAAA' }, { cover: 'data:image/jpeg;base64,AAAA" onerror="x' }, { cover: 'data:image/jpeg;base64,AAAA' }] })));
  assert.equal(s.name, 'A friend'); assert.ok(s.updated <= Date.now()); assert.equal(s.cds.length, 4);
  assert.deepEqual([s.cds[0].title, s.cds[0].artist.length, s.cds[0].year, s.cds[0].colors, s.cds[0].songs], ['Untitled CD', 200, null, null, ['Untitled', 'ok']]);
  assert.deepEqual(s.cds.map(c => c.cover), [null, null, null, 'data:image/jpeg;base64,AAAA']);
  assert.equal(share.read(JSON.stringify({ format: 'cdcenter-shelf', cds: Array(9000).fill({}) })).cds.length, 2000);
});
test('damaged links, and tiny links that unpack into something huge, are refused', async () => {
  const good = (await share.visitLink('Sam', cds)).split('/').pop();
  for (const bad of ['', '!!!', good.slice(0, -8), code('{}'), code([1, 'a', 0]), code('[1,"a",0,[' + ' '.repeat(3e7) + ']]')]) await friendly(share.unpack(bad));
  await assert.rejects(share.unpack(code([2, 'a', 0, []])), /newer version/);
});
test('what a friend sends is turned into the right page', () => {
  const at = u => '#/at/' + encodeURIComponent(u);
  assert.equal(share.route('look! https://x.example/p/#/visit/abc-_1 '), '#/visit/abc-_1');
  assert.equal(share.route('https://x.example/p/#/at/https%3A%2F%2Fa.example%2Fshelf.json'), at('https://a.example/shelf.json'));
  assert.equal(share.route('sam.github.io/shelf.json'), at('https://sam.github.io/shelf.json'));
  assert.equal(share.route('https://github.com/sam/cds/blob/main/shelf.json'), at('https://raw.githubusercontent.com/sam/cds/main/shelf.json'));
  for (const bad of ['', 'hello', 'hello there.friend', 'http://a.example/shelf.json', 'javascript:alert(1)', 'javascript://a.example/%0aalert(1)', 'file:///c:/x.json']) assert.equal(share.route(bad), null, bad);
});
test('only https shelves are fetched, without cookies', async () => {
  let asked; box.fetchFake = async (u, o) => { asked = [u, o.credentials, o.referrerPolicy]; return new Response(await (await share.file('Sam', cds)).text()); };
  assert.equal((await share.get('https://a.example/shelf.json')).name, 'Sam'); assert.deepEqual(asked, ['https://a.example/shelf.json', 'omit', 'no-referrer']);
  asked = null; await friendly(share.get('http://a.example/shelf.json')); assert.equal(asked, null);
  box.fetchFake = async () => new Response('<html>', { status: 404 }); await friendly(share.get('https://a.example/x'));
  box.fetchFake = async () => new Response('<html>not a shelf'); await friendly(share.get('https://a.example/x'));
});
test('the same CD is recognised however it was typed', () => {
  assert.equal(share.key({ title: 'OK Computer!', artist: 'Radiohead' }), share.key({ title: 'Ok  computer', artist: 'RADIOHEAD' }));
  assert.notEqual(share.key({ title: 'a', artist: 'bc' }), share.key({ title: 'ab', artist: 'c' }));
  assert.notEqual(share.key({ title: '東京', artist: 'x' }), share.key({ title: '大阪', artist: 'x' }));
});
