# Security

FolioPlayer is a personal, non-commercial project.

## Reporting a problem
Please use **Security → Report a vulnerability** on this repository (private advisory). Do not open a public issue for security problems.

## What the app does with data
- Music files are read on the device. They are never uploaded.
- A music file is changed only when the user saves tags or lyrics, removes lyrics, or deletes a song. Edge and Chrome ask for write access to the folder. Android 11 and later show the system's own dialog for exactly those songs (`MediaStore.createWriteRequest`, `createDeleteRequest`); Android 8 to 10 use the storage permission. The app never asks for "all files access".
- Only tags are written. The planned file is read back and compared before anything is written. On Android the change is first saved in a journal inside the app, so a write that is cut off can be finished.
- The library, saved lyrics and settings stay on the device (IndexedDB). Android backup and device transfer are switched off for them.
- Network requests, all over HTTPS and limited by the content security policy: lyrics from LRCLIB (when the user searches, or auto lyrics is on), tags from iTunes Search, MusicBrainz and LRCLIB and covers from iTunes and the Cover Art Archive (when the user presses Find tags online), artist pages from MusicBrainz, Wikidata, Wikipedia, Wikimedia Commons and TheAudioDB (can be turned off), and on Android a daily check for a newer APK (can be turned off). They carry a title, artist and length, or an artist's name; nothing about the user.

## How releases are protected
- APKs are built and signed only by GitHub Actions from a `v*` tag. The signing key is stored in GitHub Secrets for the `release` environment and never in the repository.
- Each release checks that the APK is signed with the expected certificate, publishes a SHA-256 checksum, and carries a build-provenance attestation:
  `gh attestation verify FolioPlayer-vX.Y.Z.apk -R diamond-dogs9/FolioPlayer`
- Web deploys to Firebase use short-lived Workload Identity credentials, not a stored service-account key.
- All third-party GitHub Actions are pinned to full commit SHAs and updated by Dependabot.
