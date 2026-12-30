/* SPDX-License-Identifier: GPL-3.0-or-later
   Reads the labels inside a song file: title, artist, album, track number, year, genre and cover.
     MP3        ID3 v2.2, v2.3, v2.4 and v1
     FLAC       Vorbis comments and picture blocks
     Ogg, Opus  Vorbis comments
     M4A, MP4   iTunes atoms
     WAV        LIST/INFO and ID3 chunks
   Files can come from anywhere, so every length is checked before it's used. A file with
   damaged or missing labels gives back whatever could be read, never an error. */
(() => {
  const MAX = 32 * 1024 * 1024; // most label data to read from one song (big covers live in here)
  const latin = b => new TextDecoder('windows-1252').decode(b);
  const utf8 = b => new TextDecoder().decode(b);
  const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
  const u32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  const u32le = (b, i) => ((b[i + 3] << 24) | (b[i + 2] << 16) | (b[i + 1] << 8) | b[i]) >>> 0;
  const bytes = async (blob, from, to) => new Uint8Array(await blob.slice(from, Math.min(to, from + MAX, blob.size)).arrayBuffer());

  function picture(data) { // only real JPEG, PNG, WebP or GIF data counts as a cover
    if (!data || data.length < 12) return null;
    const type = data[0] === 0xff && data[1] === 0xd8 ? 'image/jpeg' : ascii(data, 1, 3) === 'PNG' ? 'image/png'
      : ascii(data, 0, 4) === 'RIFF' && ascii(data, 8, 4) === 'WEBP' ? 'image/webp' : ascii(data, 0, 3) === 'GIF' ? 'image/gif' : '';
    return type ? new Blob([data], { type }) : null;
  }
  function set(out, key, value) {
    const v = String(value ?? '').split('\0')[0].trim().slice(0, 200);
    if (!v || out[key]) return;
    if (key === 'track' || key === 'disc') out[key] = parseInt(v, 10) || 0;
    else if (key === 'year') out[key] = +(/\d{4}/.exec(v)?.[0] || 0);
    else if (key === 'genre') out[key] = v.replace(/^(\(\d+\))+/, '').replace(/^\d+$/, '').slice(0, 60);
    else out[key] = v;
  }
  function setCover(out, data, front) { if (!out.cover || (front && !out.front)) { const p = picture(data); if (p) { out.cover = p; out.front = front; } } }

  // ---------- ID3 (MP3, and sometimes WAV) ----------
  const ID3 = { TIT2: 'title', TPE1: 'artist', TPE2: 'albumArtist', TALB: 'album', TRCK: 'track', TPOS: 'disc', TDRC: 'year', TYER: 'year', TCON: 'genre',
    TT2: 'title', TP1: 'artist', TP2: 'albumArtist', TAL: 'album', TRK: 'track', TPA: 'disc', TYE: 'year', TCO: 'genre' };
  const seven = (b, i) => ((b[i] & 127) << 21) | ((b[i + 1] & 127) << 14) | ((b[i + 2] & 127) << 7) | (b[i + 3] & 127);
  function unsync(b) { // undoes the 00 that ID3 can add after every FF
    const o = new Uint8Array(b.length); let n = 0;
    for (let i = 0; i < b.length; i++) { o[n++] = b[i]; if (b[i] === 0xff && b[i + 1] === 0) i++; }
    return o.subarray(0, n);
  }
  function id3Text(b) {
    if (b[0] === 1) return b[1] === 0xfe ? new TextDecoder('utf-16be').decode(b.subarray(3)) : new TextDecoder('utf-16le').decode(b.subarray(b[1] === 0xff ? 3 : 1));
    return b[0] === 2 ? new TextDecoder('utf-16be').decode(b.subarray(1)) : b[0] === 3 ? utf8(b.subarray(1)) : latin(b.subarray(1));
  }
  function id3Picture(b, old) { // text kind, image kind, picture type, description, then the picture
    let p = 1;
    if (old) p = 4; else { while (p < b.length && b[p]) p++; p++; }
    const front = b[p++] === 3, wide = b[0] === 1 || b[0] === 2;
    if (wide) { while (p + 1 < b.length && (b[p] || b[p + 1])) p += 2; p += 2; } else { while (p < b.length && b[p]) p++; p++; }
    return [b.subarray(p), front];
  }
  const id3Size = h => ascii(h, 0, 3) === 'ID3' && h[3] >= 2 && h[3] <= 4 ? 10 + seven(h, 6) : 0;
  function id3(tag, out) {
    const v = tag[3], flags = tag[5]; let b = tag.subarray(10, id3Size(tag));
    if (flags & 0x80 && v < 4) b = unsync(b);
    let p = 0; if (flags & 0x40 && v > 2) p = v === 4 ? seven(b, 0) : 4 + u32(b, 0);
    const idLen = v === 2 ? 3 : 4, head = v === 2 ? 6 : 10;
    const frameAt = i => i >= b.length || !b[i] || /^[A-Z0-9]+$/.test(ascii(b, i, idLen));
    while (p + head < b.length && b[p]) {
      const id = ascii(b, p, idLen);
      let len = v === 2 ? (b[p + 3] << 16) | (b[p + 4] << 8) | b[p + 5] : v === 4 ? seven(b, p + 4) : u32(b, p + 4);
      if (v === 4 && len > 127 && !frameAt(p + 10 + len) && frameAt(p + 10 + u32(b, p + 4))) len = u32(b, p + 4); // some programs write v2.4 sizes the v2.3 way
      if (!len || p + head + len > b.length) break;
      let d = b.subarray(p + head, p + head + len); const f = v === 2 ? 0 : b[p + 9];
      p += head + len;
      if (v === 4 ? f & 0x0c : f & 0xc0) continue; // compressed or locked
      if (v === 4) { if (f & 1) d = d.subarray(4); if (f & 2 || flags & 0x80) d = unsync(d); }
      if (ID3[id]) set(out, ID3[id], id3Text(d));
      else if (id === 'APIC' || id === 'PIC') setCover(out, ...id3Picture(d, id === 'PIC'));
    }
  }
  async function id3v1(blob, out) {
    if (blob.size < 128) return;
    const b = await bytes(blob, blob.size - 128, blob.size); if (ascii(b, 0, 3) !== 'TAG') return;
    set(out, 'title', latin(b.subarray(3, 33))); set(out, 'artist', latin(b.subarray(33, 63))); set(out, 'album', latin(b.subarray(63, 93))); set(out, 'year', latin(b.subarray(93, 97)));
    if (!b[125] && b[126]) set(out, 'track', b[126]);
  }

  // ---------- FLAC, Ogg and Opus ----------
  const VORBIS = { TITLE: 'title', ARTIST: 'artist', ALBUMARTIST: 'albumArtist', 'ALBUM ARTIST': 'albumArtist', ALBUM: 'album', TRACKNUMBER: 'track', DISCNUMBER: 'disc', DATE: 'year', YEAR: 'year', GENRE: 'genre' };
  function flacPicture(b, out) {
    let p = 8 + u32(b, 4); p += 4 + u32(b, p) + 16;
    if (p + 4 <= b.length) setCover(out, b.subarray(p + 4, p + 4 + u32(b, p)), u32(b, 0) === 3);
  }
  function vorbis(b, out) {
    let p = 4 + u32le(b, 0); const n = Math.min(u32le(b, p), 5000); p += 4;
    for (let i = 0; i < n && p + 4 <= b.length; i++) {
      const len = u32le(b, p); p += 4; if (p + len > b.length) return;
      const line = b.subarray(p, p + len), eq = line.indexOf(61); p += len; if (eq < 1) continue;
      const key = ascii(line, 0, Math.min(eq, 40)).toUpperCase();
      if (VORBIS[key]) set(out, VORBIS[key], utf8(line.subarray(eq + 1)));
      else if (key === 'METADATA_BLOCK_PICTURE') flacPicture(Uint8Array.from(atob(latin(line.subarray(eq + 1)).trim()), c => c.charCodeAt(0)), out);
    }
  }
  async function flac(blob, at, out) {
    for (let p = at + 4, i = 0; i < 200; i++) {
      const h = await bytes(blob, p, p + 4); if (h.length < 4) return;
      const kind = h[0] & 127, len = (h[1] << 16) | (h[2] << 8) | h[3];
      if (kind === 4) vorbis(await bytes(blob, p + 4, p + 4 + len), out);
      else if (kind === 6) flacPicture(await bytes(blob, p + 4, p + 4 + len), out);
      if (h[0] & 128) return;
      p += 4 + len;
    }
  }
  async function ogg(blob, out) { // the labels are the second packet, which can run over many pages
    const b = await bytes(blob, 0, blob.size), parts = []; let packet = 0;
    for (let p = 0; p + 27 <= b.length && ascii(b, p, 4) === 'OggS';) {
      const count = b[p + 26]; let at = p + 27 + count;
      for (let i = 0; i < count; i++) {
        const len = b[p + 27 + i]; if (packet === 1) parts.push(b.subarray(at, at + len)); at += len;
        if (len < 255 && ++packet === 2) {
          const all = new Uint8Array(parts.reduce((n, x) => n + x.length, 0)); let n = 0; for (const x of parts) { all.set(x, n); n += x.length; }
          if (ascii(all, 0, 8) === 'OpusTags') vorbis(all.subarray(8), out); else if (ascii(all, 1, 6) === 'vorbis') vorbis(all.subarray(7), out);
          return;
        }
      }
      p = at;
    }
  }

  // ---------- M4A ----------
  const ATOMS = { '\xa9nam': 'title', '\xa9ART': 'artist', aART: 'albumArtist', '\xa9alb': 'album', '\xa9day': 'year', '\xa9gen': 'genre' };
  function* atoms(b, from = 0, to = b.length) {
    for (let p = from; p + 8 <= to;) { const len = u32(b, p); if (len < 8 || p + len > to) return; yield [ascii(b, p + 4, 4), p + 8, p + len]; p += len; }
  }
  function inside(b, path, from, to) {
    for (const [name, a, z] of atoms(b, from, to)) if (name === path[0]) { const start = name === 'meta' ? a + 4 : a; return path.length > 1 ? inside(b, path.slice(1), start, z) : [start, z]; }
    return null;
  }
  async function mp4(blob, out) {
    for (let p = 0, i = 0; p + 8 <= blob.size && i < 1000; i++) {
      const h = await bytes(blob, p, p + 16); let len = u32(h, 0), head = 8;
      if (len === 1) { len = u32(h, 8) * 2 ** 32 + u32(h, 12); head = 16; } else if (len === 0) len = blob.size - p;
      if (len < head) return;
      if (ascii(h, 4, 4) === 'moov') {
        const b = await bytes(blob, p + head, p + len), list = inside(b, ['udta', 'meta', 'ilst']); if (!list) return;
        for (const [name, a, z] of atoms(b, ...list)) for (const [kind, from, to] of atoms(b, a, z)) {
          if (kind !== 'data' || to - from < 8) continue;
          const d = b.subarray(from + 8, to);
          if (ATOMS[name]) set(out, ATOMS[name], utf8(d)); else if (name === 'trkn') set(out, 'track', d[3] | (d[2] << 8)); else if (name === 'disk') set(out, 'disc', d[3] | (d[2] << 8));
          else if (name === 'covr') setCover(out, d, true);
        }
        return;
      }
      p += len;
    }
  }

  // ---------- WAV ----------
  const INFO = { INAM: 'title', IART: 'artist', IPRD: 'album', ICRD: 'year', IGNR: 'genre', ITRK: 'track' };
  async function wav(blob, out) {
    for (let p = 12, i = 0; p + 8 <= blob.size && i < 1000; i++) {
      const h = await bytes(blob, p, p + 12), name = ascii(h, 0, 4), len = u32le(h, 4);
      if (/^id3 $/i.test(name)) id3(await bytes(blob, p + 8, p + 8 + len), out);
      else if (name === 'LIST' && ascii(h, 8, 4) === 'INFO') {
        const b = await bytes(blob, p + 12, p + 8 + len);
        for (let q = 0; q + 8 <= b.length;) { const n = u32le(b, q + 4), key = INFO[ascii(b, q, 4)]; if (key) set(out, key, utf8(b.subarray(q + 8, q + 8 + n))); q += 8 + n + (n & 1); }
      }
      p += 8 + len + (len & 1);
    }
  }

  // Gives back { title, artist, albumArtist, album, track, disc, year, genre, cover }, with only what the file has
  async function readTags(blob) {
    const out = {};
    try {
      const h = await bytes(blob, 0, 16), lead = id3Size(h);
      if (lead) id3(await bytes(blob, 0, lead), out);
      const start = lead ? await bytes(blob, lead, lead + 16) : h;
      if (ascii(start, 0, 4) === 'fLaC') await flac(blob, lead, out);
      else if (ascii(h, 0, 4) === 'OggS') await ogg(blob, out);
      else if (ascii(h, 4, 4) === 'ftyp') await mp4(blob, out);
      else if (ascii(h, 0, 4) === 'RIFF' && ascii(h, 8, 4) === 'WAVE') await wav(blob, out);
      else if (!out.title) await id3v1(blob, out);
    } catch { /* damaged labels: keep what was read */ }
    delete out.front;
    return out;
  }
  window.CDTags = { readTags, picture };
})();
