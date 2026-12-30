/* SPDX-License-Identifier: GPL-3.0-or-later
   Connects the player page to the Android app. Gives the page the same window.CDApp the Windows
   app does (see desktop/preload.js), plus lock-screen controls, which web pages in apps don't get. */
(() => {
  const native = window.CDNative; if (!native) return;
  const waiting = new Map(), CHUNK = 768 * 1024; let next = 1;
  window.CDReply = (id, error, value) => { const w = waiting.get(id); waiting.delete(id); if (w) error === null ? w.res(value) : w.rej(new Error(error)); };
  const ask = (name, ...args) => new Promise((res, rej) => { const id = next++; waiting.set(id, { res, rej }); native.call(id, name, JSON.stringify(args)); });
  const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  // Files cross over in pieces, so a big song never has to fit in one message
  async function send(target, data) { const u8 = new Uint8Array(data); for (let at = 0; at === 0 || at < u8.length; at += CHUNK) await ask('write', target, b64(u8.subarray(at, at + CHUNK)), at === 0); }
  const get = async url => { const r = await fetch(url); if (r.status === 404) return null; if (!r.ok) throw new Error('read ' + r.status); return r; };

  const names = ['info', 'begin', 'finish', 'abort', 'remove', 'mixtapes', 'putMix', 'removeMix', 'getShelf'];
  window.CDApp = {
    ...Object.fromEntries(names.map(n => [n, (...a) => ask(n, ...a)])),
    kind: 'android',
    cds: async () => Promise.all((await ask('cds')).map(async cd => {
      const r = cd.cover && await get('/cover?cd=' + encodeURIComponent(cd.id)).catch(() => null);
      return { ...cd, cover: r ? { type: cd.cover, data: await r.arrayBuffer() } : null };
    })),
    async song(id, idx) { const r = await get(`/song?cd=${encodeURIComponent(id)}&i=${idx}`); return r && { data: await r.arrayBuffer(), ext: r.headers.get('x-ext') }; },
    write: (job, i, data) => send(job + '/' + i, data),
    cover: async (job, type, data) => { if (await ask('coverType', job, type)) await send(job + '/cover', data); },
    async save(blob, name) { // "Save a copy" and backups go to Downloads
      const id = await ask('saveStart', name, blob.type);
      try { for (let at = 0; at === 0 || at < blob.size; at += CHUNK) await ask('saveWrite', id, b64(new Uint8Array(await blob.slice(at, at + CHUNK).arrayBuffer()))); await ask('saveEnd', id, true); }
      catch (e) { await ask('saveEnd', id, false).catch(() => {}); throw e; }
    }
  };

  // ---------- lock screen and headphone controls ----------
  const actions = {}; let meta = null, state = 'none', pos = { at: 0, len: 0, when: 0 }, due = false;
  const expected = () => pos.at + (state === 'playing' ? (performance.now() - pos.when) / 1000 : 0);
  const tell = () => { if (due) return; due = true; queueMicrotask(() => { due = false; native.media(JSON.stringify({ state, title: meta?.title || '', artist: meta?.artist || '', album: meta?.album || '', at: expected(), len: pos.len })); }); };
  function art(src) {
    const img = new Image(), mine = meta;
    img.onload = () => { if (mine !== meta) return; const c = document.createElement('canvas'); c.width = c.height = 320; const s = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 320, 320); native.art(c.toDataURL('image/jpeg', 0.85).split(',')[1]); };
    img.src = src;
  }
  window.MediaMetadata = class { constructor(o) { Object.assign(this, o); } };
  Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: {
    get metadata() { return meta; }, set metadata(m) { meta = m; pos = { at: 0, len: 0, when: performance.now() }; if (m?.artwork?.[0]) art(m.artwork[0].src); tell(); },
    get playbackState() { return state; }, set playbackState(s) { if (s === state) return; pos.at = expected(); pos.when = performance.now(); state = s; tell(); },
    setActionHandler(k, fn) { actions[k] = fn; },
    setPositionState(p = {}) { // the page reports this several times a second; only pass on real jumps
      const jump = Math.abs(expected() - p.position) > 1.5 || p.duration !== pos.len; pos = { at: p.position, len: p.duration, when: performance.now() }; if (jump) tell();
    }
  } });
  window.CDMedia = (k, seconds) => actions[k]?.({ action: k, seekTime: seconds });
})();
