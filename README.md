# FolioPlayer

A calm, local-first music player. Plain HTML/CSS/JS + GSAP, no build step. Runs as a PWA on desktop and as an Android app (Capacitor).

## Struktur
- `public/` — app web (PWA). Ini juga isi APK Android.
- `android/` — proyek Android (Capacitor). Kode native nanti ditaruh di sini.
- `.github/workflows/` — CI, deploy web ke Firebase, rilis APK, CodeQL.
- Setup GitHub, Firebase dan kunci APK: lihat [`docs/SETUP-GITHUB.md`](docs/SETUP-GITHUB.md).

## Rilis versi baru
Versi ditulis di dua tempat yang harus sama: `public/js/version.js` dan `version` di `package.json`. CI menolak kalau berbeda.
1. Tambahkan entri baru di paling atas `FOLIO_RELEASES` (version, date, new, fixed), lalu samakan `package.json`.
2. Merge ke `main` → web otomatis ter-deploy ke `https://folioplayer.web.app`.
3. Untuk APK: `git tag v1.0.3 && git push origin v1.0.3` → GitHub membangun APK bertanda tangan dan memasangnya di Releases.

**PC (PWA):** app yang sudah ter-install memperbarui dirinya sendiri. Service worker mendeteksi `version.js` berubah,
user melihat toast "Reload", lalu popup "What's new". Perubahan nama, ikon atau warna di manifest diterapkan Chrome
sendiri, biasanya dalam satu sampai dua hari.

**Android (APK):** update dipasang dari APK baru di GitHub Releases. APK tidak memakai service worker, supaya
versi lama tidak tertinggal di cache.

Deploy manual dari PC masih bisa (`firebase deploy --only hosting`), tapi jalur utama sekarang lewat GitHub.

## Catatan
- Anti-duplikat: lagu dianggap sama kalau MD5 audio FLAC-nya sama, ukuran + durasinya sama (salinan file), atau artis + album + judul + nomor track sama dengan durasi selisih maks. 2 detik (format lain). Yang tampil versi terbaik (lossless dan resolusi tertinggi dulu). Bisa dimatikan di Settings.
- Folio Engine (`js/engine.js`, `js/romaji.js`): cari lirik lewat LRCLIB, simpan lirik di perangkat, info lagu, export/import lirik (JSON), romaji offline.
- Kamus romaji (kuromoji + IPADIC, sekitar 18 MB) ada di `public/vendor/kuromoji/`, ikut di-deploy, dan disimpan di cache terpisah (`folio-dict-v1`) supaya tidak diunduh ulang setiap update. Lisensi: `vendor/kuromoji/LICENSE-2.0.txt` dan `NOTICE.md`.
- Search: tekan `/` atau Ctrl/Cmd+K, ketik, lalu Enter langsung memutar.
- Player hanya berjalan sebagai app yang ter-install. Di tab browser selalu muncul halaman install.
- Untuk pengembangan saja: di `localhost` atau `127.0.0.1`, `?app` membuka player tanpa install (`?web` kembali). Di alamat publik ini tidak berlaku.
- Format: FLAC (tag, cover, 16/24-bit, sample rate), MP3 (ID3v2), Ogg/Opus, WAV. M4A diputar dengan nama file sebagai judul.
- Lirik: tag LYRICS/UNSYNCEDLYRICS (FLAC/Ogg), USLT (MP3), atau file `.lrc` dengan nama sama di folder yang sama. Format LRC bertimestamp tampil tersinkron.
- Cover: gambar di dalam file, atau `cover.jpg` / `folder.jpg` / `front.jpg` di folder album.
- Lokal untuk tes: `cd public && python3 -m http.server 8765` lalu buka `http://localhost:8765/?app`.
