/* SPDX-License-Identifier: GPL-3.0-or-later
   Copies the player into web/ so the installer can pack it. Run by "npm run installer" and "npm run linux". */
const fs = require('node:fs'), path = require('node:path');
const to = path.join(__dirname, 'web');
fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(path.join(__dirname, '..', 'web'), to, { recursive: true, filter: f => path.basename(f) !== 'sw.js' });
fs.copyFileSync(path.join(__dirname, '..', 'LICENSE'), path.join(to, 'LICENSE'));
