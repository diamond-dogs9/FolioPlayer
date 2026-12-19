# FolioPlayer

A calm, local-first music player. Plain HTML/CSS/JS + GSAP, no build step. Runs as a PWA on desktop and as an Android app (Capacitor).

## Struktur
Dua bagian, seperti di app:
- **Folio Engine** — `public/js/FolioEngine/`: library, pemutar, metadata, lirik (`lyrics.js`), playlist (`playlists.js`), huruf Latin untuk lirik 28 bahasa (`romaji.js`, `translit.js`; kamus Jepang ikut terpasang, kamus Mandarin pinyin-pro diunduh atas permintaan), waveform. Dipakai PC dan Android.
- **Folio Engine dibagi empat modul** (nama yang tampil di Settings):
  - **FolioTranscript** — lirik: `lyrics.js`, `karaoke.js` (ImLyrics), `translate.js`, `romaji.js`, `translit.js`. Translate (dibangun ulang di v2.2.6): tekan untuk mulai, tahan untuk mematikan; di bawahnya English, Indonesian dan Latin. Semua terjemahan memakai penerjemah bawaan browser di perangkat ini (tanpa server): bahasa lagu dari aksara (romaji.js) atau kata-katanya, satu permintaan sekaligus, hasil yang tidak berubah tidak disimpan, hasil baik disimpan di perangkat. Lirik bisa di-scroll di Now Playing dan ImConcert.
  - **FolioAudio** — `audio.js`: jalur suara bersama setelah ReplayGain dan fade. Dua jalur dari bus selalu tersambung (langsung ke speaker, dan rantai EQ → ImConcert → limiter); berpindah jalur hanya menggeser gain, tidak pernah mencabut sambungan. EQ grafis 10 band (BiquadFilterNode) dan EQ parametrik (sampai 20 filter, impor/ekspor teks Equalizer APO, Squiglink dan AutoEQ). 14 preset, semuanya punya sumber terbit (AOSP dan Winamp, lihat komentar di `audio.js`), plus preset milik pengguna; preamp otomatis dari puncak kurva yang sebenarnya. Limiter dari node bawaan (compressor cepat + waveshaper di −1 dBFS). Musik di AudioContext `playback` (buffer besar), dibatasi 96 kHz; suara antarmuka di context `interactive` sendiri (`sounds.js`).
  - **FolioSnL** — `concert.js`: ImConcert, Live dan Space sebagai satu efek, hanya dari node bawaan browser (berjalan di thread audio real-time). Lima venue; masing-masing: nada ruangan, Space (crossfeed dengan jeda antar-telinga dan bayangan kepala, plus lebar panggung), pantulan awal, dan ekor gaya Freeverb (comb teredam + allpass). Level tiap venue dikalibrasi sendiri sekali per perangkat dan sample rate (pink noise, offline, disimpan di perangkat).
  - **FolioLibrary** — `library.js`, `meta.js`, tag editor, `history.js` (Yourself), `online.js` (info artis).
- **Folio Engine M** — bagian Android saja:
  - `public/js/FolioEngineM/music.js`: musik di ponsel dibungkus seperti folder biasa, exclude folder, waveform native.
  - `public/js/FolioEngineM/playback.js`: jembatan ke pemutar native; `player.js` memakainya otomatis di Android (EQ dan ImConcert belum ada di Android).
  - `android/.../FolioEngineM.java`: daftar musik dan tag dasar dari MediaStore (read-only) dan decode waveform dengan MediaCodec. Scan pertama langsung menampilkan lagu dari tag MediaStore, lalu Folio membaca file-nya sendiri untuk lirik, level dan cover.
  - `android/.../FolioPlaybackService.java`: Media3 ExoPlayer di media session service: jalan dengan layar mati, notifikasi dan lock screen, tombol headset/Bluetooth, audio focus. App lain hanya bisa play/pause/skip/seek, tidak bisa memilih lagu.
  - `android/.../FolioPlayback.java`: plugin Capacitor yang mengirim antrian dari Folio ke service dan melaporkan posisi.
  - `android/.../FolioEngineMServer.java`: menyajikan file di `/_folio_media_/<id>` (dengan byte range) dan cover di `/_folio_art_/<id>`.
- `public/js/app.js`, `icons.js`, `sounds.js`, `css/app.css` — tampilan, sama untuk keduanya.
- `.github/workflows/` — CI, deploy web ke Firebase, rilis APK, CodeQL.
- Setup GitHub, Firebase dan kunci APK: lihat [`docs/SETUP-GITHUB.md`](docs/SETUP-GITHUB.md).

## Rilis versi baru
Versi ditulis di dua tempat yang harus sama: `public/js/version.js` dan `version` di `package.json`. CI menolak kalau berbeda.
1. Tambahkan entri baru di paling atas `FOLIO_RELEASES` (version, date, new, fixed), lalu samakan `package.json`.
2. Merge ke `main` → web otomatis ter-deploy ke `https://folioplayer.web.app`.
3. Untuk APK: buat tag `v1.0.3` → GitHub membangun APK bertanda tangan dan memasangnya di Releases.
   Rilis bersifat immutable, jadi satu nama tag hanya bisa dipakai sekali. Untuk build ulang versi yang sama,
   pakai akhiran build: `v1.0.3-2`, `v1.0.3-3`. Di app tetap tertulis 1.0.3, dan APK baru bisa dipasang di atas yang lama.
4. Android nightly (beta): tag `v1.0.3-nightly.1`, `-nightly.2`, dst. (1–59) → APK bertanda tangan sebagai GitHub
   pre-release, tidak pernah jadi "latest". versionCode-nya sedikit di bawah rilis `v1.0.3`, jadi rilis itu nanti bisa
   dipasang di atasnya. Halaman unduhan mengarah ke tag di `FOLIO_ANDROID_TAG` (`version.js`); samakan dengan tag yang dibuat.
   Buat tag lewat `git push`, jangan lewat "Draft a new release" di GitHub: tag yang pernah punya rilis (walau dihapus) tidak bisa dipakai lagi.

**PC (PWA):** app yang sudah ter-install memperbarui dirinya sendiri. Service worker mendeteksi `version.js` berubah,
user melihat toast "Reload", lalu popup "What's new". Perubahan nama, ikon atau warna di manifest diterapkan Chrome
sendiri, biasanya dalam satu sampai dua hari.

**Android (APK):** update dipasang dari APK baru di GitHub Releases. APK tidak memakai service worker, supaya
versi lama tidak tertinggal di cache.

**Web:** halaman unduhan (Windows lewat Edge/Chrome, Android lewat GitHub). Di Firefox (desktop) tombolnya "Open in Firefox": aplikasi jalan di tab atau jendela web app Firefox, dengan batasan: folder dipilih ulang tiap kali dibuka (Firefox tidak punya File System Access API) dan terjemahan lirik tidak tersedia. Alamat lain apa pun kembali ke `/`.
Di ponsel tidak ada versi web.

Deploy manual dari PC masih bisa (`firebase deploy --only hosting`), tapi jalur utama sekarang lewat GitHub.

## Catatan
- Anti-duplikat: lagu dianggap sama kalau MD5 audio FLAC-nya sama, ukuran + durasinya sama (salinan file), atau artis + album + judul + nomor track sama dengan durasi selisih maks. 2 detik (format lain). Yang tampil versi terbaik (lossless dan resolusi tertinggi dulu). Bisa dimatikan di Settings.
- Folio Engine (`js/engine.js`, `js/romaji.js`): cari lirik lewat LRCLIB, simpan lirik di perangkat, info lagu, export/import lirik (JSON), romaji offline.
- Kamus romaji (kuromoji + IPADIC, sekitar 18 MB) ada di `public/vendor/kuromoji/`, ikut di-deploy, dan disimpan di cache terpisah (`folio-dict-v1`) supaya tidak diunduh ulang setiap update. Lisensi: `vendor/kuromoji/LICENSE-2.0.txt` dan `NOTICE.md`.
- Search: tekan `/` atau Ctrl/Cmd+K, ketik, lalu Enter langsung memutar.
- Player hanya berjalan sebagai app yang ter-install. Di tab browser selalu muncul halaman install.
- Untuk pengembangan saja: di `localhost` atau `127.0.0.1`, `?app` membuka player tanpa install (`?web` kembali). Di alamat publik ini tidak berlaku.
- Format: FLAC, MP3 (ID3v2.2–2.4, ID3v1), M4A/AAC/ALAC, Opus dan Ogg Vorbis (tag dan cover lintas halaman Ogg), WAV (LIST/INFO dan chunk id3), WebM audio (.weba). Format yang tidak bisa diputar browser (mis. AIFF) tidak dimasukkan.
- Lirik: tag LYRICS/UNSYNCEDLYRICS (FLAC/Ogg), USLT (MP3), atau file `.lrc` dengan nama sama di folder yang sama. Format LRC bertimestamp tampil tersinkron.
- Cover: gambar di dalam file, atau `cover.jpg` / `folder.jpg` / `front.jpg` di folder album.
- Lokal untuk tes: `cd public && python3 -m http.server 8765` lalu buka `http://localhost:8765/?app`.
