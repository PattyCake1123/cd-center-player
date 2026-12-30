/* SPDX-License-Identifier: GPL-3.0-or-later
   The only things the player page can ask the computer to do. */
const { contextBridge, ipcRenderer } = require('electron');
const ask = name => (...args) => ipcRenderer.invoke('cd:' + name, ...args);
const names = ['info', 'cds', 'song', 'begin', 'write', 'cover', 'finish', 'abort', 'remove', 'mixtapes', 'putMix', 'removeMix', 'openFolder', 'getShelf'];
contextBridge.exposeInMainWorld('CDApp', {
  ...Object.fromEntries(names.map(n => [n, ask(n)])),
  kind: process.platform === 'win32' ? 'windows' : 'linux'
});
