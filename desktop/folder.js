/* SPDX-License-Identifier: GPL-3.0-or-later
   The music folder: one ordinary folder per CD, so people can see and copy their music.
     CD Center/
       Artist - Title/  cdcenter.json, cover.jpg, 01 Song.mp3 …   (same files as a saved CD)
       mixtapes.json
   Only file names found inside a CD's own folder are ever used, never paths from outside. */
const fs = require('node:fs'), fsp = fs.promises, path = require('node:path'), crypto = require('node:crypto');

const AUDIO = ['mp3', 'm4a', 'mp4', 'aac', 'ogg', 'oga', 'opus', 'wav', 'flac', 'webm'];
const IMAGE = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const HEX = /^#[0-9a-f]{6}$/i;
const extOf = n => path.extname(String(n || '')).slice(1).toLowerCase();
const plain = n => typeof n === 'string' && n && n === path.win32.basename(n) && !n.includes(':') && n !== '.' && n !== '..';
const text = (v, d, max = 200) => (typeof v === 'string' || typeof v === 'number') && String(v).trim() ? String(v).trim().slice(0, max) : d;
function cleanName(s, max) {
  const n = String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).replace(/^[. ]+|[. ]+$/g, '') || 'Untitled';
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n) ? '_' + n : n; // names Windows keeps for itself
}
const wait = ms => new Promise(r => setTimeout(r, ms));
async function move(a, b) { // virus scanners can hold a new file for a moment
  for (let i = 0; ; i++) try { return await fsp.rename(a, b); } catch (e) { if (i > 7 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; await wait(150 * (i + 1)); }
}

function openFolder(root, trash) {
  const where = new Map(); // CD id -> { dir, info }
  const mixFile = path.join(root, 'mixtapes.json');
  fs.mkdirSync(root, { recursive: true });

  function readInfo(dir) { // null unless it's a CD folder; nothing in the file is trusted
    let j; try { j = JSON.parse(fs.readFileSync(path.join(dir, 'cdcenter.json'), 'utf8')); } catch { return null; }
    if (j?.format !== 'cdcenter-cd' || !Array.isArray(j.songs)) return null;
    const songs = j.songs.slice(0, 500).filter(s => plain(s?.file) && AUDIO.includes(extOf(s.file)))
      .map(s => ({ file: s.file, title: text(s.title, 'Untitled'), secs: Math.max(0, +s.seconds || 0), ext: extOf(s.file) }));
    if (!songs.length) return null;
    return {
      id: text(j.id, 'cd-' + path.basename(dir), 80), title: text(j.title, 'Untitled CD'), artist: text(j.artist, 'Unknown artist'),
      genre: text(j.genre, '', 60), year: +j.year || null, explicit: j.explicit === true, added: +j.added || 0,
      colors: Array.isArray(j.colors) && j.colors.length === 2 && j.colors.every(c => HEX.test(c)) ? j.colors : ['#ff71ce', '#01cdfe'],
      cover: plain(j.cover) && IMAGE[extOf(j.cover)] ? j.cover : null, songs
    };
  }
  const folders = () => fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
  function scan() {
    where.clear();
    for (const name of folders()) {
      if (name.startsWith('.')) continue;
      const dir = path.join(root, name), info = readInfo(dir);
      if (info && !where.has(info.id)) where.set(info.id, { dir, info });
    }
  }

  // Leftovers from being closed halfway through an add
  async function tidy() {
    scan();
    for (const name of folders()) {
      const dir = path.join(root, name);
      if (/^\.adding-[0-9a-f-]{36}$/.test(name)) await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
      else if (/^\.old-[0-9a-f-]{36}$/.test(name)) {
        const info = readInfo(dir);
        if (info && !where.has(info.id)) await move(dir, freeDir(info)).catch(() => {}); // the new copy never landed: keep the old one
        else if (info) await clearOld(dir, info, where.get(info.id).dir).catch(() => {});
      }
    }
    scan();
  }
  function freeDir(cd) {
    const base = `${cleanName(cd.artist, 60)} - ${cleanName(cd.title, 60)}`;
    for (let n = 1; ; n++) { const dir = path.join(root, n === 1 ? base : `${base} (${n})`); if (!fs.existsSync(dir)) return dir; }
  }
  // Deletes a replaced CD's own files. Anything else someone kept in that folder moves to the new one.
  async function clearOld(dir, info, to) {
    for (const f of ['cdcenter.json', info.cover, ...info.songs.map(s => s.file)]) if (f) await fsp.rm(path.join(dir, f), { force: true });
    for (const f of await fsp.readdir(dir)) { let t = path.join(to, f); if (fs.existsSync(t)) t = path.join(to, crypto.randomUUID().slice(0, 8) + ' ' + f); await move(path.join(dir, f), t); }
    await fsp.rmdir(dir);
  }

  const api = {
    root, tidy,
    list() {
      scan();
      return [...where.values()].map(({ dir, info }) => {
        const size = f => { try { return fs.statSync(path.join(dir, f)).size; } catch { return 0; } };
        let cover = null;
        if (info.cover) try { if (size(info.cover) < 20e6) cover = { type: IMAGE[extOf(info.cover)], data: fs.readFileSync(path.join(dir, info.cover)) }; } catch { /* shows the standard cover */ }
        return { ...info, added: info.added || fs.statSync(dir).birthtimeMs, cover, bytes: info.songs.reduce((n, s) => n + size(s.file), 0), songs: info.songs.map(({ file, ...s }) => s) };
      });
    },
    async song(id, idx) {
      const x = where.get(id), s = x?.info.songs[idx]; if (!s) return null;
      try { return { data: await fsp.readFile(path.join(x.dir, s.file)), ext: s.ext }; } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    },
    // Adding a CD: files go to a hidden temporary folder, which only becomes the CD once everything is there.
    async begin(cd) {
      const tmp = path.join(root, '.adding-' + crypto.randomUUID());
      await fsp.mkdir(tmp);
      const songs = cd.songs.slice(0, 500).map((s, i) => {
        const ext = AUDIO.includes(s.ext) ? s.ext : 'mp3';
        return { file: `${String(i + 1).padStart(2, '0')} ${cleanName(s.title, 80)}.${ext}`, title: s.title, seconds: Math.round(s.secs || 0) };
      });
      let cover = null;
      return {
        songPath: i => path.join(tmp, songs[i].file),
        async cover(type, data) { const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[type]; if (!ext) return; cover = 'cover.' + ext; await fsp.writeFile(path.join(tmp, cover), data); },
        abort: () => fsp.rm(tmp, { recursive: true, force: true, maxRetries: 3 }).catch(() => {}),
        async finish() {
          for (const s of songs) if (!fs.existsSync(path.join(tmp, s.file))) throw new Error('Missing song: ' + s.file);
          await fsp.writeFile(path.join(tmp, 'cdcenter.json'), JSON.stringify({ format: 'cdcenter-cd', version: 1, id: cd.id, title: cd.title, artist: cd.artist, genre: cd.genre || '', year: cd.year || null, colors: cd.colors, explicit: !!cd.explicit, added: cd.added || Date.now(), cover, songs }, null, 2));
          scan();
          const old = where.get(cd.id); let aside = null;
          if (old) { aside = path.join(root, '.old-' + crypto.randomUUID()); await move(old.dir, aside); }
          const dir = freeDir(cd);
          try { await move(tmp, dir); } catch (e) { if (aside) await move(aside, old.dir); throw e; }
          if (aside) await clearOld(aside, old.info, dir).catch(() => {}); // tidy() finishes the job next time
          scan();
        }
      };
    },
    async remove(id) { scan(); const x = where.get(id); if (!x) return; await trash(x.dir); where.delete(id); },
    mixtapes() {
      let raw; try { raw = fs.readFileSync(mixFile, 'utf8'); } catch { return []; }
      try { const m = JSON.parse(raw); if (Array.isArray(m)) return m.filter(x => typeof x?.id === 'string' && typeof x.name === 'string' && Array.isArray(x.songs)); } catch { /* damaged */ }
      fs.renameSync(mixFile, path.join(root, `mixtapes damaged ${Date.now()}.json`)); // kept, not overwritten
      return [];
    },
    saveMixtapes(list) { const tmp = mixFile + '.new'; fs.writeFileSync(tmp, JSON.stringify(list, null, 2)); fs.renameSync(tmp, mixFile); }
  };
  return api;
}
module.exports = { openFolder };
