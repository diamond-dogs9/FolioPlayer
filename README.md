# FolioPlayer

A calm, local-first music player. Plain HTML/CSS/JS + GSAP, no build step. Runs as a PWA on desktop and as an Android app (Capacitor).

## Structure
Two parts, as in the app:
- **Folio Engine** — `public/js/FolioEngine/`: library, player, metadata, lyrics (`lyrics.js`), playlists (`playlists.js`), Latin letters for lyrics in 28 languages (`romaji.js`, `translit.js`; the Japanese dictionary ships with the app, the Mandarin pinyin-pro dictionary is downloaded on request), waveform. Shared by desktop and Android.
- **Folio Engine is split into four modules** (the names shown in Settings):
  - **FolioTranscript** — lyrics: `lyrics.js`, `karaoke.js` (ImLyrics), `translate.js`, `romaji.js`, `translit.js`. Translate (rebuilt in v2.2.6): press to start, hold to turn it off; below it hang English, Indonesian and Latin. All translation uses the browser's built-in on-device translator (no server): the song's language comes from its script (romaji.js) or its words, one request at a time, a result that comes back unchanged is never kept, and good results are cached on the device. Lyrics can be scrolled in Now Playing and ImConcert.
  - **FolioAudio** — `audio.js`: the shared sound path after ReplayGain and fades. Two paths leave the bus and are always connected (straight to the speakers, and the EQ → ImConcert → limiter chain); switching paths only moves gains and never disconnects anything. 10-band graphic EQ (BiquadFilterNode) and a parametric EQ (up to 20 filters, import/export of Equalizer APO, Squiglink and AutoEQ text). 14 presets, each with a published source (AOSP and Winamp, see the comments in `audio.js`), plus the user's own presets; automatic preamp from the real peak of the curve. Limiter built from native nodes (fast compressor + waveshaper at −1 dBFS). Music runs in a `playback` AudioContext (large buffer), capped at 96 kHz; interface sounds use their own `interactive` context (`sounds.js`).
  - **FolioSnL** — `concert.js`: ImConcert, Live and Space as one effect, built only from native browser nodes (running on the real-time audio thread). Five venues, each with room tone, Space (crossfeed with interaural delay and head shadow, plus stage width), early reflections and a Freeverb-style tail (damped combs + allpasses). Each venue's level is calibrated once per device and sample rate (pink noise, offline, stored on the device).
  - **FolioLibrary** — `library.js`, `meta.js` (reads tags), `tagwrite.js` (writes tags, lyrics and covers into FLAC, ID3, MP4, Ogg and WAV; the sound is always copied, never re-encoded, and every planned file is read back before it is written), `files.js` (permission, waiting while a song plays, deleting), tag editor, `history.js` (Yourself), `online.js` (artist info, tag search).
- **Folio Engine M** — Android only:
  - `public/js/FolioEngineM/music.js`: the phone's music wrapped like an ordinary folder, excluded folders, native waveform.
  - `public/js/FolioEngineM/playback.js`: bridge to the native player; `player.js` uses it automatically on Android (no EQ or ImConcert on Android yet).
  - `android/.../FolioEngineM.java`: the music list and basic tags from MediaStore (read-only), and waveform decoding with MediaCodec. The first scan shows songs at once from MediaStore tags, then Folio reads each file itself for lyrics, levels and covers.
  - `android/.../FolioPlaybackService.java`: Media3 ExoPlayer in a media session service: plays with the screen off, notification and lock screen controls, headset/Bluetooth buttons, audio focus. Other apps can only play, pause, skip and seek; they cannot choose what plays.
  - `android/.../FolioPlayback.java`: Capacitor plugin that sends Folio's queue to the service and reports the position back.
  - `android/.../FolioFiles.java`: the only class that changes or deletes songs, after Android's own dialog, with a journal so a cut-off write can be finished.
  - `android/.../FolioEngineMServer.java`: serves files at `/_folio_media_/<id>` (whole, or a piece with `?r=first-last`) and covers at `/_folio_art_/<id>`.
- `public/js/app.js`, `icons.js`, `sounds.js`, `css/app.css` — the interface, shared by both.
- `.github/workflows/` — CI, web deploy to Firebase, APK release, CodeQL.
- GitHub, Firebase and APK key setup: see [`docs/SETUP-GITHUB.md`](docs/SETUP-GITHUB.md).

## Releasing a new version
The version lives in two places that must match: `public/js/version.js` and `version` in `package.json`. CI fails if they differ.
1. Add a new entry at the top of `FOLIO_RELEASES` (version, date, new, fixed), then update `package.json`.
2. Merge to `main` → the web app deploys to `https://folioplayer.web.app` automatically.
3. For the APK: create the tag `v1.0.3` → GitHub builds a signed APK and publishes it under Releases.
   Releases are immutable, so a tag name can be used only once. To rebuild the same version,
   add a build suffix: `v1.0.3-2`, `v1.0.3-3`. The app still says 1.0.3, and the new APK installs over the old one.
4. Optional Android test build (from v3.0.0 on, Windows and Android are both stable and ship as numbered releases;
   test builds are rarely needed): **Actions → Nightly Android → Run workflow** (on `main`). It counts the next
   `v1.0.3-nightly.N` (1–59) of the version in `version.js`, tags `main` and starts the signed build, which waits for
   your approval as usual. The APK is a GitHub pre-release, never marked "latest"; its versionCode sits just below the
   `v1.0.3` release, so that release installs over it later.
   The website's Android button always points at the newest published APK: every web deploy writes its tag into
   `/js/android.json`, and every published APK starts a web deploy.
5. **Actions → Clean up → Run workflow** deletes draft releases left by a failed publish and branches whose pull request was merged.

Create release tags with `git push` or the API (see `docs/SETUP-GITHUB.md`), never with "Draft a new release" on GitHub:
a tag that has ever had a published release (even a deleted one) can never get another.

**Desktop (PWA):** an installed app updates itself. The service worker notices that `version.js` changed,
the user sees a "Reload" toast, then the "What's new" popup. Changes to the name, icon or colours in the manifest are
applied by Chrome itself, usually within a day or two.

**Android (APK):** updates are installed from a new APK on GitHub Releases. The APK does not use a service worker,
so an old version is never left behind in a cache.

**Web:** a download page (Windows through Edge/Chrome, Android through GitHub). In desktop Firefox the button reads "Open in Firefox": the app runs in the tab or a Firefox web-app window, with limits: the folder has to be chosen again each time (Firefox has no File System Access API) and lyric translation is not available. Any other address goes back to `/`.
There is no web version on phones.

Manual deploys from a computer still work (`firebase deploy --only hosting`), but the main path is through GitHub.

## Notes
- Duplicates: songs count as the same when their FLAC audio MD5 matches, when size + duration match (a copied file), or when artist + album + title + track number match with at most 2 seconds' difference in length (other formats). The best copy is shown (lossless and highest resolution first). This can be turned off in Settings.
- The romaji dictionary (kuromoji + IPADIC, about 18 MB) lives in `public/vendor/kuromoji/`, is deployed with the app and kept in its own cache (`folio-dict-v1`) so it is not downloaded again on every update. Licences: `vendor/kuromoji/LICENSE-2.0.txt` and `NOTICE.md`.
- Search: press `/` or Ctrl/Cmd+K, type, and Enter plays straight away.
- The player only runs as an installed app. A browser tab always shows the install page.
- Development only: on `localhost` or `127.0.0.1`, `?app` opens the player without installing (`?web` goes back). This does not work on the public address.
- Formats: FLAC, MP3 (ID3v2.2–2.4, ID3v1), M4A/AAC/ALAC, Opus and Ogg Vorbis (tags and covers across Ogg pages), WAV (LIST/INFO and id3 chunks), WebM audio (.weba). Formats the browser cannot play (such as AIFF) are left out.
- Lyrics: LYRICS/UNSYNCEDLYRICS tags (FLAC/Ogg), USLT (MP3), or a `.lrc` file with the same name in the same folder. Timestamped LRC is shown in sync.
- Covers: a picture inside the file, or `cover.jpg` / `folder.jpg` / `front.jpg` in the album folder.
- Local testing: `cd public && python3 -m http.server 8765`, then open `http://localhost:8765/?app`.
