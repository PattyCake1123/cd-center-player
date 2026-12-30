/* SPDX-License-Identifier: GPL-3.0-or-later
   Shared shelves: the list of CDs someone owns, for friends to look through. Never the music.
   There's no server and no account. A shelf travels in one of two ways:

     A link    #/visit/<the list, packed small>. The whole list is inside the link, after the #,
               which browsers never send to any website. Titles and artists only, to keep it short.
     A file    shelf.json, with covers and song names. It can be sent to a friend, or put on any
               website (GitHub Pages works well) so friends can follow its address:
               #/at/<address of the file>

   shelf.json:
     { format: 'cdcenter-shelf', version: 1, name, updated,
       cds: [{ title, artist, year, explicit, colors: [a, b], songs: [names], cover: 'data:image/jpeg;base64,…' }] } */
(() => {
  // Where links made in the installed apps open. If you host your own copy of the web player, put its address here.
  const HOME = 'https://pattycake1123.github.io/cd-center-player/';
  const FORMAT = 'cdcenter-shelf', HEX = /^#[0-9a-f]{6}$/i, COVER = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;
  const MAX_CDS = 2000, MAX_FILE = 40e6, MAX_LIST = 4e6;
  const fail = msg => Object.assign(new Error(msg), { friendly: true });
  const text = (v, d, max = 200) => (typeof v === 'string' || typeof v === 'number') && String(v).trim() ? String(v).trim().slice(0, max) : d;

  // Nothing in a friend's shelf is trusted: every value is checked and trimmed here, and escaped when shown
  function check(j) {
    if (j?.format !== FORMAT || !Array.isArray(j.cds)) throw fail('That isn’t a shared shelf.');
    if (j.version > 1) throw fail('That shelf was made with a newer version of the player. Update yours, then try again.');
    return {
      name: text(j.name, 'A friend', 40), updated: Math.min(Date.now(), Math.max(0, +j.updated || 0)),
      cds: j.cds.slice(0, MAX_CDS).filter(c => c && typeof c === 'object').map(c => {
        const songs = Array.isArray(c.songs) ? c.songs.slice(0, 500).map(s => text(s, 'Untitled')) : [];
        return { title: text(c.title, 'Untitled CD'), artist: text(c.artist, 'Unknown artist'), year: Math.trunc(+c.year) || null, explicit: c.explicit === true, songs,
          count: songs.length || Math.min(500, Math.max(0, Math.trunc(+c.count) || 0)),
          colors: Array.isArray(c.colors) && c.colors.length === 2 && c.colors.every(x => HEX.test(x)) ? c.colors : null,
          cover: typeof c.cover === 'string' && c.cover.length < 150000 && COVER.test(c.cover) ? c.cover : null };
      })
    };
  }
  function read(raw) {
    if (raw.length > MAX_FILE) throw fail('That shelf is too big to open.');
    let j; try { j = JSON.parse(raw); } catch { /* handled by check */ }
    return check(j);
  }

  // ---------- the file ----------
  async function thumb(blob) { // a small cover, so even a big shelf stays a reasonable size
    try {
      const img = await createImageBitmap(blob), k = 240 / Math.min(img.width, img.height), w = Math.round(img.width * k), h = Math.round(img.height * k);
      const c = document.createElement('canvas'); c.width = c.height = 240;
      const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 240, 240); x.drawImage(img, (240 - w) / 2, (240 - h) / 2, w, h); img.close?.();
      return c.toDataURL('image/jpeg', 0.8);
    } catch { return null; }
  }
  async function file(name, cds) {
    const list = [];
    for (const cd of cds) list.push({ title: cd.title, artist: cd.artist, year: cd.year || null, explicit: !!cd.explicit, colors: cd.colors, songs: cd.songs.map(s => s.title), cover: cd.cover ? await thumb(cd.cover) : null });
    return new Blob([JSON.stringify({ format: FORMAT, version: 1, name, updated: Date.now(), cds: list }, null, 1)], { type: 'application/json' });
  }

  // ---------- the link ----------
  const squeeze = (data, how) => new Blob([data]).stream().pipeThrough(how);
  async function pack(name, cds) {
    const list = JSON.stringify([1, name, Math.round(Date.now() / 1000), cds.map(c => [c.title, c.artist, c.songs.length, c.year || 0, c.explicit ? 1 : 0])]);
    const b = new Uint8Array(await new Response(squeeze(list, new CompressionStream('deflate-raw'))).arrayBuffer());
    let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  async function unpack(code) {
    const bad = () => fail('That link is cut short or damaged. Ask your friend to send it again, or to send the file instead.');
    let raw = '';
    try {
      const b = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
      const from = squeeze(b, new DecompressionStream('deflate-raw')).getReader(), dec = new TextDecoder(); let n = 0;
      for (;;) { const { done, value } = await from.read(); if (done) break; if ((n += value.length) > MAX_LIST) throw bad(); raw += dec.decode(value, { stream: true }); } // stops a tiny link from unpacking into something huge
      raw = JSON.parse(raw + dec.decode());
    } catch { throw bad(); }
    if (!Array.isArray(raw) || !Array.isArray(raw[3])) throw bad();
    if (raw[0] !== 1) throw fail('That link was made with a newer version of the player. Update yours, then try again.');
    return check({ format: FORMAT, version: 1, name: raw[1], updated: raw[2] * 1000, cds: raw[3].filter(Array.isArray).map(([title, artist, count, year, explicit]) => ({ title, artist, count, year, explicit: explicit === 1 })) });
  }
  const base = () => window.CDApp ? HOME : location.origin + location.pathname;

  // ---------- addresses ----------
  // The page people see on GitHub isn't the file itself, so point at the file
  const direct = url => url.replace(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/(?:blob|raw)\/(.+)$/, 'https://raw.githubusercontent.com/$1/$2');
  const allowed = url => { try { const u = new URL(url); return u.protocol === 'https:' || (!window.CDApp && u.origin === location.origin); } catch { return false; } };
  // Turns whatever a friend sent into the page that shows it: a player link, or the address of a shelf file
  function route(input) {
    const s = String(input).trim(), m = /#\/(visit|at)\/([^\s/]+)\s*$/.exec(s);
    if (m) return `#/${m[1]}/${m[2]}`;
    const url = direct(/^[a-z]+:\/\//i.test(s) ? s : 'https://' + s);
    return s && !/\s/.test(s) && s.includes('.') && allowed(url) ? '#/at/' + encodeURIComponent(url) : null;
  }
  async function get(url) {
    if (!allowed(url)) throw fail('Shelf addresses have to start with https://');
    const gone = () => fail('That shelf couldn’t be reached. Check the address and your connection.');
    if (window.CDApp) { let raw; try { raw = await window.CDApp.getShelf(url); } catch { throw gone(); } return read(raw); }
    let r; try { r = await fetch(url, { cache: 'no-cache', credentials: 'omit', referrerPolicy: 'no-referrer' }); } catch { throw gone(); }
    if (!r.ok || +r.headers.get('content-length') > MAX_FILE) throw gone();
    return read(await r.text());
  }

  // ---------- comparing ----------
  const key = cd => (cd.title + '\n' + cd.artist).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\n]+/gu, '');

  window.CDShare = { check, read, file, get, route, key, unpack, visitLink: async (name, cds) => base() + '#/visit/' + await pack(name, cds) };
})();
