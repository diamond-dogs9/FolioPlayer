# Setup GitHub, Firebase dan kunci APK

Dikerjakan sekali saja, urut dari atas. Semua perintah dijalankan di PC Anda, bukan di repo.

---

## 1. Akun GitHub

- Aktifkan **two-factor authentication**, sebaiknya dengan passkey (Settings → Password and authentication).
- Simpan recovery codes di password manager.

## 2. Pengaturan repo (Settings di `diamond-dogs9/FolioPlayer`)

### General
- **Features:** matikan Wiki dan Projects kalau tidak dipakai.
- **Pull Requests:** centang *Automatically delete head branches*.
- **Releases:** aktifkan *Immutable releases*, supaya APK yang sudah terbit tidak bisa diganti diam-diam.

### Actions → General
- **Actions permissions:** pilih *Allow diamond-dogs9, and select non-diamond-dogs9, actions and reusable workflows*, lalu centang:
  - *Allow actions created by GitHub*
  - *Require actions to be pinned to a full-length commit SHA*
  - Di kotak daftar, isi:
    ```
    gradle/*,
    google-github-actions/auth@*
    ```
- **Fork pull request workflows:** *Require approval for all external contributors*.
- **Workflow permissions:** *Read repository contents and packages permissions*. Jangan centang *Allow GitHub Actions to create and approve pull requests*.

### Rules → Rulesets
1. **Ruleset `main`** (Target: default branch), aktifkan:
   - *Restrict deletions*
   - *Block force pushes*
   - *Require linear history*
   - *Require a pull request before merging* (approval: 0, karena Anda satu-satunya pemilik)
   - *Require status checks to pass* → tambahkan `check` dan `android-debug` (muncul setelah CI jalan pertama kali)
2. **Ruleset `release tags`** (Target: tags, pola `v*`), aktifkan:
   - *Restrict creations*, *Restrict updates*, *Restrict deletions*
   - Bypass list: hanya Anda (Repository admin)

   Hasilnya: hanya Anda yang bisa membuat tag rilis, dan tag yang sudah ada tidak bisa dipindah.

### Environments
1. **`release`**
   - *Required reviewers:* Anda sendiri. Setiap build APK menunggu persetujuan Anda sebelum kunci dibuka.
   - *Deployment branches and tags:* *Selected* → tambahkan **tag** `v*`.
2. **`production`**
   - *Deployment branches and tags:* *Selected* → branch `main`.
   - Required reviewers: opsional.

### Advanced Security (dulu bernama "Code security")
- Private vulnerability reporting: **On**
- Dependabot alerts, Dependabot security updates: **On**
- **Secret Protection** dan **Push protection**: untuk repo publik sudah menyala otomatis. Kalau ada, nyalakan juga *Non-provider patterns* dan *Validity checks*.
- CodeQL: biarkan *Default setup* **off**. Repo ini sudah punya workflow CodeQL sendiri.

## 3. Kunci tanda tangan APK (keystore)

Butuh JDK (`keytool`). Kalau ada Android Studio, `keytool` sudah ikut.

```bash
keytool -genkeypair -v -keystore folio-release.jks -alias folio \
  -keyalg RSA -keysize 4096 -validity 10000
```

- Pakai password panjang (minimal 20 karakter) dari password manager.
- **Simpan `folio-release.jks` dan password-nya di dua tempat aman** (password manager + satu cadangan offline). Kalau kunci ini hilang, update APK berikutnya tidak bisa dipasang di atas versi lama.
- Jangan pernah taruh file ini di folder repo. `.gitignore` dan CI sudah menolaknya, tapi tetap jangan.

Ambil sidik jarinya:
```bash
keytool -list -v -keystore folio-release.jks -alias folio | grep SHA256
```

Masukkan ke GitHub. Pakai `gh` CLI supaya nilai rahasia tidak lewat clipboard:
```bash
base64 -w0 folio-release.jks | gh secret set ANDROID_KEYSTORE_BASE64 --env release -R diamond-dogs9/FolioPlayer
gh secret set ANDROID_KEYSTORE_PASSWORD --env release -R diamond-dogs9/FolioPlayer   # ketik saat diminta
gh secret set ANDROID_KEY_PASSWORD      --env release -R diamond-dogs9/FolioPlayer
gh secret set ANDROID_KEY_ALIAS --env release -R diamond-dogs9/FolioPlayer --body folio
gh variable set ANDROID_CERT_SHA256 --env release -R diamond-dogs9/FolioPlayer --body "AB:CD:..."   # hasil SHA256 di atas
```
Windows (PowerShell), ganti baris pertama dengan:
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("folio-release.jks")) | gh secret set ANDROID_KEYSTORE_BASE64 --env release -R diamond-dogs9/FolioPlayer
```

Tidak bisa memakai `gh`? Isi lewat web: **Settings → Environments → release**, tambahkan empat *secrets* dan satu *variable* dengan nama yang sama seperti di atas. Isi keystore bisa disalin dengan
`[Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\folio-release.jks")) | Set-Clipboard`, lalu kosongkan clipboard setelahnya.

## 4. Deploy Firebase tanpa kunci tersimpan (Workload Identity)

Paling mudah dijalankan di **Google Cloud Shell** (ikon `>_` di console.cloud.google.com). Perintah di bawah memakai format bash, jadi tidak jalan di PowerShell.

GitHub mendapat izin deploy yang berlaku beberapa menit saja, dan hanya untuk repo ini di branch `main`. Tidak ada file kunci service account yang bisa bocor.

Butuh `gcloud` dan `gh`, lalu login dulu: `gcloud auth login`.

```bash
PROJECT=folioplayer
PROJECT_NUMBER=$(gcloud projects describe $PROJECT --format='value(projectNumber)')
REPO_ID=$(gh api repos/diamond-dogs9/FolioPlayer --jq .id)
OWNER_ID=$(gh api users/diamond-dogs9 --jq .id)

gcloud services enable iamcredentials.googleapis.com sts.googleapis.com firebasehosting.googleapis.com --project $PROJECT

gcloud iam workload-identity-pools create github --location=global --project $PROJECT \
  --display-name="GitHub Actions"

# Dikunci ke ID repo dan ID akun (bukan nama), di branch main, environment production
gcloud iam workload-identity-pools providers create-oidc folio-repo \
  --location=global --workload-identity-pool=github --project $PROJECT \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
  --attribute-condition="assertion.repository_id=='$REPO_ID' && assertion.repository_owner_id=='$OWNER_ID' && assertion.ref=='refs/heads/main' && assertion.environment=='production'"

gcloud iam service-accounts create folio-deployer --project $PROJECT --display-name="Folio web deploy"
SA=folio-deployer@$PROJECT.iam.gserviceaccount.com

gcloud projects add-iam-policy-binding $PROJECT --member="serviceAccount:$SA" --role=roles/firebasehosting.admin
gcloud projects add-iam-policy-binding $PROJECT --member="serviceAccount:$SA" --role=roles/serviceusage.serviceUsageConsumer

gcloud iam service-accounts add-iam-policy-binding $SA --project $PROJECT \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository_id/$REPO_ID"

gh variable set GCP_WIF_PROVIDER --env production -R diamond-dogs9/FolioPlayer \
  --body "projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/folio-repo"
gh variable set GCP_DEPLOY_SA --env production -R diamond-dogs9/FolioPlayer --body "$SA"
gh variable set FIREBASE_PROJECT_ID --env production -R diamond-dogs9/FolioPlayer --body "$PROJECT"
```

Ini bukan rahasia, jadi disimpan sebagai *variables*, bukan *secrets*. Tanpa repo dan branch yang cocok, nilai-nilai ini tidak berguna bagi orang lain.

## 5. Cek akhir

- Push ke `main` lewat pull request → **CI** hijau, **Deploy web** jalan, `https://folioplayer.web.app` ter-update.
- Buat tag rilis (hanya Anda yang bisa, karena ruleset tag) → **Release Android APK** menunggu persetujuan Anda di tab Actions → setujui → APK muncul di Releases:
  ```powershell
  $sha = gh api repos/diamond-dogs9/FolioPlayer/commits/main --jq .sha
  gh api repos/diamond-dogs9/FolioPlayer/git/refs -f ref=refs/tags/v1.0.3 -f sha=$sha
  ```
- Rilis immutable: satu nama tag hanya sekali pakai. Build ulang versi yang sama memakai `v1.0.3-2`, `v1.0.3-3`, dan seterusnya.
- Run gagal? Jangan dihapus. Klik **Re-run failed jobs**, atau **Run workflow** dengan memilih tag-nya.
- Cek APK: `gh attestation verify FolioPlayer-v1.0.3.apk -R diamond-dogs9/FolioPlayer`
