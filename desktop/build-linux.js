/* SPDX-License-Identifier: GPL-3.0-or-later
   Makes the two Linux downloads (works on Windows too). Run "npm run linux".
     CD-Center-Player.deb      Ubuntu, Debian, Mint, Pop!_OS…
     CD-Center-Player.tar.gz   everything else, with a small install.sh
   The archives are written here directly so Linux file permissions are right even when built on Windows. */
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib'), { execSync } = require('node:child_process');
const pkg = require('./package.json'), NAME = 'cd-center-player';
const out = path.join(__dirname, '..', 'downloads'), app = path.join(__dirname, 'dist', 'linux-unpacked');
require('./copy-web.js');
execSync('npx electron-builder --linux dir --x64 --publish never', { cwd: __dirname, stdio: 'inherit' });

// ---------- a small .tar writer ----------
function header(name, { mode, size = 0, type = '0' }) {
  if (Buffer.byteLength(name) > 100) throw new Error('Path too long: ' + name);
  const b = Buffer.alloc(512), oct = (v, at, len) => b.write(v.toString(8).padStart(len - 1, '0') + '\0', at);
  b.write(name, 0); oct(mode, 100, 8); oct(0, 108, 8); oct(0, 116, 8); oct(size, 124, 12); oct(Math.floor(Date.now() / 1000), 136, 12);
  b.write('        ', 148); b.write(type, 156); b.write('ustar\0' + '00', 257); b.write('root', 265); b.write('root', 297);
  b.write(b.reduce((n, x) => n + x, 0).toString(8).padStart(6, '0') + '\0 ', 148); return b;
}
function tar(entries) {
  const parts = [], dirs = new Set();
  const mkdir = d => { if (d === '.' || d === './' || dirs.has(d)) return; mkdir(path.posix.dirname(d)); dirs.add(d); parts.push(header(d + '/', { mode: 0o755, type: '5' })); };
  for (const [name, data, mode = 0o644] of entries) {
    mkdir(path.posix.dirname(name)); const buf = Buffer.from(data);
    parts.push(header(name, { mode, size: buf.length }), buf, Buffer.alloc((512 - buf.length % 512) % 512));
  }
  return zlib.gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)]), { level: 9 });
}
function appFiles(to, sandboxMode) {
  const list = [];
  (function walk(dir, rel) {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name), r = rel + f.name;
      if (f.isDirectory()) walk(p, r + '/');
      else list.push([to + r, fs.readFileSync(p), f.name === 'chrome-sandbox' ? sandboxMode : [NAME, 'chrome_crashpad_handler'].includes(r) ? 0o755 : 0o644]);
    }
  })(app, '');
  if (!list.some(e => e[0] === to + NAME)) throw new Error('The Linux app folder has no ' + NAME);
  return list;
}

const icon = fs.readFileSync(path.join(__dirname, '..', 'web', 'icons', 'icon-512.png'));
const desktopFile = exec => `[Desktop Entry]\nType=Application\nName=CD Center Player\nComment=${pkg.description}\nExec=${exec}\nIcon=${NAME}\nTerminal=false\nCategories=AudioVideo;Audio;Player;\nStartupWMClass=${NAME}\n`;

// ---------- .deb ----------
const inDeb = [...appFiles(`./opt/${NAME}/`, 0o4755), // lets the app's safety sandbox start on Ubuntu 24.04 and newer
  [`./usr/share/applications/${NAME}.desktop`, desktopFile(`/opt/${NAME}/${NAME}`)], [`./usr/share/icons/hicolor/512x512/apps/${NAME}.png`, icon]];
const refresh = '#!/bin/sh\ncommand -v update-desktop-database >/dev/null && update-desktop-database -q /usr/share/applications || true\ncommand -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -qtf /usr/share/icons/hicolor || true\nexit 0\n';
const control = `Package: ${NAME}\nVersion: ${pkg.version}\nArchitecture: amd64\nMaintainer: ${pkg.author}\nInstalled-Size: ${Math.ceil(inDeb.reduce((n, e) => n + e[1].length, 0) / 1024)}\nDepends: libgtk-3-0 | libgtk-3-0t64, libnotify4, libnss3, libxss1, libxtst6, xdg-utils, libatspi2.0-0 | libatspi2.0-0t64, libuuid1, libsecret-1-0, libgbm1, libasound2 | libasound2t64\nSection: sound\nPriority: optional\nDescription: CD Center Player\n ${pkg.description}\n`;
const ar = files => Buffer.concat([Buffer.from('!<arch>\n'), ...files.flatMap(([n, d]) => [Buffer.from(n.padEnd(16) + String(Math.floor(Date.now() / 1000)).padEnd(12) + '0     0     100644  ' + String(d.length).padEnd(10) + '`\n'), d, Buffer.alloc(d.length % 2, '\n')])]);
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'CD-Center-Player.deb'), ar([['debian-binary', Buffer.from('2.0\n')],
  ['control.tar.gz', tar([['./control', control], ['./postinst', refresh, 0o755], ['./postrm', refresh, 0o755]])], ['data.tar.gz', tar(inDeb)]]));

// ---------- .tar.gz ----------
const install = `#!/bin/sh
# Installs CD Center Player for your user only (no admin password). "./install.sh --remove" takes it off again.
# Your music in the CD Center folder is never touched.
set -e
DATA="\${XDG_DATA_HOME:-$HOME/.local/share}"; APP="$DATA/${NAME}"; MENU="$DATA/applications"; ICONS="$DATA/icons/hicolor/512x512/apps"
rm -rf "$APP"; rm -f "$MENU/${NAME}.desktop" "$ICONS/${NAME}.png"
if [ "$1" = "--remove" ]; then echo "CD Center Player was removed. Your music is still there."; exit 0; fi
cd "$(dirname "$0")"
mkdir -p "$APP" "$MENU" "$ICONS"
cp -R app/. "$APP/"; cp icon.png "$ICONS/${NAME}.png"
cat > "$MENU/${NAME}.desktop" <<END
${desktopFile(`"$APP/${NAME}"`)}END
command -v update-desktop-database >/dev/null && update-desktop-database -q "$MENU" || true
echo "Installed. Open CD Center Player from your apps menu."
`;
fs.writeFileSync(path.join(out, 'CD-Center-Player.tar.gz'), tar([['CD-Center-Player/install.sh', install, 0o755], ['CD-Center-Player/icon.png', icon], ...appFiles('CD-Center-Player/app/', 0o755)]));
console.log('Made CD-Center-Player.deb and CD-Center-Player.tar.gz in downloads/');
