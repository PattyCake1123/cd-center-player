/* SPDX-License-Identifier: GPL-3.0-or-later
   Makes downloads/CD-Center-Player.apk with Google's own tools (no Gradle). Run "node build.js".
   Needs JAVA_HOME (Java 17) and ANDROID_HOME with platforms/android-35 and build-tools/35.0.1.
   "node build.js --debug" makes a test copy that lets Chrome inspect the page, saved next to the normal one. */
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), { execFileSync } = require('node:child_process');
const here = __dirname, site = path.join(here, '..'), debug = process.argv.includes('--debug');
const win = process.platform === 'win32', exe = win ? '.exe' : '', J = n => path.join(process.env.JAVA_HOME || '', 'bin', n + exe);
const tools = path.join(process.env.ANDROID_HOME || '', 'build-tools', '35.0.1'), sdk = path.join(process.env.ANDROID_HOME || '', 'platforms', 'android-35', 'android.jar');
for (const f of [J('javac'), sdk, path.join(tools, 'lib', 'd8.jar')]) if (!fs.existsSync(f)) throw new Error('Not found: ' + f + '\nSet JAVA_HOME and ANDROID_HOME first (see README.md).');
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'] });
const { version } = JSON.parse(fs.readFileSync(path.join(site, 'desktop', 'package.json'), 'utf8')), [a, b, c] = version.split('.').map(Number);

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cdapk-')), web = path.join(tmp, 'assets', 'web'), at = (...p) => path.join(tmp, ...p); // a short path, which the tools need on Windows
  try {
    // the player's own files, the same ones the desktop app packs
    fs.cpSync(path.join(site, 'web'), web, { recursive: true, filter: f => path.basename(f) !== 'sw.js' });
    fs.copyFileSync(path.join(here, 'bridge.js'), path.join(web, 'bridge.js')); fs.copyFileSync(path.join(site, 'LICENSE'), path.join(web, 'LICENSE'));
    let page = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
    const swap = (from, to) => { if (!page.includes(from)) throw new Error('web/index.html changed; update build.js: ' + from); page = page.replace(from, to); };
    swap("connect-src 'self' https:", "connect-src 'self'"); swap('<script src="logo.js">', '<script src="bridge.js"></script>\n  <script src="logo.js">');
    fs.writeFileSync(path.join(web, 'index.html'), page);

    // resources, code, package
    fs.cpSync(path.join(here, 'res'), at('res'), { recursive: true }); fs.mkdirSync(at('res', 'drawable-nodpi')); fs.copyFileSync(path.join(site, 'web', 'icons', 'icon-maskable-512.png'), at('res', 'drawable-nodpi', 'icon_front.png'));
    fs.cpSync(path.join(here, 'src'), at('src'), { recursive: true }); fs.mkdirSync(at('classes')); fs.mkdirSync(at('dex'));
    const aapt = path.join(tools, 'aapt2' + exe);
    run(aapt, 'compile', '--dir', at('res'), '-o', at('res.zip'));
    run(aapt, 'link', '-I', sdk, '--manifest', path.join(here, 'AndroidManifest.xml'), '-o', at('app.apk'), '--java', at('src'), '--min-sdk-version', '29', '--target-sdk-version', '35',
      '--version-code', String(a * 10000 + b * 100 + c), '--version-name', version, ...(debug ? ['--debug-mode'] : []), at('res.zip'));
    const files = (dir, ext) => fs.readdirSync(dir, { recursive: true }).filter(f => f.endsWith(ext)).map(f => path.join(dir, f));
    run(J('javac'), '-encoding', 'UTF-8', '-source', '11', '-target', '11', '-Xlint:-options', '-nowarn', '-classpath', sdk, '-d', at('classes'), ...files(at('src'), '.java'));
    run(J('java'), '-cp', path.join(tools, 'lib', 'd8.jar'), 'com.android.tools.r8.D8', '--release', '--min-api', '29', '--lib', sdk, '--output', at('dex'), ...files(at('classes'), '.class'));
    run(J('jar'), 'ufM', at('app.apk'), '-C', at('dex'), 'classes.dex', '-C', tmp, 'assets'); // added here because aapt2 on Windows writes asset names phones can't find
    run(path.join(tools, 'zipalign' + exe), '-f', '4', at('app.apk'), at('aligned.apk'));

    // The signing key is what lets phones accept updates. Lose it and nobody can update the app.
    // It lives in your user folder, never in the project, so it can't end up online.
    const keys = path.join(os.homedir(), 'CD Center signing key'), store = path.join(keys, 'player.keystore'), pass = path.join(keys, 'password.txt');
    if (!fs.existsSync(store)) {
      fs.mkdirSync(keys, { recursive: true }); fs.writeFileSync(pass, crypto.randomBytes(24).toString('hex'));
      run(J('keytool'), '-genkeypair', '-keystore', store, '-storetype', 'PKCS12', '-storepass:file', pass, '-alias', 'player', '-keyalg', 'RSA', '-keysize', '4096', '-validity', '18250', '-dname', 'CN=CD Center');
      console.log('Made a new signing key in ' + keys + '. Back that folder up somewhere private.');
    }
    const out = path.join(site, 'downloads', debug ? 'test.apk' : 'CD-Center-Player.apk'); fs.mkdirSync(path.dirname(out), { recursive: true });
    run(J('java'), '-jar', path.join(tools, 'lib', 'apksigner.jar'), 'sign', '--ks', store, '--ks-pass', 'file:' + pass, '--ks-key-alias', 'player', '--v4-signing-enabled', 'false', '--out', out, at('aligned.apk'));
    console.log('Made ' + path.relative(site, out) + ', version ' + version);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
