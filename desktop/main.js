/* SPDX-License-Identifier: GPL-3.0-or-later
   CD Center Player for Windows and Linux. Shows the same player as the web version (../web), but keeps
   the music in a real folder (Music\CD Center). The page itself can't reach the internet: only getShelf()
   does, and only to fetch a friend's shelf. */
const { app, BrowserWindow, ipcMain, net, protocol, session, shell } = require('electron');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { openFolder } = require('./folder.js');

const DEV = !app.isPackaged;
const WEB = DEV ? path.join(__dirname, '..', 'web') : path.join(__dirname, 'web'); // copy-web.js fills this one for the installer
const ORIGIN = 'app://cdcenter', HOME = ORIGIN + '/index.html';
if (DEV && process.env.CDC_TEST_DATA) { app.setPath('userData', process.env.CDC_TEST_DATA); app.setPath('downloads', process.env.CDC_TEST_DATA); }

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
app.setAppUserModelId('com.cdcenter.player');

let win = null, shelf = null;

// ---------- friends' shelves (see web/share.js) ----------
const MAX_SHELF = 40e6;
const secure = url => new URL(url).protocol === 'https:';
const getShelf = url => new Promise((done, fail) => {
  if (!secure(url)) throw new Error('Not allowed');
  const req = net.request({ url, credentials: 'omit', cache: 'no-cache', redirect: 'manual' });
  const stop = why => { clearTimeout(timer); fail(new Error(why)); req.abort(); }, timer = setTimeout(stop, 30000, 'too slow');
  req.on('redirect', (_, __, to) => secure(to) ? req.followRedirect() : stop('Not allowed'));
  req.on('error', e => stop(e.message));
  req.on('response', res => {
    if (res.statusCode !== 200) return stop('shelf ' + res.statusCode);
    const parts = []; let size = 0;
    res.on('data', part => { size += part.length; if (size > MAX_SHELF) stop('too big'); else parts.push(part); });
    res.on('end', () => { clearTimeout(timer); done(Buffer.concat(parts).toString('utf8')); });
    res.on('error', e => stop(e.message)); res.on('aborted', () => stop('cut short'));
  });
  req.end();
});

// ---------- the page's files ----------
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', png: 'image/png', webmanifest: 'application/manifest+json', woff2: 'font/woff2' };
const none = () => new Response('Not found', { status: 404 });
const FILES = /^\/([\w-]+\.(html|js|css|webmanifest)|icons\/[\w-]+\.png|fonts\/[\w-]+\.(css|woff2))$/;
function serve(req) {
  const url = new URL(req.url); if (url.host !== 'cdcenter' || !FILES.test(url.pathname)) return none();
  try {
    let data = fs.readFileSync(path.join(WEB, url.pathname));
    if (url.pathname === '/index.html') data = data.toString().replace("connect-src 'self' https:", "connect-src 'self'");
    return new Response(data, { headers: { 'content-type': TYPES[path.extname(url.pathname).slice(1)] } });
  } catch { return none(); }
}

// ---------- what the page may ask for (see preload.js) ----------
const jobs = new Map();
const isText = v => typeof v === 'string';
const handlers = {
  info: async () => { let free = 0; try { const s = await fs.promises.statfs(shelf.root); free = s.bavail * s.bsize; } catch { /* not shown */ } return { folder: shelf.root, free }; },
  cds: () => shelf.list(),
  song: (id, idx) => shelf.song(id, idx),
  begin: async cd => { if (!isText(cd?.id) || !cd.id || !Array.isArray(cd.songs) || !cd.songs.length) throw new Error('bad CD'); const id = crypto.randomUUID(); jobs.set(id, await shelf.begin(cd)); return id; },
  write: (job, i, data) => fs.promises.writeFile(jobs.get(job).songPath(i), Buffer.from(data)),
  cover: (job, type, data) => jobs.get(job).cover(type, Buffer.from(data)),
  finish: async job => { await jobs.get(job).finish(); jobs.delete(job); },
  abort: async job => { await jobs.get(job)?.abort(); jobs.delete(job); },
  remove: id => shelf.remove(id),
  mixtapes: () => shelf.mixtapes(),
  putMix: m => { if (!isText(m?.id)) throw new Error('bad mixtape'); shelf.saveMixtapes([...shelf.mixtapes().filter(x => x.id !== m.id), m]); },
  removeMix: id => shelf.saveMixtapes(shelf.mixtapes().filter(x => x.id !== id)),
  openFolder: () => shell.openPath(shelf.root),
  getShelf
};
for (const [name, fn] of Object.entries(handlers)) ipcMain.handle('cd:' + name, (e, ...args) => {
  if (!e.senderFrame?.url.startsWith(ORIGIN + '/')) throw new Error('Not allowed');
  return fn(...args);
});

function openWindow() {
  win = new BrowserWindow({ width: 1240, height: 820, minWidth: 380, minHeight: 560, backgroundColor: '#1b0e33', title: 'CD Center Player', autoHideMenuBar: true, show: !process.env.CDC_TEST_HIDDEN,
    icon: path.join(WEB, 'icons', 'icon-512.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, devTools: DEV } });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.on('closed', () => { win = null; });
  win.loadURL(HOME);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(async () => {
    protocol.handle('app', serve);
    session.defaultSession.setPermissionRequestHandler((_, __, cb) => cb(false));
    session.defaultSession.on('will-download', (_, item) => { // "Save a copy" and backups go to Downloads
      const dir = app.getPath('downloads'), { name, ext } = path.parse(path.basename(item.getFilename()));
      let file = path.join(dir, name + ext); for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `${name} (${n})${ext}`);
      item.setSavePath(file);
    });
    shelf = openFolder((DEV && process.env.CDC_TEST_FOLDER) || path.join(app.getPath('music'), 'CD Center'), dir => shell.trashItem(dir));
    await shelf.tidy();
    openWindow();
  }).catch(e => { require('electron').dialog.showErrorBox('CD Center Player', 'The music folder couldn’t be opened.\n\n' + e.message); app.quit(); });
}
