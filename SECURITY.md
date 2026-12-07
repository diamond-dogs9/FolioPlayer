# Security

FolioPlayer is a personal, non-commercial project.

## Reporting a problem
Please use **Security → Report a vulnerability** on this repository (private advisory). Do not open a public issue for security problems.

## What the app does with data
- Music files are read on the device. They are never uploaded.
- The library, saved lyrics and settings stay on the device (IndexedDB). Android backup and device transfer are switched off for them.
- The only network request the app makes on its own is the lyrics lookup to LRCLIB (`lrclib.net`) over HTTPS, and only when the user searches or turns on auto lyrics.

## How releases are protected
- APKs are built and signed only by GitHub Actions from a `v*` tag. The signing key is stored in GitHub Secrets for the `release` environment and never in the repository.
- Each release checks that the APK is signed with the expected certificate, publishes a SHA-256 checksum, and carries a build-provenance attestation:
  `gh attestation verify FolioPlayer-vX.Y.Z.apk -R diamond-dogs9/FolioPlayer`
- Web deploys to Firebase use short-lived Workload Identity credentials, not a stored service-account key.
- All third-party GitHub Actions are pinned to full commit SHAs and updated by Dependabot.
