/* SPDX-License-Identifier: GPL-3.0-or-later
   CD Center Player: turns music you've downloaded into a shelf of CDs. No account, no streaming.
   Everything (songs, covers, mixtapes, settings) is saved on this device. Nothing is sent anywhere,
   and the only thing ever fetched is a friend's shelf, when you ask for it.
     cdfile.js   the CD file format, and the shelf saved on this device
     tags.js     reads names and covers out of song files
     share.js    shared shelves */
(() => {
  const { shelf, readZip, makeCd, fileName, save, extOf, baseOf, isAudio, isImage, bestImage, AUDIO, IMAGE, HEX, fail } = window.CDFile;
  const { readTags } = window.CDTags, share = window.CDShare;
  const REPO = 'https://github.com/PattyCake1123/cd-center-player';
  const APP = window.CDApp || null; // set in the installed players (Windows, Linux, Android), where the shelf is a real folder (see ../desktop and ../android)
  let disk = { folder: '', free: 0 };
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = sec => Math.floor(sec / 60) + ':' + String(Math.floor(sec % 60)).padStart(2, '0');
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const sizeStr = b => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB';
  const ago = t => { const d = Math.floor((Date.now() - t) / 864e5); return !t ? '' : d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 60 ? d + ' days ago' : new Date(t).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }); };
  const uid = () => crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);

  const ICON = {
    play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>',
    prev: '<svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    disc: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/></svg>',
    tape: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="8.5" cy="12" r="2"/><circle cx="15.5" cy="12" r="2"/><path d="M7 18l2-3h6l2 3"/></svg>',
    gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    home: '<svg viewBox="0 0 24 24"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
    down: '<svg viewBox="0 0 24 24"><path d="M12 4v12M6 10l6 6 6-6M4 20h16"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    upload: '<svg viewBox="0 0 24 24"><path d="M12 20V8M6 14l6-6 6 6M4 4h16"/></svg>',
    people: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6M16 5a3.5 3.5 0 0 1 0 6.5M18 14.5c2.2.8 3.5 2.6 3.5 5.5"/></svg>',
    radio: '<svg viewBox="0 0 24 24"><rect x="3" y="8" width="18" height="12" rx="2"/><circle cx="15.5" cy="14" r="2.5"/><path d="M7 12h3M7 15h3M6 8l11-5"/></svg>',
    up: '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
    dn: '<svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></svg>'
  };

  // ---------- settings (kept in this browser) ----------
  const DEFAULTS = { theme: 'vapor', colors: null, scanlines: true, pixelText: true, shareName: '', shareHide: [] };
  let prefs = { ...DEFAULTS };
  try { prefs = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('cdp_prefs')) }; } catch { /* first visit */ }
  const savePrefs = () => { try { localStorage.setItem('cdp_prefs', JSON.stringify(prefs)); } catch { /* private mode */ } };
  // [id, name, background, panels, text, main color, second color, third color]
  const THEMES = [
    ['vapor', 'Vaporwave', '#1b0e33', '#2c1652', '#fdf2ff', '#ff71ce', '#01cdfe', '#05ffa1'],
    ['miami', 'Miami Nights', '#0d1430', '#1a2452', '#f3f6ff', '#ff4f9a', '#2de2e6', '#f6c344'],
    ['outrun', 'Outrun', '#12001a', '#28072f', '#ffeefa', '#ff2a6d', '#f9c80e', '#05d9e8'],
    ['arcade', 'Arcade Green', '#07150b', '#12301a', '#d6ffd0', '#39ff6a', '#e6ff5c', '#2fd3c4'],
    ['mall', 'Mall Pastel (light)', '#f7ecff', '#ffffff', '#2a1840', '#d6338a', '#138fb3', '#7a4fd6'],
    ['walnut', 'Walnut & Mustard', '#1f1813', '#312620', '#f4e9d8', '#e8b04b', '#e07a3f', '#5fb0a2']
  ];
  const COLOR_KEYS = [['bg', 'Background'], ['surface', 'Panels'], ['text', 'Text'], ['accent', 'Main color'], ['accent2', 'Second color'], ['accent3', 'Third color']];
  const themeColors = id => { const t = THEMES.find(x => x[0] === id) || THEMES[0]; return Object.fromEntries(COLOR_KEYS.map(([k], i) => [k, t[i + 2]])); };
  function currentColors() {
    if (prefs.theme !== 'custom' || !prefs.colors) return themeColors(prefs.theme);
    const base = themeColors('vapor');
    return Object.fromEntries(COLOR_KEYS.map(([k]) => [k, HEX.test(prefs.colors[k]) ? prefs.colors[k] : base[k]]));
  }
  const lum = hex => {
    const n = parseInt(hex.slice(1), 16);
    const ch = [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  function paint(c = currentColors()) {
    const root = document.documentElement, st = root.style;
    const on = hex => lum(hex) > 0.3 ? '#160a24' : '#ffffff';
    Object.entries({ '--bg': c.bg, '--surface': c.surface, '--text': c.text, '--accent': c.accent, '--accent-2': c.accent2, '--accent-3': c.accent3,
      '--on-accent': on(c.accent), '--on-accent-2': on(c.accent2), '--on-accent-3': on(c.accent3) }).forEach(([k, v]) => st.setProperty(k, v));
    root.classList.toggle('light', lum(c.bg) > 0.4);
    root.classList.toggle('no-scan', !prefs.scanlines);
    root.classList.toggle('plain-text', !prefs.pixelText);
    $('meta[name=theme-color]').content = c.bg;
  }

  // ---------- your shelf ----------
  let cds = [], mixes = [], friends = [], query = '';
  const coverUrls = new Map(); // cd id -> { url, rev }
  const cdById = id => cds.find(c => c.id === id);
  const secsOf = cd => cd.songs.reduce((n, s) => n + (s.secs || 0), 0);
  const refOk = r => !!cdById(r.cdId)?.songs[r.idx];
  async function load() {
    const [c, m, f] = await Promise.all([shelf.cds(), shelf.mixtapes(), shelf.friends().catch(() => [])]);
    friends = f.sort((a, b) => a.shelf.name.localeCompare(b.shelf.name));
    cds = c.sort((a, b) => b.added - a.added); mixes = m.sort((a, b) => b.created - a.created);
    for (const [id, x] of coverUrls) if (!cdById(id)) { URL.revokeObjectURL(x.url); coverUrls.delete(id); }
    for (const cd of cds) {
      const old = coverUrls.get(cd.id), rev = cd.added + ':' + (cd.cover?.size || 0);
      if (old && old.rev === rev) continue;
      if (old) { URL.revokeObjectURL(old.url); coverUrls.delete(cd.id); }
      if (cd.cover) coverUrls.set(cd.id, { url: URL.createObjectURL(cd.cover), rev });
    }
    if (np && !refOk(np)) stop();
  }

  let toastT;
  function toast(msg, ms = 3200) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms); }
  const problem = (e, fallback) => { if (!e?.friendly) console.error(e); toast(e?.friendly ? e.message : fallback, 6000); };

  // ---------- adding music ----------
  const songSecs = blob => new Promise(res => { // reads the length; gives up quietly on files this device can't open
    const a = new Audio(), url = URL.createObjectURL(blob); let t;
    const done = v => { clearTimeout(t); URL.revokeObjectURL(url); a.removeAttribute('src'); res(v); };
    t = setTimeout(() => done(0), 8000);
    a.preload = 'metadata'; a.onloadedmetadata = () => done(isFinite(a.duration) ? a.duration : 0); a.onerror = () => done(0); a.src = url;
  });
  const COLORS = [['#ff71ce', '#b967ff'], ['#01cdfe', '#05ffa1'], ['#fffb96', '#ff71ce'], ['#b967ff', '#01cdfe'], ['#ff9a5a', '#ff3f8e'], ['#05ffa1', '#3a7bff']];
  const hash = str => [...String(str)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7) >>> 0;
  const pickColors = s => COLORS[hash(s) % COLORS.length];

  async function tidyCover(blob) { // keeps ordinary covers as they are; shrinks huge ones and converts odd formats
    if (!blob) return null;
    try {
      const img = await createImageBitmap(blob), big = Math.max(img.width, img.height);
      if (big <= 1600 && blob.size <= 2e6 && Object.values(IMAGE).includes(blob.type)) return blob;
      const k = Math.min(1, 1200 / big), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return await new Promise(res => c.toBlob(res, 'image/jpeg', 0.88));
    } catch { return null; } // not a picture this device can read
  }

  // Sorts songs into albums by their labels. Songs without any go by their folder or zip name
  // ("Artist - Album"), and loose ones with nothing to go on share one CD called "My songs".
  function sortAlbums(list) {
    const groups = new Map();
    for (const s of list) {
      const t = s.tags, folder = baseOf(s.dir.replace(/\/+$/, '')).replace(/\.zip$/i, '').trim(), named = /^(.+?) - (.+)$/.exec(folder);
      s.album = t.album || (folder && named ? named[2] : folder) || '';
      s.artist = t.artist || t.albumArtist || (!t.album && named ? named[1] : '');
      s.title = t.title || s.name.replace(/\.[^.]+$/, '').replace(!t.album && named ? named[0] + ' - ' : '', '').replace(/^\d{1,3}[\s._-]+(?=\S)/, '');
      s.order = (t.disc || 1) * 10000 + (t.track || 9999);
      const key = s.album.toLowerCase() + '\n' + (t.albumArtist || '').toLowerCase();
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(s);
    }
    const albums = new Map();
    const put = (title, artist, songs) => {
      const id = title ? `own-${hash(title.toLowerCase())}-${hash(artist.toLowerCase())}` : 'own-my-songs';
      if (!albums.has(id)) albums.set(id, { id, title: title || 'My songs', artist: title ? artist : 'Added by you', songs: [] });
      albums.get(id).songs.push(...songs);
    };
    for (const songs of groups.values()) {
      const { album, tags } = songs[0], names = [...new Set(songs.map(s => s.artist).filter(Boolean))];
      if (!album || tags.albumArtist) { put(album, tags.albumArtist || '', songs); continue; }
      const main = names.slice().sort((a, b) => a.length - b.length)[0] || 'Unknown artist';
      if (names.every(n => n.toLowerCase().startsWith(main.toLowerCase()))) { put(album, main, songs); continue; } // "Artist" and "Artist feat. Someone"
      const numbers = songs.map(s => s.tags.track && s.order).filter(Boolean);
      if (new Set(numbers).size < numbers.length) for (const n of ['', ...names]) { const own = songs.filter(s => s.artist === n); if (own.length) put(album, n || 'Unknown artist', own); } // different albums with the same name
      else put(album, 'Various artists', songs.map(s => ({ ...s, title: s.artist ? `${s.artist} - ${s.title}` : s.title })));
    }
    return [...albums.values()];
  }

  // Songs from anywhere else: one CD per album. Adding more later extends the CD, always at
  // the end, so mixtapes keep pointing at the right songs.
  async function addLoose(list) {
    for (const [i, s] of list.entries()) { if (i % 10 === 9) toast(`Reading song ${i + 1} of ${list.length}…`, 60000); s.tags = await readTags(s.blob); }
    const ids = [];
    for (const al of sortAlbums(list)) {
      al.songs.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, undefined, { numeric: true }));
      const old = cdById(al.id) && await shelf.full(al.id), have = old?.songs || [], first = key => al.songs.find(s => s.tags[key])?.tags[key];
      const fresh = al.songs.filter(s => !have.some(h => h.title === s.title && h.blob?.size === s.blob.size));
      const songs = [...have];
      for (const s of fresh) songs.push({ title: s.title, secs: await songSecs(s.blob), ext: extOf(s.name), blob: s.blob });
      const art = old?.cover || (al.id === 'own-my-songs' ? null : await tidyCover(first('cover') || al.songs.find(s => s.art)?.art));
      toast(`Putting “${al.title}” on your shelf…`, 60000);
      await shelf.put({ genre: first('genre') || '', year: first('year') || null, explicit: false, colors: pickColors(al.id), title: al.title, artist: al.artist, ...old, id: al.id, cover: art, songs });
      ids.push(al.id);
    }
    return ids;
  }

  // Opens dropped folders, so an album's folder can be dragged in as it is
  async function dropped(data) {
    const out = [], entries = [...data.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
    if (!entries.length) return [...data.files].map(file => ({ file, dir: '' }));
    async function walk(e, dir) {
      if (out.length >= 5000) return;
      if (e.isFile) return void out.push({ file: await new Promise((res, rej) => e.file(res, rej)), dir });
      const reader = e.createReader();
      for (;;) { const some = await new Promise((res, rej) => reader.readEntries(res, rej)); if (!some.length) break; for (const x of some) await walk(x, dir + e.name + '/'); }
    }
    for (const e of entries) await walk(e, '');
    return out;
  }

  let adding = false;
  async function addFiles(items) { // [{ file, dir }]
    if (!items.length) return;
    if (adding) return toast('Still adding your last CD. One moment.');
    adding = true; document.body.classList.add('adding');
    const added = [], loose = [], problems = [], pictures = items.filter(x => isImage(x.file.name));
    try {
      for (const [i, { file: f, dir }] of items.entries()) {
        toast(items.length > 1 ? `Adding ${i + 1} of ${items.length}…` : `Adding ${f.name}…`, 60000);
        try {
          if (/\.zip$/i.test(f.name) || /zip/.test(f.type)) {
            const x = await readZip(f);
            if (x.cd) { await shelf.put(x.cd); added.push(x.cd.id); } else loose.push(...x.loose);
          } else if (isAudio(f.name)) {
            const pick = bestImage(pictures.filter(p => p.dir === dir).map(p => p.file.name));
            loose.push({ name: f.name, dir, blob: f.slice(0, f.size, AUDIO[extOf(f.name)]), art: pictures.find(p => p.dir === dir && p.file.name === pick)?.file || null });
          } else if (!dir && !isImage(f.name)) problems.push(`${f.name} isn’t a CD file or a song.`);
        } catch (e) { if (!e.friendly) console.error(e); problems.push(e.friendly ? e.message : `${f.name} couldn’t be added.`); }
      }
      if (loose.length) try { await load(); added.push(...await addLoose(loose)); } catch (e) { if (!e.friendly) console.error(e); problems.push(e.friendly ? e.message : 'Those songs couldn’t be added.'); }
      if (!added.length && !problems.length) problems.push('There were no songs in that.');
      await load();
      navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear the shelf when space is low
    } finally { adding = false; document.body.classList.remove('adding'); }
    const ids = [...new Set(added)];
    if (ids.length === 1) location.hash = '#/cd/' + encodeURIComponent(ids[0]); else if (ids.length) location.hash = '#/shelf';
    render();
    if (problems.length) toast(problems[0] + (problems.length > 1 ? ` (and ${problems.length - 1} more)` : ''), 7000);
    else toast(ids.length === 1 ? `“${cdById(ids[0])?.title}” is on your shelf` : `${plural(ids.length, 'CD')} added to your shelf`);
  }

  // ---------- friends' shelves (see share.js) ----------
  let visit = {};      // the shelf open from a link: { key, url, shelf, busy, ask, error }
  const PAGES = ['friend', 'visit', 'at'];
  const friendById = id => friends.find(f => f.id === id);
  const shown = () => { const [name, arg] = route(); return name === 'friend' ? friendById(arg)?.shelf : visit.shelf; };
  async function saveFriend(f) { await shelf.putFriend(f); await load(); }
  async function openVisit(name, arg, sure) {
    const mine = visit = { key: location.hash, url: name === 'at' ? arg : null };
    let host = ''; try { host = new URL(arg).host; } catch { /* the error below explains */ }
    if (name === 'at' && !sure && host && host !== location.host) { mine.ask = host; return render(); } // a link alone never makes the player contact a website
    mine.busy = true; render();
    try { mine.shelf = name === 'at' ? await share.get(arg) : await share.unpack(arg); } catch (e) { if (!e.friendly) console.error(e); mine.error = e.friendly ? e.message : 'That shelf couldn’t be opened.'; }
    mine.busy = false; if (visit === mine && location.hash === mine.key) render();
  }
  async function refreshFriend(f, loud) {
    if (!f.url || (!loud && Date.now() - f.checked < 15 * 60e3)) return;
    f.checked = Date.now();
    try {
      const now = await share.get(f.url), had = new Set(f.shelf.cds.map(share.key)), changed = now.updated !== f.shelf.updated;
      if (changed) { f.fresh = now.cds.map(share.key).filter(k => !had.has(k)); f.shelf = { ...now, name: f.shelf.name }; }
      await saveFriend(f);
      if (loud || (changed && f.fresh.length)) toast(!changed ? 'Nothing new yet' : f.fresh.length ? `${plural(f.fresh.length, 'new CD')} on this shelf` : 'This shelf was updated');
      const [name, arg] = route(); if (changed && (name === 'friends' || arg === f.id)) render();
    } catch (e) { if (loud) problem(e, 'That shelf couldn’t be reached.'); }
  }

  // ---------- pieces ----------
  const cover = (cd, cls = '') => {
    const url = cd.img || coverUrls.get(cd.id)?.url; // img: a friend's cover, already checked by share.js
    return `<div class="cover ${cls}${url ? ' has-img' : ''}" style="--c1:${esc(cd.colors[0])};--c2:${esc(cd.colors[1])}">` +
      (url ? `<img class="cover-img" src="${url}" alt="" draggable="false">` : `<span class="cover-title">${esc(cd.title)}</span><span class="cover-artist">${esc(cd.artist)}</span>`) + '</div>';
  };
  const jcase = (cd, cls = '') => `<div class="jcase ${cls}"><div class="jcase-tray"><div class="jdisc"></div></div>
    <div class="jcase-lid"><div class="lid-front">${cover(cd)}${cd.explicit ? '<span class="case-sticker">Explicit</span>' : ''}</div><div class="lid-back"></div></div></div>`;
  const slot = cd => `<a class="slot" href="#/cd/${encodeURIComponent(cd.id)}" aria-label="${esc(cd.title)} by ${esc(cd.artist)}">${jcase(cd)}
    <div class="tag"><b class="truncate">${esc(cd.title)}</b><span class="truncate">${esc(cd.artist)}</span><em class="owned">${plural(cd.songs.length, 'song')}</em></div></a>`;
  const friendCd = cd => ({ ...cd, id: '', colors: cd.colors || pickColors(cd.title + cd.artist), img: cd.cover });
  const mixCd = m => ({ id: 'mix-' + m.id, title: m.name, artist: plural(m.songs.filter(refOk).length, 'song'), colors: pickColors(m.id) });
  function spine(m) {
    const cd = mixCd(m), h = hash(m.id);
    return `<button class="spine" data-action="open-mix" data-mix="${esc(m.id)}" style="--c1:${cd.colors[0]};--c2:${cd.colors[1]};--shift:${(h % 23) - 11}px;--tilt:${(((h >> 5) % 5) - 2) * 0.35}deg" aria-label="Open mixtape ${esc(m.name)}">
      <span class="spine-label"><b class="truncate">${esc(m.name)}</b><small>${cd.artist}</small></span></button>`;
  }
  const small = (action, icon, label, extra) => `<button class="icon-btn" style="width:32px;height:32px" data-action="${action}" ${extra} title="${label}" aria-label="${label}">${ICON[icon]}</button>`;
  // ctx: '' (a CD), 'mix:<id>' (a mixtape, with its position), 'all' (search results)
  function row(ref, ctx = '', pos = 0) {
    const cd = cdById(ref.cdId), s = cd.songs[ref.idx], on = np && np.cdId === ref.cdId && np.idx === ref.idx;
    const mix = ctx.startsWith('mix:') && ctx.slice(4);
    return `<div class="track ${on ? 'playing' : ''}" data-cd="${esc(ref.cdId)}" data-idx="${ref.idx}">
      <button class="play-btn" data-action="play" data-ctx="${esc(ctx)}" data-cd="${esc(ref.cdId)}" data-idx="${ref.idx}" aria-label="Play ${esc(s.title)}">${on && np.playing ? ICON.pause : ICON.play}</button>
      <div style="min-width:0"><div class="t-title truncate">${esc(s.title)}</div><div class="t-sub truncate">${esc(cd.artist)}${ctx ? ' · ' + esc(cd.title) : ''}</div></div>
      <div class="t-actions">${mix
        ? small('mix-move', 'up', 'Move up', `data-mix="${esc(mix)}" data-pos="${pos}" data-by="-1"`) + small('mix-move', 'dn', 'Move down', `data-mix="${esc(mix)}" data-pos="${pos}" data-by="1"`) + small('mix-drop', 'trash', 'Remove from mixtape', `data-mix="${esc(mix)}" data-pos="${pos}"`)
        : `<button class="mini-btn" data-action="mix-pick" data-cd="${esc(ref.cdId)}" data-idx="${ref.idx}" aria-label="Add ${esc(s.title)} to a mixtape">${ICON.plus}Mixtape</button>`}</div>
      <div class="t-len">${s.secs ? fmt(s.secs) : ''}</div></div>`;
  }
  const head = (title, sub = '') => `<h1 class="page-title">${esc(title)}</h1>${sub ? `<p class="page-sub">${sub}</p>` : ''}`;
  const empty = (msg, btn = '') => `<div class="empty"><p>${msg}</p>${btn}</div>`;
  const addBtn = (label = 'Add music', cls = '') => `<button class="btn ${cls}" data-action="add">${ICON.plus} ${label}</button>`;

  // ---------- pages ----------
  const allRefs = () => cds.flatMap(c => c.songs.map((_, idx) => ({ cdId: c.id, idx })));
  const views = {
    shelf() {
      if (!cds.length) return `<section class="hero"><div><h1>Your music, on a shelf.</h1>
          <p>Add albums you’ve downloaded and each one becomes a CD. No account, and it works with no internet.</p>
          <div class="row">${addBtn('Add music')}<a class="btn ghost" href="#/friends">Look at a friend’s shelf</a></div>
          <p style="font-size:13px;margin-top:16px">Pick a .zip album or song files${matchMedia('(pointer: fine)').matches ? ', or drag a whole folder in' : ''}. MP3, FLAC, M4A, OGG, Opus and WAV work.</p></div></section>`;
      const q = query.trim().toLowerCase(), hit = s => String(s).toLowerCase().includes(q);
      const list = q ? cds.filter(c => hit(c.title) || hit(c.artist)) : cds;
      const songs = q ? allRefs().filter(r => hit(cdById(r.cdId).songs[r.idx].title)).slice(0, 100) : [];
      return head(q ? `Results for “${query.trim()}”` : 'Your shelf', q ? '' : `${plural(cds.length, 'CD')} · ${plural(allRefs().length, 'song')}, all saved on this device.`) +
        (list.length ? `<div class="shelf">${list.map(slot).join('')}</div>` : '') +
        (songs.length ? `<h2 class="section-title">Songs</h2>${songs.map(r => row(r, 'all')).join('')}` : '') +
        (q && !list.length && !songs.length ? empty('Nothing on your shelf matches that.') : '');
    },
    cd(id) {
      const cd = cdById(id); if (!cd) return empty('That CD isn’t on your shelf.', '<a class="btn" href="#/shelf">Back to your shelf</a>');
      const mins = Math.round(secsOf(cd) / 60);
      return `<div class="detail-head" data-spin-cd="${esc(cd.id)}">${jcase(cd, 'flat')}
          <div><div class="kicker">CD${cd.genre ? ' · ' + esc(cd.genre) : ''}</div><h1>${esc(cd.title)}</h1>
          <div class="muted">${esc(cd.artist)}${cd.year ? ' · ' + cd.year : ''} · ${plural(cd.songs.length, 'song')}${mins ? `, ${mins} min` : ''} · ${sizeStr(cd.bytes)}</div>
          <div class="detail-actions"><button class="btn pink" data-action="play" data-ctx="" data-cd="${esc(cd.id)}" data-idx="0">${ICON.play} Play</button>
            <button class="btn ghost" data-action="edit-cd" data-cd="${esc(cd.id)}">Edit</button>
            <button class="btn ghost" data-action="save-cd" data-cd="${esc(cd.id)}">${ICON.down} Save a copy</button>
            <button class="btn ghost" data-action="remove-cd" data-cd="${esc(cd.id)}">${ICON.trash} Remove</button></div></div></div>
        ${cd.songs.map((_, idx) => row({ cdId: cd.id, idx })).join('')}`;
    },
    mixtapes() {
      return head('Mixtapes', 'Click one to pull it out of the stack and open it.') +
        `<form class="row" data-form="new-mix" style="margin-bottom:22px"><input class="input" name="name" placeholder="New mixtape name" aria-label="New mixtape name" maxlength="60" required style="max-width:320px"><button class="btn">${ICON.plus} Create</button></form>` +
        (mixes.length ? `<div class="tape-stack">${mixes.map(spine).join('')}<div class="stack-base"></div></div>` : empty('No mixtapes yet. Name one above to start your stack.'));
    },
    mixtape(id) {
      const m = mixes.find(x => x.id === id); if (!m) return empty('Mixtape not found.', '<a class="btn" href="#/mixtapes">Back to mixtapes</a>');
      const gone = m.songs.filter(r => !refOk(r)).length;
      const add = `<button class="btn" data-action="mix-add" data-mix="${esc(m.id)}">${ICON.plus} Add songs</button>`;
      return `<div class="detail-head" data-spin-mix="${esc(m.id)}">${jcase(mixCd(m), 'flat')}
          <div><div class="kicker">Mixtape</div><h1>${esc(m.name)}</h1><div class="muted">${mixCd(m).artist}</div>
          <div class="detail-actions">${m.songs.some(refOk) ? `<button class="btn pink" data-action="play-mix" data-mix="${esc(m.id)}">${ICON.play} Play</button>` : ''}${add}
            <button class="btn ghost" data-action="mix-rename" data-mix="${esc(m.id)}">Rename</button><button class="btn ghost" data-action="mix-delete" data-mix="${esc(m.id)}">Delete</button></div></div></div>
        ${gone ? `<div class="notice">${plural(gone, 'song')} can’t play because ${gone === 1 ? 'its CD isn’t' : 'their CDs aren’t'} on your shelf. Add the CD again and ${gone === 1 ? 'it comes' : 'they come'} back.</div>` : ''}
        ${m.songs.map((r, pos) => refOk(r) ? row(r, 'mix:' + m.id, pos) : '').join('') || (gone ? '' : empty('This mixtape is empty.'))}`;
    },
    radio() {
      const n = allRefs().length;
      if (!n) return head('Radio') + empty('Radio shuffles everything on your shelf. Add a CD to get it going.', addBtn('Add a CD'));
      return head('Radio', `Nonstop shuffle of all ${plural(n, 'song')} on your shelf.`) +
        `<section class="radio-hero"><canvas class="logo-disc" data-size="150"></canvas><div class="radio-copy"><div class="kicker">CD Center Radio</div><h2>Your music, shuffled</h2>
          <p class="muted">When it gets through them all, it reshuffles and keeps going.</p>
          <div class="row"><button class="btn pink" data-action="radio">${ICON.radio} ${np?.ctx === 'radio' ? 'Reshuffle' : 'Start radio'}</button></div></div></section>`;
    },
    friends() {
      return head('Friends', 'Swap shelves and see what everyone’s collecting. Only the list of CDs is shared, never the music.') +
        `<div class="panel wide"><h2>Share your shelf</h2><p class="muted" style="margin:0 0 14px">Send a link, or save a file that shows your covers too. You pick which CDs are in it.</p><button class="btn pink" data-action="share">${ICON.up} Share my shelf</button></div>
        <div class="panel wide"><h2>Open a friend’s shelf</h2><form class="row" data-form="visit"><input class="input" name="where" placeholder="Paste their link or shelf address" aria-label="Their link or shelf address" autocomplete="off" spellcheck="false" required style="flex:1;min-width:200px"><button class="btn">Open</button>
          <label class="btn ghost">${ICON.upload} Open a file<input type="file" accept=".json,application/json" data-shelf-file hidden></label></form></div>
        <h2 class="section-title">Shelves you’ve kept</h2>` +
        (friends.length ? `<div class="friend-list">${friends.map(f => { const n = f.shelf.cds.length, both = f.shelf.cds.filter(have()).length;
          return `<a class="friend-card" href="#/friend/${encodeURIComponent(f.id)}"><div class="friend-covers">${f.shelf.cds.slice(0, 4).map(c => cover(friendCd(c), 'tiny')).join('')}</div>
            <b class="truncate">${esc(f.shelf.name)}</b><span class="muted">${plural(n, 'CD')}${both ? ` · ${both} in common` : ''}</span></a>`; }).join('')}</div>` : empty('None yet. Open a friend’s shelf and choose to keep it.'));
    },
    friend(id) {
      const f = friendById(id); if (!f) return empty('That shelf isn’t here any more.', '<a class="btn" href="#/friends">Back to friends</a>');
      return friendShelf(f.shelf, (f.url ? `<button class="btn" data-action="check-friend" data-friend="${esc(id)}">Check for new CDs</button>` : '') +
        `<button class="btn ghost" data-action="rename-friend" data-friend="${esc(id)}">Rename</button><button class="btn ghost" data-action="drop-friend" data-friend="${esc(id)}">${ICON.trash} Remove</button>`, new Set(f.fresh));
    },
    visit() { return visitPage(); },
    at() { return visitPage(); },
    settings() {
      const c = currentColors();
      const opt = (id, name, cols) => `<button class="theme-opt ${prefs.theme === id ? 'active' : ''}" data-action="theme" data-theme="${id}"><div class="theme-swatch">${cols.map(x => `<i style="background:${esc(x)}"></i>`).join('')}</div>${name}</button>`;
      const check = (k, label) => `<label class="check"><input type="checkbox" data-pref="${k}" ${prefs[k] ? 'checked' : ''}> ${label}</label>`;
      return head('Settings') +
        (canInstall() ? `<div class="panel wide"><h2>Install the player</h2><p class="muted" style="margin:0 0 14px">Put it on your home screen so it opens like an app.</p><button class="btn" data-action="install">${ICON.down} Install</button></div>` : '') +
        `<div class="panel wide"><h2>Saved on this device</h2><p style="margin:0">${plural(cds.length, 'CD')}, ${sizeStr(cds.reduce((n, x) => n + (x.bytes || 0), 0))}. <span id="space" class="muted"></span></p>
          ${APP ? `<p class="muted" style="margin:10px 0 14px">Your music is in this folder, one folder per CD: <b style="overflow-wrap:anywhere">${esc(disk.folder)}</b></p>${APP.openFolder ? '<button class="btn" data-action="open-folder">Open music folder</button>' : '<p class="muted" style="margin:0">If you uninstall the player, choose to keep its data or this music goes too.</p>'}`
            : '<p class="muted" style="margin:10px 0 0">Your music lives only here. If you clear this browser’s data, you’ll need to add your CDs again, so keep the files you downloaded.</p>'}</div>
        <div class="panel wide"><h2>Moving to a new device</h2><p class="muted" style="margin:0 0 14px">This saves your mixtapes, friends’ shelves and colors to a file. Your CDs aren’t in it: add those on the new device too, and the mixtapes fill back in.</p>
          <div class="row"><button class="btn" data-action="backup">${ICON.down} Save backup</button><label class="btn ghost">${ICON.upload} Open backup<input type="file" accept=".json,application/json" data-restore hidden></label></div></div>
        <div class="panel wide"><h2>Color theme</h2><div class="theme-grid">${THEMES.map(([id, name, ...cols]) => opt(id, name, cols)).join('')}</div></div>
        <div class="panel wide"><h2>Make it your own</h2><form class="color-form">${COLOR_KEYS.map(([k, label]) => `<label class="color-pick"><input type="color" name="${k}" value="${c[k]}" data-color><span>${label}</span><code>${c[k]}</code></label>`).join('')}</form></div>
        <div class="panel wide"><h2>Retro effects</h2>${check('scanlines', 'CRT scanlines over the screen')}${check('pixelText', 'Pixel font for all text (turn off for easier reading)')}</div>
        <div class="panel wide"><h2>About</h2><p class="muted" style="margin:0">CD Center Player is free software under the GNU GPL, version 3 or later. You can use, study, share and change it. It comes with no warranty. The code is at ${APP ? `<b style="overflow-wrap:anywhere">${REPO}</b>` : `<a class="link" href="${REPO}" target="_blank" rel="noopener noreferrer">${REPO}</a>`}.</p></div>`;
    }
  };

  const have = () => { const mine = new Set(cds.map(share.key)); return cd => mine.has(share.key(cd)); };
  function friendShelf(s, buttons, fresh = new Set()) {
    const q = query.trim().toLowerCase(), hit = v => v.toLowerCase().includes(q), mine = have(), both = s.cds.filter(mine).length;
    const list = s.cds.map((cd, n) => [friendCd(cd), n]).filter(([cd]) => !q || hit(cd.title) || hit(cd.artist) || cd.songs.some(hit));
    return head(s.name + '’s shelf', [plural(s.cds.length, 'CD'), both && `${both} in common with yours`, s.updated && 'shared ' + ago(s.updated)].filter(Boolean).join(' · ')) +
      `<div class="row" style="margin-bottom:22px">${buttons}</div>` +
      (list.length ? `<div class="shelf">${list.map(([cd, n]) => `<button class="slot" data-action="friend-cd" data-n="${n}" aria-label="${esc(cd.title)} by ${esc(cd.artist)}">${jcase(cd)}
        <div class="tag"><b class="truncate">${esc(cd.title)}</b><span class="truncate">${esc(cd.artist)}</span><em class="owned">${mine(cd) ? 'You have it too' : fresh.has(share.key(cd)) ? 'New' : cd.count ? plural(cd.count, 'song') : ''}</em></div></button>`).join('')}</div>` : empty(q ? 'Nothing on this shelf matches that.' : 'This shelf is empty.'));
  }
  function visitPage() {
    const back = '<a class="btn" href="#/friends">Back to friends</a>';
    if (visit.ask) return empty(`This shelf is on <b style="overflow-wrap:anywhere">${esc(visit.ask)}</b>. Opening it lets that website see your internet address, like visiting any web page.`, `<div class="row" style="justify-content:center"><button class="btn pink" data-action="visit-ok">Open the shelf</button><a class="btn ghost" href="#/friends">Not now</a></div>`);
    if (visit.error) return empty(esc(visit.error), back);
    if (!visit.shelf) return empty('Opening the shelf…');
    const old = visit.url ? friends.find(f => f.url === visit.url) : friends.find(f => !f.url && f.shelf.name === visit.shelf.name);
    return friendShelf(visit.shelf, old ? (visit.url ? `<a class="btn" href="#/friend/${encodeURIComponent(old.id)}">You’ve kept this shelf</a>` : `<button class="btn pink" data-action="keep-friend" data-friend="${esc(old.id)}">Update the one I kept</button><button class="btn ghost" data-action="keep-friend">Keep as a new one</button>`)
      : `<button class="btn pink" data-action="keep-friend">${ICON.plus} Keep this shelf</button>`);
  }

  const route = () => { const [name, arg] = location.hash.replace(/^#\/?/, '').split('/'); let id = ''; try { id = decodeURIComponent(arg || ''); } catch { /* bad link */ } return [Object.hasOwn(views, name) ? name : 'shelf', id]; };
  function render() {
    const [name, arg] = route();
    if ((name === 'visit' || name === 'at') && visit.key !== location.hash) return void openVisit(name, arg);
    $('#view').innerHTML = views[name](arg);
    $('#search').placeholder = PAGES.includes(name) ? 'Search this shelf' : 'Search your shelf';
    const here = { cd: 'shelf', mixtape: 'mixtapes', friend: 'friends', visit: 'friends', at: 'friends' }[name] || name;
    const link = (id, icon, label) => `<a class="side-link m${here === id ? ' active' : ''}" href="#/${id}" title="${label}"${here === id ? ' aria-current="page"' : ''}>${ICON[icon]}<span class="side-label">${label}</span><span class="tab-label">${label}</span></a>`;
    $('#sidebar').innerHTML = link('shelf', 'disc', 'Shelf') + link('mixtapes', 'tape', 'Mixtapes') + link('radio', 'radio', 'Radio') + link('friends', 'people', 'Friends') + link('settings', 'gear', 'Settings');
    window.CDLogo?.mountAll();
    drawBar(); marks();
    const space = free => { const el = $('#space'); if (el && free > 0) el.textContent = `About ${sizeStr(free)} free for more.`; };
    if (name === 'settings') if (APP) APP.info().then(i => { disk = i; space(i.free); }).catch(() => {}); else navigator.storage?.estimate?.().then(e => space(e.quota - e.usage)).catch(() => {});
  }

  // ---------- playing ----------
  // One <audio> element and the Media Session API, so it keeps going with the screen off.
  // The next song is loaded ahead of time: phones may not let the page load one while locked.
  const audio = $('#audio');
  let np = null;      // { cdId, idx, pos (place in the queue), queue, ctx, playing, dur }
  let ready = null;   // { key, url } the next song, ready to go
  let nowUrl = null, turn = 0;
  const keyOf = r => r.cdId + '\n' + r.idx;
  const drop = x => { if (x) URL.revokeObjectURL(x.url); };
  async function urlFor(ref) {
    if (ready?.key === keyOf(ref)) { const u = ready.url; ready = null; return u; }
    const blob = await shelf.song(ref.cdId, ref.idx);
    return blob ? URL.createObjectURL(blob) : null;
  }
  function shuffled() {
    const q = allRefs();
    for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [q[i], q[j]] = [q[j], q[i]]; }
    if (np && q.length > 1 && keyOf(q[0]) === keyOf(np)) q.push(q.shift());
    return q;
  }
  function peek(dir = 1) { // where next / previous goes; skips songs whose CD was removed
    if (!np) return null;
    for (let p = np.pos + dir; p >= 0 && p < np.queue.length; p += dir) if (refOk(np.queue[p])) return { queue: np.queue, pos: p };
    if (dir > 0 && np.ctx === 'radio') { np.upcoming ||= shuffled(); return np.upcoming.length ? { queue: np.upcoming, pos: 0 } : null; }
    return null;
  }
  async function start(queue, pos, ctx) {
    const ref = queue[pos], mine = ++turn;
    np = { ...ref, queue, pos, ctx, playing: true, dur: cdById(ref.cdId).songs[ref.idx].secs || 0 };
    const go = url => {
      if (nowUrl) URL.revokeObjectURL(nowUrl);
      nowUrl = url; audio.src = url;
      audio.play().catch(e => { if (mine === turn && e.name !== 'AbortError') { np.playing = false; changed(); } });
      session(); changed(); preload(mine);
    };
    if (ready?.key === keyOf(ref)) { const u = ready.url; ready = null; return go(u); } // no waiting, so it works while locked
    changed();
    try {
      const url = await urlFor(ref);
      if (mine !== turn) { if (url) URL.revokeObjectURL(url); return; }
      if (!url) { stop(); return toast('That song’s file is missing. Add the CD again to fix it.', 6000); }
      go(url);
    } catch (e) { if (mine === turn) { stop(); problem(e, 'That song couldn’t be opened.'); } }
  }
  async function preload(mine) {
    const nxt = peek(1), key = nxt && keyOf(nxt.queue[nxt.pos]);
    if (ready && ready.key === key) return;
    drop(ready); ready = null; if (!key) return;
    const ref = nxt.queue[nxt.pos], blob = await shelf.song(ref.cdId, ref.idx).catch(() => null);
    if (blob && mine === turn && !ready) ready = { key, url: URL.createObjectURL(blob) };
  }
  function step(dir) {
    if (!np) return;
    if (dir < 0 && audio.currentTime > 3) { audio.currentTime = 0; return; }
    const n = peek(dir);
    if (n) return start(n.queue, n.pos, np.ctx);
    if (dir < 0) audio.currentTime = 0;
    else { np.playing = false; audio.pause(); audio.currentTime = 0; changed(); }
  }
  function toggle() { if (!np) return; if (audio.paused) audio.play().catch(() => {}); else audio.pause(); }
  function stop() {
    turn++; np = null; audio.pause(); audio.removeAttribute('src'); audio.load();
    if (nowUrl) URL.revokeObjectURL(nowUrl); nowUrl = null; drop(ready); ready = null;
    if (ms) { ms.metadata = null; ms.playbackState = 'none'; }
    changed();
  }
  const seek = s => { if (np && isFinite(s)) { audio.currentTime = Math.max(0, Math.min((audio.duration || np.dur) - 0.25, s)); times(); } };

  audio.addEventListener('loadedmetadata', () => { if (np && isFinite(audio.duration)) { np.dur = audio.duration; times(); } });
  audio.addEventListener('timeupdate', times);
  audio.addEventListener('ended', () => step(1));
  audio.addEventListener('play', () => { if (np) { np.playing = true; changed(); } });
  audio.addEventListener('pause', () => { if (np && !audio.ended && audio.getAttribute('src')) { np.playing = false; changed(); } });
  audio.addEventListener('error', () => {
    if (!np || !audio.getAttribute('src')) return;
    np.playing = false; changed(); toast(`This device can’t play ${cdById(np.cdId).songs[np.idx].ext.toUpperCase()} files like this one.`, 6000);
  });

  const ms = 'mediaSession' in navigator ? navigator.mediaSession : null;
  function session() {
    if (!ms || !window.MediaMetadata) return;
    const cd = cdById(np.cdId), art = coverUrls.get(cd.id);
    ms.metadata = new MediaMetadata({ title: cd.songs[np.idx].title, artist: cd.artist, album: cd.title,
      artwork: [...(art ? [{ src: art.url, type: cd.cover.type }] : []), { src: new URL('icons/icon-512.png', location.href).href, sizes: '512x512', type: 'image/png' }] });
  }
  Object.entries({ play: () => { if (np) audio.play().catch(() => {}); }, pause: () => audio.pause(), stop: () => audio.pause(), previoustrack: () => step(-1), nexttrack: () => step(1),
    seekto: d => seek(d.seekTime), seekbackward: d => seek(audio.currentTime - (d.seekOffset || 10)), seekforward: d => seek(audio.currentTime + (d.seekOffset || 10)) })
    .forEach(([k, fn]) => { try { ms?.setActionHandler(k, fn); } catch { /* not supported here */ } });

  function times() {
    if (!np) return;
    const t = audio.currentTime || 0, d = np.dur || 0, p = $('#np-pos'); if (!p) return;
    p.textContent = fmt(t); $('#np-dur').textContent = fmt(d);
    $('#np-bar').style.width = (d ? Math.min(100, t / d * 100) : 0) + '%';
    const bar = $('.player .bar'); bar.setAttribute('aria-valuenow', Math.round(t)); bar.setAttribute('aria-valuemax', Math.round(d)); bar.setAttribute('aria-valuetext', `${fmt(t)} of ${fmt(d)}`);
    if (ms?.setPositionState && d > 0) try { ms.setPositionState({ duration: d, position: Math.min(t, d), playbackRate: 1 }); } catch { /* not supported */ }
  }
  function drawBar() {
    const cd = np && cdById(np.cdId), off = cd ? '' : 'disabled';
    const ctrl = `<div class="ctrl-row"><button class="icon-btn" data-action="prev" aria-label="Previous" ${off}>${ICON.prev}</button><button class="icon-btn main-play" data-action="toggle" aria-label="${np?.playing ? 'Pause' : 'Play'}" ${off}>${np?.playing ? ICON.pause : ICON.play}</button><button class="icon-btn" data-action="next" aria-label="Next" ${off}>${ICON.next}</button></div>`;
    $('#player').innerHTML = !cd ? `<div class="np muted" style="font-size:13px">Pick a song to start listening</div><div class="controls">${ctrl}</div><div></div>`
      : `<a class="np" href="#/cd/${encodeURIComponent(cd.id)}">${cover(cd, 'tiny')}<div style="min-width:0"><div class="np-title truncate">${esc(cd.songs[np.idx].title)}</div><div class="np-artist truncate">${esc(cd.artist)}</div></div></a>
        <div class="controls">${ctrl}<div class="progress"><span id="np-pos"></span><div class="bar" role="slider" tabindex="0" aria-label="Place in the song" aria-valuemin="0"><div id="np-bar"></div></div><span id="np-dur"></span></div></div>
        <div class="player-tag">${np.ctx === 'radio' ? `<a href="#/radio">${ICON.radio} Radio</a>` : ''}</div>`;
    times();
  }
  function marks() { // play icons and the spinning disc on the open page
    document.querySelectorAll('#view .track').forEach(r => {
      const on = !!np && r.dataset.cd === np.cdId && +r.dataset.idx === np.idx;
      r.classList.toggle('playing', on); $('.play-btn', r).innerHTML = on && np.playing ? ICON.pause : ICON.play;
    });
    const h = $('#view .detail-head');
    if (h) $('.jcase', h).classList.toggle('spinning', !!np?.playing && (h.dataset.spinCd ? np.cdId === h.dataset.spinCd : np.ctx === 'mix:' + h.dataset.spinMix));
  }
  function changed() { drawBar(); marks(); if (ms) ms.playbackState = np ? (np.playing ? 'playing' : 'paused') : 'none'; }

  // ---------- pop-up windows ----------
  let opener = null;
  function openModal(html) {
    opener = document.activeElement;
    const m = $('#modal'); m.hidden = false;
    m.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><button class="icon-btn close" data-action="close-modal" aria-label="Close">${ICON.close}</button>${html}</div>`;
    ($('input:not([type=checkbox])', m) || $('.close', m)).focus();
  }
  function closeModal() { const m = $('#modal'); if (m.hidden) return; m.hidden = true; m.innerHTML = ''; if (opener?.isConnected) opener.focus(); }
  const mixOf = el => mixes.find(m => m.id === el.dataset.mix);
  const same = (a, b) => a.cdId === b.cdId && a.idx === b.idx;
  async function saveMix(m) { await shelf.putMix(m); if (!mixes.includes(m)) mixes.unshift(m); }
  const newMix = (name, songs = []) => ({ id: uid(), name: name.trim().slice(0, 60), created: Date.now(), songs });

  // Android and desktop Chrome/Edge have an install button; iPhone uses Share → Add to Home Screen
  let installPrompt = null;
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const canInstall = () => !(matchMedia('(display-mode: standalone)').matches || navigator.standalone) && (!!installPrompt || isIOS());
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; if (route()[0] === 'settings') render(); });
  addEventListener('appinstalled', () => { installPrompt = null; toast('The player is installed. Open it from your home screen or apps.'); });

  const actions = {
    add: () => $('#files').click(),
    'close-modal': closeModal,
    toggle, next: () => step(1), prev: () => step(-1),
    play: el => {
      const ref = { cdId: el.dataset.cd, idx: +el.dataset.idx }, ctx = el.dataset.ctx || '';
      if (np && same(np, ref) && np.ctx === (ctx || 'cd')) return toggle();
      if (ctx.startsWith('mix:')) { const q = mixes.find(m => m.id === ctx.slice(4)).songs.slice(); return start(q, q.findIndex(r => same(r, ref)), ctx); }
      if (ctx === 'all') return start([ref], 0, 'all');
      start(cdById(ref.cdId).songs.map((_, idx) => ({ cdId: ref.cdId, idx })), ref.idx, 'cd');
    },
    'play-mix': el => { const q = mixOf(el).songs.slice(), first = q.findIndex(refOk); if (first >= 0) start(q, first, 'mix:' + el.dataset.mix); },
    radio: () => { const q = shuffled(); if (q.length) { start(q, 0, 'radio'); render(); } },
    'edit-cd': el => {
      const cd = cdById(el.dataset.cd);
      openModal(`<h2>Edit CD</h2><form data-form="edit-cd" data-cd="${esc(cd.id)}"><label class="field"><span>Title</span><input class="input" name="title" value="${esc(cd.title)}" maxlength="200" required></label>
        <label class="field"><span>Artist</span><input class="input" name="artist" value="${esc(cd.artist)}" maxlength="200" required></label>
        <label class="field"><span>Year</span><input class="input" name="year" value="${cd.year || ''}" inputmode="numeric" pattern="[0-9]{4}" maxlength="4"></label>
        <label class="field"><span>${cd.cover ? 'Change the cover' : 'Add a cover'}</span><input class="input" type="file" name="cover" accept="image/*"></label><button class="btn block">Save</button></form>`);
    },
    share: () => {
      if (!cds.length) return toast('Add a CD to your shelf first.');
      openModal(`<h2>Share my shelf</h2><form data-form="share"><label class="field"><span>Your name, as friends will see it</span><input class="input" name="name" value="${esc(prefs.shareName)}" maxlength="40" required></label>
        <p class="muted" style="margin:0">Untick any CD you’d rather keep to yourself.</p>
        <div class="pick-songs">${cds.map(cd => `<label class="check"><input type="checkbox" name="cd" value="${esc(cd.id)}" ${prefs.shareHide.includes(cd.id) ? '' : 'checked'}> ${esc(cd.title)} <span class="muted">· ${esc(cd.artist)}</span></label>`).join('')}</div>
        <div class="row"><button class="btn pink" value="link">Copy a link</button><button class="btn ghost" value="file">${ICON.down} Save a file with covers</button></div><div id="share-out"></div></form>
        <p class="muted" style="font-size:13px;margin:14px 0 0">A link or file is a snapshot. To let friends follow your shelf as it grows, put the file on a website such as GitHub Pages and send them its address.</p>`);
    },
    'friend-cd': el => {
      const raw = shown()?.cds[+el.dataset.n]; if (!raw) return; const cd = friendCd(raw), own = cds.find(c => share.key(c) === share.key(cd));
      openModal(`<div class="friend-cd">${cover(cd)}<div><div class="kicker">CD</div><h2>${esc(cd.title)}</h2><p class="muted" style="margin:0">${esc(cd.artist)}${cd.year ? ' · ' + cd.year : ''}${cd.count ? ' · ' + plural(cd.count, 'song') : ''}</p>
        ${own ? `<p style="margin:12px 0 0"><a class="btn small" href="#/cd/${encodeURIComponent(own.id)}">${ICON.disc} On your shelf too</a></p>` : ''}</div></div>
        ${cd.songs.length ? `<ol class="friend-songs">${cd.songs.map(t => `<li>${esc(t)}</li>`).join('')}</ol>` : '<p class="muted">Links don’t include covers or song names. Ask your friend for their shelf file to see them.</p>'}`);
    },
    'visit-ok': () => openVisit(...route(), true),
    'keep-friend': async el => {
      const old = friendById(el.dataset.friend), f = { id: old?.id || uid(), url: visit.url, shelf: visit.shelf, checked: Date.now(), fresh: [] };
      if (old) { const had = new Set(old.shelf.cds.map(share.key)); f.fresh = f.shelf.cds.map(share.key).filter(k => !had.has(k)); }
      await saveFriend(f); location.replace('#/friend/' + encodeURIComponent(f.id)); toast(`You kept ${f.shelf.name}’s shelf`);
    },
    'check-friend': async el => { el.disabled = true; await refreshFriend(friendById(el.dataset.friend), true); el.disabled = false; },
    'rename-friend': el => { const f = friendById(el.dataset.friend); openModal(`<h2>Rename</h2><form class="row" data-form="rename-friend" data-friend="${esc(f.id)}"><input class="input" name="name" value="${esc(f.shelf.name)}" aria-label="Friend’s name" maxlength="40" required><button class="btn">Save</button></form>`); },
    'drop-friend': async el => {
      const f = friendById(el.dataset.friend); if (!confirm(`Remove ${f.shelf.name}’s shelf? You can open it again if you still have the link or file.`)) return;
      await shelf.removeFriend(f.id); await load(); location.hash = '#/friends'; render();
    },
    'save-cd': async el => {
      el.disabled = true; toast('Making the file…', 60000);
      try { const cd = await shelf.full(el.dataset.cd); await save(await makeCd(cd), fileName(cd)); toast('Saved to your downloads'); }
      catch (e) { problem(e, 'That CD couldn’t be saved.'); }
      el.disabled = false;
    },
    'remove-cd': async el => {
      const cd = cdById(el.dataset.cd);
      if (!confirm(APP ? `Remove “${cd.title}”? ${APP.kind === 'android' ? 'Its songs are deleted from this phone.' : `Its folder goes to the ${APP.kind === 'linux' ? 'Trash' : 'Recycle Bin'}.`}` : `Remove “${cd.title}” from this device? To play it again you’ll need the files you added.`)) return;
      try { await shelf.remove(cd.id); await load(); location.hash = '#/shelf'; render(); toast(`“${cd.title}” was removed`); } catch (e) { problem(e, 'That CD couldn’t be removed.'); }
    },
    'open-mix': el => {
      const m = mixOf(el), go = () => { location.hash = '#/mixtape/' + encodeURIComponent(m.id); };
      if ($('.mix-fx')) return;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return go();
      el.classList.add('pulling');
      const fx = document.createElement('div'); fx.className = 'mix-fx'; fx.innerHTML = jcase(mixCd(m), 'big');
      setTimeout(() => { document.body.appendChild(fx); requestAnimationFrame(() => fx.classList.add('show')); }, 330);
      setTimeout(() => { go(); fx.classList.remove('show'); setTimeout(() => fx.remove(), 260); }, 1650);
    },
    'mix-rename': el => { const m = mixOf(el); openModal(`<h2>Rename mixtape</h2><form class="row" data-form="rename-mix" data-mix="${esc(m.id)}"><input class="input" name="name" value="${esc(m.name)}" aria-label="Mixtape name" maxlength="60" required><button class="btn">Save</button></form>`); },
    'open-folder': () => APP.openFolder(),
    'mix-delete': async el => {
      const m = mixOf(el); if (!confirm(`Delete the mixtape “${m.name}”? The songs stay on your shelf.`)) return;
      await shelf.removeMix(m.id); mixes = mixes.filter(x => x !== m); location.hash = '#/mixtapes'; render();
    },
    'mix-drop': async el => { const m = mixOf(el); m.songs.splice(+el.dataset.pos, 1); await saveMix(m); render(); },
    'mix-move': async el => {
      const m = mixOf(el), a = +el.dataset.pos, by = +el.dataset.by; let b = a + by;
      while (m.songs[b] && !refOk(m.songs[b])) b += by; // step over songs that aren't showing
      if (!m.songs[b]) return;
      [m.songs[a], m.songs[b]] = [m.songs[b], m.songs[a]]; await saveMix(m); render();
      $(`[data-action=mix-move][data-pos="${b}"][data-by="${by}"]`)?.focus();
    },
    'mix-pick': el => { // from a song: pick a mixtape, or name a new one
      const ref = { cdId: el.dataset.cd, idx: +el.dataset.idx }, s = cdById(ref.cdId).songs[ref.idx], at = `data-cd="${esc(ref.cdId)}" data-idx="${ref.idx}"`;
      openModal(`<h2>Add to a mixtape</h2><p class="muted">${esc(s.title)}</p><div class="pick-list">${mixes.map(m => { const has = m.songs.some(r => same(r, ref));
        return `<button class="btn ghost block" data-action="mix-put" data-mix="${esc(m.id)}" ${at} ${has ? 'disabled' : ''}>${esc(m.name)}${has ? ' ✓' : ''}</button>`; }).join('')}</div>
        <form class="row" data-form="new-mix" ${at}><input class="input" name="name" placeholder="New mixtape name" aria-label="New mixtape name" maxlength="60" required><button class="btn">${ICON.plus} Create</button></form>`);
    },
    'mix-put': async el => { const m = mixOf(el); m.songs.push({ cdId: el.dataset.cd, idx: +el.dataset.idx }); await saveMix(m); closeModal(); toast(`Added to “${m.name}”`); },
    'mix-add': el => { // from a mixtape: tick songs from any CD
      const m = mixOf(el);
      if (!cds.length) return toast('Add a CD to your shelf first.');
      openModal(`<h2>Add songs</h2><form data-form="mix-songs" data-mix="${esc(m.id)}"><div class="pick-songs">${cds.map(cd => `<details ${cds.length < 4 ? 'open' : ''}><summary>${esc(cd.title)} <span class="muted">· ${esc(cd.artist)}</span></summary>${cd.songs.map((s, idx) => {
        const has = m.songs.some(r => same(r, { cdId: cd.id, idx }));
        return `<label class="check"><input type="checkbox" name="song" value="${esc(cd.id)}" data-idx="${idx}" ${has ? 'checked disabled' : ''}> ${esc(s.title)}</label>`; }).join('')}</details>`).join('')}</div><button class="btn block">Add to mixtape</button></form>`);
    },
    theme: el => { prefs.theme = el.dataset.theme; savePrefs(); paint(); render(); },
    backup: async () => { try { await save(new Blob([JSON.stringify({ format: 'cdcenter-player-backup', version: 1, prefs, mixtapes: mixes, friends }, null, 2)], { type: 'application/json' }), 'CD Center Player backup.json'); toast('Backup saved to your downloads'); } catch (e) { problem(e, 'The backup couldn’t be saved.'); } },
    install: async () => {
      if (installPrompt) { installPrompt.prompt(); await installPrompt.userChoice.catch(() => {}); installPrompt = null; return render(); }
      openModal('<h2>Install on iPhone or iPad</h2><ol><li>Open this page in Safari.</li><li>Tap the Share button.</li><li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol><p class="muted">Open it from your home screen before you add your CDs. The home screen app and Safari keep separate shelves.</p>');
    }
  };

  const forms = {
    'edit-cd': async f => {
      const v = f.elements, cd = await shelf.full(f.dataset.cd), pic = v.cover.files[0]; f.querySelector('.btn').disabled = true;
      if (!cd || cd.songs.some(s => !s.blob)) throw fail('One of this CD’s songs is missing. Add the CD again first.');
      const art = pic ? await tidyCover(pic) : cd.cover; if (pic && !art) { f.querySelector('.btn').disabled = false; throw fail('That picture can’t be used. Try a JPG or PNG.'); }
      await shelf.put({ ...cd, title: v.title.value.trim() || cd.title, artist: v.artist.value.trim() || cd.artist, year: +v.year.value || null, cover: art });
      await load(); closeModal(); render(); toast('Saved');
    },
    share: async (f, how) => {
      const name = f.elements.name.value.trim(), picked = new Set([...f.querySelectorAll('[name=cd]:checked')].map(i => i.value)), list = cds.filter(c => picked.has(c.id));
      if (!name) return; if (!list.length) return toast('Tick at least one CD to share.');
      prefs.shareName = name; prefs.shareHide = cds.filter(c => !picked.has(c.id)).map(c => c.id); savePrefs();
      if (how === 'file') { toast('Making the file…', 60000); await save(await share.file(name, list), 'shelf.json'); return toast('shelf.json is in your downloads'); }
      const link = await share.visitLink(name, list), out = $('#share-out'); if (!out) return;
      out.innerHTML = `<input class="input" readonly aria-label="Your link" style="width:100%;margin-top:14px">${link.length > 2000 ? `<p class="muted" style="margin:10px 0 0">This link is long (${link.length.toLocaleString()} characters), and some chat apps cut long links short. If it doesn’t open for your friend, send the file instead.</p>` : ''}`;
      const box = $('input', out); box.value = link; box.select();
      const ok = await navigator.clipboard?.writeText(link).then(() => true, () => false) || document.execCommand('copy');
      toast(ok ? 'Link copied. Paste it to a friend.' : 'Copy the link from the box.');
    },
    visit: async f => { const to = share.route(f.elements.where.value); if (!to) return toast('That isn’t a player link or an https:// address.', 6000); visit = {}; if (location.hash === to) render(); else location.hash = to; },
    'rename-friend': async f => { const x = friendById(f.dataset.friend), name = f.elements.name.value.trim(); if (!name) return; x.shelf.name = name; await saveFriend(x); closeModal(); render(); },
    'rename-mix': async f => { const m = mixOf(f), name = f.elements.name.value.trim(); if (!name) return; m.name = name.slice(0, 60); await saveMix(m); closeModal(); render(); },
    'new-mix': async f => {
      const name = f.elements.name.value.trim(); if (!name) return;
      const ref = f.dataset.cd ? [{ cdId: f.dataset.cd, idx: +f.dataset.idx }] : [], m = newMix(name, ref);
      await saveMix(m);
      if (ref.length) { closeModal(); toast(`Added to “${m.name}”`); if (route()[0] === 'mixtapes') render(); } else render();
    },
    'mix-songs': async f => {
      const m = mixOf(f), picks = [...f.querySelectorAll('input:checked:not(:disabled)')].map(i => ({ cdId: i.value, idx: +i.dataset.idx }));
      if (picks.length) { m.songs.push(...picks); await saveMix(m); }
      closeModal(); render(); if (picks.length) toast(`${plural(picks.length, 'song')} added`);
    }
  };

  async function restore(file) {
    let b; try { b = JSON.parse(await file.text()); } catch { /* handled below */ }
    if (b?.format !== 'cdcenter-player-backup' || !Array.isArray(b.mixtapes)) return toast('That isn’t a player backup file.', 6000);
    let n = 0;
    for (const m of b.mixtapes.slice(0, 1000)) {
      if (typeof m?.name !== 'string' || !m.name.trim() || !Array.isArray(m.songs) || mixes.some(x => x.id === m.id)) continue; // already here
      const songs = m.songs.filter(r => typeof r?.cdId === 'string' && Number.isInteger(r.idx) && r.idx >= 0).map(r => ({ cdId: r.cdId, idx: r.idx }));
      await saveMix({ ...newMix(m.name, songs), id: typeof m.id === 'string' ? m.id.slice(0, 80) : uid(), created: +m.created || Date.now() }); n++;
    }
    let kept = 0;
    for (const f of Array.isArray(b.friends) ? b.friends.slice(0, 500) : []) try {
      if (typeof f?.id !== 'string' || friendById(f.id)) continue;
      await shelf.putFriend({ id: f.id.slice(0, 80), url: typeof f.url === 'string' && share.route(f.url) ? f.url : null, shelf: share.check({ ...f.shelf, format: 'cdcenter-shelf' }), checked: 0, fresh: [] }); kept++;
    } catch { /* damaged: leave it out */ }
    const p = b.prefs;
    if (p && typeof p === 'object') prefs = { ...prefs, theme: p.theme === 'custom' || THEMES.some(t => t[0] === p.theme) ? p.theme : prefs.theme, colors: p.colors && typeof p.colors === 'object' ? p.colors : prefs.colors, scanlines: p.scanlines !== false, pixelText: p.pixelText !== false };
    savePrefs(); await load(); paint(); render();
    toast(n || kept ? [n && plural(n, 'mixtape'), kept && plural(kept, 'friend')].filter(Boolean).join(' and ') + ' added' : 'Everything in that backup is already here');
  }

  // ---------- events ----------
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (el) return Promise.resolve(actions[el.dataset.action]?.(el)).catch(err => problem(err, 'That didn’t work. Try again.'));
    if (e.target.id === 'modal') return closeModal();
    const bar = e.target.closest('.player .bar');
    if (bar && np) { const r = bar.getBoundingClientRect(); seek((e.clientX - r.left) / r.width * np.dur); }
  });
  document.addEventListener('submit', e => { e.preventDefault(); const f = forms[e.target.dataset.form]; if (f) f(e.target, e.submitter?.value).catch(err => problem(err, 'That couldn’t be saved. Try again.')); });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'files') { const list = [...t.files]; t.value = ''; addFiles(list.map(file => ({ file, dir: '' }))); }
    else if (t.matches('[data-shelf-file]')) { const f = t.files[0]; t.value = ''; if (f) f.text().then(share.read).then(s => { visit = { key: '#/visit/file', url: null, shelf: s }; location.hash = '#/visit/file'; }).catch(err => problem(err, 'That file couldn’t be opened.')); }
    else if (t.matches('[data-restore]')) { const f = t.files[0]; t.value = ''; if (f) restore(f).catch(err => problem(err, 'That backup couldn’t be opened.')); }
    else if (t.dataset.pref) { prefs[t.dataset.pref] = t.checked; savePrefs(); paint(); }
    else if (t.matches('[data-color]')) render();
  });
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.matches('[data-color]')) { prefs.colors = { ...currentColors(), [t.name]: t.value }; prefs.theme = 'custom'; savePrefs(); paint(); }
    if (t.id === 'search') { query = t.value; if (route()[0] === 'shelf' || PAGES.includes(route()[0])) render(); else location.hash = '#/shelf'; }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') return closeModal();
    if (e.target.closest?.('.bar') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); return seek(audio.currentTime + (e.key === 'ArrowLeft' ? -5 : 5)); }
    if (e.key === ' ' && np && !e.target.closest?.('input, button, a, summary, select, textarea')) { e.preventDefault(); toggle(); }
  });
  // on computers the case opens while the mouse is over it
  const hover = matchMedia('(hover: hover) and (pointer: fine)');
  for (const [ev, on] of [['mouseover', true], ['mouseout', false]]) document.addEventListener(ev, e => {
    const s = hover.matches && e.target.closest?.('.slot'); if (s && !(e.relatedTarget && s.contains(e.relatedTarget))) s.classList.toggle('open', on);
  });
  // drop files anywhere on the page
  addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); document.body.classList.add('dropping'); } });
  addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
  addEventListener('drop', e => { if (e.dataTransfer?.files.length) { e.preventDefault(); document.body.classList.remove('dropping'); dropped(e.dataTransfer).then(addFiles).catch(err => problem(err, 'That couldn’t be opened. Try the Add music button.')); } });
  let page = route()[0];
  addEventListener('hashchange', () => {
    const [name, arg] = route();
    if (page !== name && (PAGES.includes(page) || PAGES.includes(name))) { query = ''; $('#search').value = ''; } // a search belongs to one shelf
    page = name; closeModal(); render(); $('#view').scrollTop = 0;
    if (name === 'friend' && friendById(arg)) refreshFriend(friendById(arg));
  });
  shelf.onChange(() => load().then(render).catch(console.error));

  if ('serviceWorker' in navigator && !APP) navigator.serviceWorker.register('sw.js').catch(() => { /* still plays, just not offline */ });
  paint();
  (APP ? APP.info().then(i => { disk = i; }) : Promise.resolve()).then(load).then(render).catch(e => {
    console.error(e);
    $('#view').innerHTML = empty(APP ? 'The music folder couldn’t be opened. Close the player and try again.' : 'This browser isn’t letting the player save music. Private windows often block it, so try a normal window.');
  });
})();
