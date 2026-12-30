# CD Center Player

Turn the music you've downloaded into a shelf of CDs.

![A shelf of CDs in jewel cases, each with its cover and a small paper tag](docs/shelf.png)

Buy an album from Bandcamp, rip an old disc, or dig out that folder from 2009. Drop it in, and it becomes a CD
with its cover on the front. No account, no ads, no tracking, and it all works with no internet.

**[Open the web player](https://pattycake1123.github.io/cd-center-player/)** or get the app from
**[Releases](https://github.com/PattyCake1123/cd-center-player/releases/latest)**:

| | File |
|---|---|
| Windows 10 and 11 | `CD-Center-Player-Setup.exe` |
| Ubuntu, Debian, Mint | `CD-Center-Player.deb` |
| Other Linux | `CD-Center-Player.tar.gz` (unpack it, then run `./install.sh`) |
| Android 10 and newer | `CD-Center-Player.apk` |

The Windows app isn't signed with a paid certificate, so Windows may warn you the first time. Choose **More info**, then
**Run anyway**. You can also build it yourself, below.

## What it does

- **Adds music your way.** Pick a `.zip`, pick songs, or drag in a whole folder. MP3, FLAC, M4A, Ogg, Opus and WAV.
- **Reads what's already there.** Titles, artists, track numbers and cover art come from the files. You can fix anything it gets wrong.
- **Makes mixtapes** from any songs on your shelf, and has a **radio** that shuffles everything you own.
- **Keeps your files yours.** The apps store music in an ordinary folder called `CD Center` in your Music folder. The web
  player stores it in your browser, so use **Settings** to save a backup.
- **Color themes**, or pick your own colors.

<p>
  <img src="docs/cd.png" alt="A CD's page with its track list, playing a song" width="68%">
  <img src="docs/phone.png" alt="The shelf on a phone" width="25%">
</p>

## Sharing shelves with friends

![A friend's shelf, with a tag on the CDs you both have](docs/friend.png)

You can show friends what's on your shelf and look through theirs. **Only the list is shared, never the music.** There is
no server and no account. You choose which CDs are included, and there are three ways to send it:

1. **A link.** The list is packed into the link itself, after the `#`, so it isn't sent to the website that opens it.
   Anyone you give the link to can read the list. Links have no covers.
2. **A file.** `shelf.json` has small covers and song names too. Send it however you like. Friends open it on their Friends page.
3. **An address they can follow.** Put that file online, and friends can check it for new CDs.

### Host your shelf on GitHub Pages

1. In the player, open **Friends**, then **Share my shelf**, then **Save a file with covers**. Name the file `shelf.json`.
2. Make a new public repository on GitHub, choose **Add file**, then **Upload files**, and add it.
3. Send friends the address of the file on GitHub, such as `https://github.com/you/my-shelf/blob/main/shelf.json`.
   They paste it on their Friends page.
4. When you get new CDs, save the file again and upload it over the old one.

That's enough. If you'd like a shorter address, turn on **Settings > Pages** for that repository and use
`https://you.github.io/my-shelf/shelf.json`. Any other website works too, as long as it uses `https://` and lets other
sites read the file (the `Access-Control-Allow-Origin: *` header, which GitHub sends by itself).

A public file can be read by anyone who finds it, so only include a name and CDs you're happy to show.

## Privacy

The player never contacts the internet by itself, with one exception: if you've kept a friend's shelf that has an address,
opening it checks that address for new CDs. The player asks before it contacts a website for the first time. That website can see your
internet address, as with any page you visit.

## Building it yourself

The player is plain HTML, CSS and JavaScript in `web/`, with nothing to compile.

```sh
npx http-server web        # try the web player at http://localhost:8080
node --test                # run the tests (Node 22 or newer)
```

**Windows and Linux** (needs Node):

```sh
cd desktop
npm install
npm start                  # run it
npm run installer          # Windows installer, in downloads/
npm run linux              # both Linux files, in downloads/
```

Run the last two one at a time, because they share a work folder.

**Android** (needs Node, Java 17, and Google's command-line tools with `platforms;android-35` and `build-tools;35.0.1`):

```sh
export JAVA_HOME=/path/to/jdk-17 ANDROID_HOME=/path/to/android-sdk
node android/build.js
```

The first Android build makes a signing key in `CD Center signing key` in your home folder. Keep it private and back it up.

| Folder | What's inside |
|---|---|
| `web/` | The player: `player.js` (pages and playback), `cdfile.js` (CDs, zips and storage), `tags.js` (reading labels and covers), `share.js` (friends' shelves) |
| `desktop/` | The Electron app for Windows and Linux |
| `android/` | The Android app, built with Google's tools and no Gradle |
| `test/` | Tests that need nothing installed but Node |

## Helping out

Bug reports and ideas are welcome in [Issues](https://github.com/PattyCake1123/cd-center-player/issues). If a file won't
import, say what kind it is and where it came from, but please don't attach music you don't own.

## License

[GPL-3.0-or-later](LICENSE). You can use, change and share the player. If you share a changed version, share its source
code under the same license. The fonts in `web/fonts/` are under the [SIL Open Font License](web/fonts/OFL.txt).
