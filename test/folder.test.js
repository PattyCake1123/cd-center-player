// SPDX-License-Identifier: GPL-3.0-or-later
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { openFolder } = require('../desktop/folder.js');
const cd = (id, title, songs) => ({ id, title, artist: 'Me', colors: ['#ff71ce', '#01cdfe'], songs: songs.map(t => ({ title: t, secs: 3, ext: 'mp3' })) });
async function put(shelf, c) { const job = await shelf.begin(c); c.songs.forEach((s, i) => fs.writeFileSync(job.songPath(i), s.title)); await job.finish(); }

test('the music folder', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cdshelf-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const gone = [], shelf = openFolder(root, async d => { gone.push(path.basename(d)); fs.rmSync(d, { recursive: true }); });
  await put(shelf, cd('a', 'One: 1/2', ['x', 'y'])); await put(shelf, cd('b', 'CON', ['z']));
  assert.deepEqual(fs.readdirSync(root).sort(), ['Me - One 1 2', 'Me - _CON']);
  assert.equal(String((await shelf.song('a', 1)).data), 'y'); assert.equal(await shelf.song('a', 9), null);
  await t.test('replacing a CD keeps extra files people put beside it', async () => {
    fs.writeFileSync(path.join(root, 'Me - One 1 2', 'notes.txt'), 'mine'); await put(shelf, cd('a', 'Renamed', ['x']));
    assert.deepEqual(fs.readdirSync(path.join(root, 'Me - Renamed')).sort(), ['01 x.mp3', 'cdcenter.json', 'notes.txt']); assert.equal(shelf.list().length, 2);
  });
  await t.test('a CD that didn’t finish is cleared up', async () => { await shelf.begin(cd('c', 'Half', ['q'])); await shelf.tidy(); assert.equal(shelf.list().length, 2); assert.ok(!fs.readdirSync(root).some(n => n.startsWith('.'))); });
  await t.test('files outside a CD’s folder are never opened', () => {
    fs.mkdirSync(path.join(root, 'evil')); fs.writeFileSync(path.join(root, 'evil', 'cdcenter.json'), JSON.stringify({ format: 'cdcenter-cd', id: 'e', songs: [{ file: '../../secret.mp3' }, { file: 'C:x.mp3' }] })); assert.equal(shelf.list().length, 2);
  });
  await t.test('damaged mixtapes are kept, not overwritten', () => { fs.writeFileSync(path.join(root, 'mixtapes.json'), '{oops'); assert.deepEqual(shelf.mixtapes(), []); assert.ok(fs.readdirSync(root).some(n => n.startsWith('mixtapes damaged'))); });
  await shelf.remove('b'); assert.deepEqual(gone, ['Me - _CON']);
});
