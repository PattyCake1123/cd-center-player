// SPDX-License-Identifier: GPL-3.0-or-later
// Runs the player's page scripts in Node, with just enough of a browser for them to load
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
module.exports = (files, page = { origin: 'https://me.example', pathname: '/player/' }) => {
  const box = { Blob, Response, TextEncoder, TextDecoder, CompressionStream, DecompressionStream, URL, atob, btoa, crypto, location: page, setTimeout, console, Uint8Array, fetch: (...a) => box.fetchFake(...a) };
  box.window = box; vm.createContext(box);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'web', f), 'utf8'), box, { filename: f });
  return box;
};
