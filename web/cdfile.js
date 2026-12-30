/* SPDX-License-Identifier: GPL-3.0-or-later
   The one-file CD, and the shelf saved on this device.

   A CD file is an ordinary .zip, so it can also be unzipped and the songs used anywhere:
     cdcenter.json          title, artist, song names and lengths, colors
     cover.jpg              the cover (if there is one)
     01 Song name.mp3 …     the songs, exactly as they were added

   CD object used everywhere here:
     { id, title, artist, genre, year, colors:[a,b], explicit, cover: Blob|null,
       songs: [{ title, secs, blob, ext }] } */
(() => {
  const FORMAT = 'cdcenter-cd';
  const HEX = /^#[0-9a-f]{6}$/i;
  const AUDIO = { mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', webm: 'audio/webm' };
  const IMAGE = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
  const extOf = name => (/\.([a-z0-9]{1,5})$/i.exec(name || '')?.[1] || '').toLowerCase();
  const baseOf = name => String(name).split(/[\\/]/).pop();
  const dirOf = name => String(name).slice(0, -baseOf(name).length);
  const isAudio = name => extOf(name) in AUDIO, isImage = name => extOf(name) in IMAGE;
  // The picture most likely to be the cover: one called cover, front or folder, else the first
  const bestImage = names => names.find(n => /^(cover|front|folder|album)\b/i.test(baseOf(n))) || names[0] || null;
  const cleanName = (s, max = 80) => (String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '').slice(0, max).trim()) || 'Untitled';
  const text = (v, d, max = 200) => (typeof v === 'string' || typeof v === 'number') && String(v).trim() ? String(v).trim().slice(0, max) : d;
  const fail = msg => Object.assign(new Error(msg), { friendly: true });

  // ---------- zip: writing (songs are already compressed, so they're stored as they are) ----------
  const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

  async function zip(files) { // [{ name, blob }]
    const enc = new TextEncoder(), parts = [], dir = [];
    const now = new Date();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    let at = 0;
    for (const f of files) {
      const name = enc.encode(f.name), size = f.blob.size;
      const crc = crc32(new Uint8Array(await f.blob.arrayBuffer())); // one song in memory at a time
      const common = v => { // the fields both headers share, starting at "version needed"
        v.setUint16(0, 20, true); v.setUint16(2, 0x0800, true); /* names are UTF-8 */ v.setUint16(4, 0, true);
        v.setUint16(6, time, true); v.setUint16(8, date, true); v.setUint32(10, crc, true);
        v.setUint32(14, size, true); v.setUint32(18, size, true); v.setUint16(22, name.length, true);
      };
      const local = new Uint8Array(30), lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true); common(new DataView(local.buffer, 4));
      const cen = new Uint8Array(46), cv = new DataView(cen.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); common(new DataView(cen.buffer, 6)); cv.setUint32(42, at, true);
      parts.push(local, name, f.blob); dir.push(cen, name);
      at += 30 + name.length + size;
    }
    if (at > 0xfffffffe) throw fail('This CD is too big for one file (4 GB is the most).');
    const dirSize = dir.reduce((n, p) => n + p.length, 0);
    const end = new Uint8Array(22), ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, dirSize, true); ev.setUint32(16, at, true);
    return new Blob([...parts, ...dir, end], { type: 'application/zip' });
  }

  // ---------- zip: reading (only the list is read up front; songs are cut out of the file as needed) ----------
  async function unzip(file) {
    const bad = () => fail('That file is damaged or isn’t a CD file. Try downloading it again.');
    const tailAt = Math.max(0, file.size - 65557);
    const tail = new DataView(await file.slice(tailAt).arrayBuffer());
    let e = tail.byteLength - 22;
    while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw bad();
    const count = tail.getUint16(e + 10, true), size = tail.getUint32(e + 12, true), start = tail.getUint32(e + 16, true);
    if (start + size > file.size || count > 2000) throw bad();
    const d = new DataView(await file.slice(start, start + size).arrayBuffer());
    const out = new Map();
    for (let i = 0, p = 0; i < count; i++) {
      if (p + 46 > d.byteLength || d.getUint32(p, true) !== 0x02014b50) throw bad();
      const flags = d.getUint16(p + 8, true), method = d.getUint16(p + 10, true), packed = d.getUint32(p + 20, true), at = d.getUint32(p + 42, true);
      const nameLen = d.getUint16(p + 28, true);
      if (p + 46 + nameLen > d.byteLength) throw bad();
      const name = new TextDecoder().decode(new Uint8Array(d.buffer, p + 46, nameLen));
      p += 46 + nameLen + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
      if (name.endsWith('/') || name.startsWith('__MACOSX/') || baseOf(name).startsWith('.')) continue;
      out.set(name, async type => {
        if (flags & 1) throw fail('That zip file has a password. Unzip it first, then add the songs.');
        const h = new DataView(await file.slice(at, at + 30).arrayBuffer());
        if (h.byteLength < 30 || h.getUint32(0, true) !== 0x04034b50) throw bad();
        const from = at + 30 + h.getUint16(26, true) + h.getUint16(28, true);
        if (from + packed > file.size) throw bad();
        const raw = file.slice(from, from + packed, type);
        if (method === 0) return raw;
        if (method !== 8 || typeof DecompressionStream === 'undefined') throw fail('This zip can’t be opened here. Unzip it first, then add the songs.');
        const u = await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
        return u.slice(0, u.size, type);
      });
    }
    return out;
  }

  // ---------- CD ↔ file ----------
  async function makeCd(cd) {
    const files = [], songs = [];
    cd.songs.forEach((s, i) => {
      const file = `${String(i + 1).padStart(2, '0')} ${cleanName(s.title)}.${s.ext || 'mp3'}`;
      files.push({ name: file, blob: s.blob }); songs.push({ file, title: s.title, seconds: Math.round(s.secs || 0) });
    });
    let coverName = null;
    if (cd.cover) {
      coverName = 'cover.' + ({ 'image/png': 'png', 'image/webp': 'webp' }[cd.cover.type] || 'jpg');
      files.unshift({ name: coverName, blob: cd.cover });
    }
    const info = { format: FORMAT, version: 1, id: cd.id, title: cd.title, artist: cd.artist, genre: cd.genre || '', year: cd.year || null, colors: cd.colors, explicit: !!cd.explicit, cover: coverName, songs };
    files.unshift({ name: 'cdcenter.json', blob: new Blob([JSON.stringify(info, null, 2)], { type: 'application/json' }) });
    return zip(files);
  }
  const fileName = cd => `${cleanName(cd.artist, 60)} - ${cleanName(cd.title, 60)}.zip`;

  // Returns { cd } for a file made by this player, or { loose: [{ name, dir, blob, art }] } for any other zip
  // with songs in it, like an album bought elsewhere. art is a picture found beside the songs.
  // Nothing in the file is trusted: every value is checked and trimmed here, and escaped when shown.
  async function readZip(file) {
    const entries = await unzip(file);
    const infoKey = [...entries.keys()].find(n => baseOf(n) === 'cdcenter.json');
    if (!infoKey) {
      const all = [...entries.keys()], names = all.filter(isAudio), art = new Map();
      if (!names.length) throw fail('There are no songs in that zip file.');
      for (const dir of new Set(names.map(dirOf))) {
        const near = all.filter(isImage), pick = bestImage(near.filter(n => dirOf(n) === dir)) || bestImage(near);
        art.set(dir, pick ? await entries.get(pick)(IMAGE[extOf(pick)]) : null);
      }
      const loose = [];
      for (const n of names) loose.push({ name: baseOf(n), dir: file.name + '/' + dirOf(n), blob: await entries.get(n)(AUDIO[extOf(n)]), art: art.get(dirOf(n)) });
      return { loose };
    }
    const dir = infoKey.slice(0, -'cdcenter.json'.length); // someone may have zipped the folder again
    let info; try { info = JSON.parse(await (await entries.get(infoKey)('application/json')).text()); } catch (e) { if (e.friendly) throw e; }
    if (info?.format !== FORMAT || !Array.isArray(info.songs) || !info.songs.length) throw fail('That CD file is damaged. Try downloading it again.');
    if (info.version > 1) throw fail('That CD file needs a newer version of the player. Reload the player and try again.');
    const songs = [];
    for (const s of info.songs.slice(0, 500)) {
      const get = entries.get(dir + s?.file), ext = extOf(s?.file);
      if (!get || !(ext in AUDIO)) throw fail('A song is missing from that CD file. Try downloading it again.');
      songs.push({ title: text(s.title, 'Untitled'), secs: Math.max(0, +s.seconds || 0), ext, blob: await get(AUDIO[ext]) });
    }
    const imgType = IMAGE[extOf(info.cover)], getCover = imgType && entries.get(dir + info.cover);
    return { cd: {
      id: text(info.id, 'cd-' + crypto.randomUUID(), 80), title: text(info.title, 'Untitled CD'), artist: text(info.artist, 'Unknown artist'),
      genre: text(info.genre, '', 60), year: +info.year || null, explicit: info.explicit === true,
      colors: Array.isArray(info.colors) && info.colors.length === 2 && info.colors.every(c => HEX.test(c)) ? info.colors : ['#ff71ce', '#01cdfe'],
      cover: getCover ? await getCover(imgType) : null, songs
    } };
  }

  // ---------- the shelf saved on this device (IndexedDB) ----------
  // cds: everything but the sound; songs: one sound file each; mixtapes: lists of { cdId, idx };
  // friends: shared shelves you've kept (see share.js)
  let opening = null;
  function open() {
    return opening ||= new Promise((res, rej) => {
      const r = indexedDB.open('cdc-player', 2);
      r.onupgradeneeded = () => {
        const have = r.result.objectStoreNames, add = (name, keyPath) => { if (!have.contains(name)) r.result.createObjectStore(name, { keyPath }); };
        add('cds', 'id'); add('songs', ['cdId', 'idx']); add('mixtapes', 'id'); add('friends', 'id');
      };
      r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = null; }; r.result.onclose = () => { opening = null; }; res(r.result); };
      r.onerror = () => { opening = null; rej(r.error); };
    });
  }
  // Runs one all-or-nothing change; resolves only once it's really saved.
  async function tx(stores, mode, fn) {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction(stores, mode); let req;
      t.oncomplete = () => res(req?.result);
      t.onabort = t.onerror = () => rej(t.error?.name === 'QuotaExceededError' ? fail('This device is out of space. Remove a CD or free up some storage, then try again.') : t.error || new Error('Could not save'));
      req = fn(...stores.map(s => t.objectStore(s)));
    });
  }
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('cdc-player');
  const songRange = id => IDBKeyRange.bound([id, 0], [id, Infinity]);

  const shelf = {
    cds: () => tx(['cds'], 'readonly', s => s.getAll()),
    mixtapes: () => tx(['mixtapes'], 'readonly', s => s.getAll()),
    song: (cdId, idx) => tx(['songs'], 'readonly', s => s.get([cdId, idx])).then(r => r?.blob || null),
    async put(cd) { // adds a CD, or replaces it if it's already there
      const row = { ...cd, added: cd.added || Date.now(), bytes: cd.songs.reduce((n, s) => n + s.blob.size, cd.cover?.size || 0), songs: cd.songs.map(({ blob, ...s }) => s) };
      await tx(['cds', 'songs'], 'readwrite', (cds, songs) => {
        songs.delete(songRange(cd.id));
        cd.songs.forEach((s, idx) => songs.put({ cdId: cd.id, idx, blob: s.blob }));
        cds.put(row);
      });
      channel?.postMessage('changed');
      return row;
    },
    async remove(id) { await tx(['cds', 'songs'], 'readwrite', (cds, songs) => { cds.delete(id); songs.delete(songRange(id)); }); channel?.postMessage('changed'); },
    async full(id) { // a CD with its songs, for saving a copy
      const row = (await shelf.cds()).find(c => c.id === id); if (!row) return null;
      return { ...row, songs: await Promise.all(row.songs.map(async (s, i) => ({ ...s, blob: await shelf.song(id, i) }))) };
    },
    putMix: m => tx(['mixtapes'], 'readwrite', s => { s.put(m); }),
    removeMix: id => tx(['mixtapes'], 'readwrite', s => { s.delete(id); }),
    friends: () => tx(['friends'], 'readonly', s => s.getAll()),
    putFriend: f => tx(['friends'], 'readwrite', s => { s.put(f); }),
    removeFriend: id => tx(['friends'], 'readwrite', s => { s.delete(id); }),
    onChange(fn) { if (channel) channel.onmessage = fn; } // the player is open in another tab and changed the shelf
  };

  // In the installed players the CDs and mixtapes are in a real folder instead (see desktop/folder.js and android/).
  // Friends' shelves stay in the page's own storage everywhere.
  const app = window.CDApp;
  if (app) Object.assign(shelf, {
    cds: async () => (await app.cds()).map(c => ({ ...c, cover: c.cover ? new Blob([c.cover.data], { type: c.cover.type }) : null })),
    mixtapes: () => app.mixtapes(),
    async song(cdId, idx) {
      const s = await app.song(cdId, idx);
      return s ? new Blob([s.data], { type: AUDIO[s.ext] }) : null;
    },
    async put(cd) {
      const job = await app.begin({ ...cd, cover: null, songs: cd.songs.map(({ title, secs, ext }) => ({ title, secs, ext })) });
      try {
        for (const [i, s] of cd.songs.entries()) await app.write(job, i, await s.blob.arrayBuffer()); // one song in memory at a time
        if (cd.cover) await app.cover(job, cd.cover.type, await cd.cover.arrayBuffer());
        await app.finish(job);
      } catch (e) { await app.abort(job); throw /ENOSPC/.test(e.message) ? fail('This device is out of space. Free some up, then try again.') : e; }
      return cd;
    },
    remove: id => app.remove(id),
    putMix: m => app.putMix(m),
    removeMix: id => app.removeMix(id),
    onChange() {} // the player listens to the app itself
  });

  async function save(blob, name) {
    if (app?.save) return app.save(blob, name);
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  window.CDFile = { AUDIO, IMAGE, HEX, extOf, baseOf, isAudio, isImage, bestImage, makeCd, readZip, fileName, save, shelf, fail };
})();
