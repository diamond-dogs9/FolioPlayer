# Setting up GitHub, Firebase and the APK key

Done once, from top to bottom. Every command runs on your own computer, not in the repo.

---

## 1. GitHub account

- Turn on **two-factor authentication**, preferably with a passkey (Settings → Password and authentication).
- Keep the recovery codes in a password manager.

## 2. Repository settings (Settings in `diamond-dogs9/FolioPlayer`)

### General
- **Features:** turn off Wiki and Projects if they are not used.
- **Pull Requests:** tick *Automatically delete head branches*.
- **Releases:** turn on *Immutable releases*, so a published APK cannot be swapped quietly.

### Actions → General
- **Actions permissions:** choose *Allow diamond-dogs9, and select non-diamond-dogs9, actions and reusable workflows*, then tick:
  - *Allow actions created by GitHub*
  - *Require actions to be pinned to a full-length commit SHA*
  - In the list box, enter:
    ```
    gradle/*,
    google-github-actions/auth@*
    ```
- **Fork pull request workflows:** *Require approval for all external contributors*.
- **Workflow permissions:** *Read repository contents and packages permissions*. Do not tick *Allow GitHub Actions to create and approve pull requests*.

### Rules → Rulesets
1. **Ruleset `main`** (target: default branch), turn on:
   - *Restrict deletions*
   - *Block force pushes*
   - *Require linear history*
   - *Require a pull request before merging* (approvals: 0, since you are the only owner)
   - *Require status checks to pass* → add `check` and `android-debug` (they appear after CI first runs)
2. **Ruleset `release tags`** (target: tags), turn on:
   - *Restrict creations*, *Restrict updates*, *Restrict deletions*
   - Target tags: include `v*`, **exclude `v*-nightly.*`**
   - Bypass list: you (Repository admin), set to *Always*

   Result: only you can create release tags, and an existing tag cannot be moved.
   Nightly tags are left out so the one-click **Nightly Android** workflow can create them (a workflow cannot be put on
   the bypass list). They stay safe: only you can start that workflow, a signed APK still needs your approval in the
   `release` environment, and once its immutable release is published GitHub locks the tag.
   If GitHub answers "Cannot create ref due to creations being restricted", the tag matches the ruleset: create
   release tags with the API command in step 5, or check the exclude pattern for nightlies.

### Environments
1. **`release`**
   - *Required reviewers:* yourself. Every APK build waits for your approval before the key is unlocked.
   - *Deployment branches and tags:* *Selected* → add the **tag** `v*`.
2. **`production`**
   - *Deployment branches and tags:* *Selected* → branch `main`.
   - Required reviewers: optional.

### Advanced Security (formerly "Code security")
- Private vulnerability reporting: **On**
- Dependabot alerts, Dependabot security updates: **On**
- **Secret Protection** and **Push protection**: already on for public repositories. If offered, also turn on *Non-provider patterns* and *Validity checks*.
- CodeQL: leave *Default setup* **off**. This repository has its own CodeQL workflow.

## 3. APK signing key (keystore)

Needs a JDK (`keytool`). Android Studio includes `keytool`.

```bash
keytool -genkeypair -v -keystore folio-release.jks -alias folio \
  -keyalg RSA -keysize 4096 -validity 10000
```

- Use a long password (at least 20 characters) from a password manager.
- **Keep `folio-release.jks` and its password in two safe places** (a password manager + one offline backup). If this key is lost, later APKs cannot be installed over the old version.
- Never put this file in the repository folder. `.gitignore` and CI already reject it, but still don't.

Get its fingerprint:
```bash
keytool -list -v -keystore folio-release.jks -alias folio | grep SHA256
```

Add it to GitHub. Use the `gh` CLI so secret values never pass through the clipboard:
```bash
base64 -w0 folio-release.jks | gh secret set ANDROID_KEYSTORE_BASE64 --env release -R diamond-dogs9/FolioPlayer
gh secret set ANDROID_KEYSTORE_PASSWORD --env release -R diamond-dogs9/FolioPlayer   # typed when asked
gh secret set ANDROID_KEY_PASSWORD      --env release -R diamond-dogs9/FolioPlayer
gh secret set ANDROID_KEY_ALIAS --env release -R diamond-dogs9/FolioPlayer --body folio
gh variable set ANDROID_CERT_SHA256 --env release -R diamond-dogs9/FolioPlayer --body "AB:CD:..."   # the SHA256 above
```
On Windows (PowerShell), replace the first line with:
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("folio-release.jks")) | gh secret set ANDROID_KEYSTORE_BASE64 --env release -R diamond-dogs9/FolioPlayer
```

Can't use `gh`? Fill them in on the web: **Settings → Environments → release**, add four *secrets* and one *variable* with the same names as above. The keystore content can be copied with
`[Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\folio-release.jks")) | Set-Clipboard`; clear the clipboard afterwards.

## 4. Firebase deploys without a stored key (Workload Identity)

Easiest in **Google Cloud Shell** (the `>_` icon in console.cloud.google.com). The commands below are bash, so they do not run in PowerShell.

GitHub gets deploy permission that lasts only a few minutes, and only for this repository on branch `main`. There is no service-account key file that could leak.

Needs `gcloud` and `gh`; log in first: `gcloud auth login`.

```bash
PROJECT=folioplayer
PROJECT_NUMBER=$(gcloud projects describe $PROJECT --format='value(projectNumber)')
REPO_ID=$(gh api repos/diamond-dogs9/FolioPlayer --jq .id)
OWNER_ID=$(gh api users/diamond-dogs9 --jq .id)

gcloud services enable iamcredentials.googleapis.com sts.googleapis.com firebasehosting.googleapis.com --project $PROJECT

gcloud iam workload-identity-pools create github --location=global --project $PROJECT \
  --display-name="GitHub Actions"

# Locked to the repository ID and account ID (not names), on branch main, environment production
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

These are not secrets, so they are stored as *variables*. Without the matching repository and branch they are useless to anyone else.

## 5. Final check

- Push to `main` through a pull request → **CI** green, **Deploy web** runs, `https://folioplayer.web.app` updates.
- Create a release tag (only you can, because of the tag ruleset) → **Release Android APK** waits for your approval in the Actions tab → approve → the APK appears under Releases. In PowerShell, one command per line:
  ```powershell
  $sha = gh api repos/diamond-dogs9/FolioPlayer/commits/main --jq .sha
  gh api repos/diamond-dogs9/FolioPlayer/git/refs -f ref=refs/tags/v1.0.3 -f sha=$sha
  ```
  Never create the tag with "Draft a new release": the workflow publishes the release itself.
- Immutable releases: a tag name is used only once. Rebuilds of the same version use `v1.0.3-2`, `v1.0.3-3` and so on; Android test builds use `v1.0.3-nightly.1`, `-nightly.2` and so on.
- A run failed? Don't delete it. Click **Re-run failed jobs**, or **Run workflow** and choose the tag.
- Check an APK: `gh attestation verify FolioPlayer-v1.0.3.apk -R diamond-dogs9/FolioPlayer`
