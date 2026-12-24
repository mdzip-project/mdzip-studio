# Winget — publish MDZip.Studio

**Automatic after 1.9.0:** publishing a release runs
`.github/workflows/winget.yml`, which opens the winget-pkgs pull request (see
"Which releases need a WinGet update" below). The hand-made route on this page
is for releases that change the installer, and for when the workflow fails.

Author the WinGet manifests **in this repo** under `winget/MDZip.Studio/<version>/`
and submit the folder — no interactive wizard, no PAT or repo secret (only a
GitHub browser sign-in during `wingetcreate submit`).

- **PackageIdentifier:** `MDZip.Studio`  **Moniker:** `mdzip-studio`
- Installer is the NSIS setup `MDZip-Studio-Setup-<ver>.exe` (`InstallerType: nullsoft`).
- Full plan/rationale: [design/NET10 Migration and WinGet Publishing.md](design/NET10%20Migration%20and%20WinGet%20Publishing.md) (Phase 6).

## Prereqs (must be true before submitting)
- A **published GitHub release** with the `MDZip-Studio-Setup-<ver>.exe` asset
  (winget needs a public URL + the file to hash).
- **Clean-VM verification passed**: `scripts/test-installer-in-sandbox.ps1`,
  which includes the silent install `/S /allusers /mdzipExplorerIntegration`.
- `wingetcreate` installed (`winget install Microsoft.WingetCreate`).

## Author the manifests

Create `winget/MDZip.Studio/<ver>/` with the three files below, replacing
`<ver>` and `<SHA256>` (compute: `(Get-FileHash MDZip-Studio-Setup-<ver>.exe -Algorithm SHA256).Hash`).

`MDZip.Studio.installer.yaml` — one URL+hash, **two installer scopes**:
```yaml
# yaml-language-server: $schema=https://aka.ms/winget-manifest.installer.1.12.0.schema.json
PackageIdentifier: MDZip.Studio
PackageVersion: <ver>
InstallerType: nullsoft
InstallerUrl: https://github.com/mdzip-project/mdzip-studio/releases/download/v<ver>/MDZip-Studio-Setup-<ver>.exe
InstallerSha256: <SHA256>
Installers:
- Architecture: x64
  Scope: user                     # default: app only, no Explorer previewer
  InstallerSwitches:
    Silent: /S /currentuser
- Architecture: x64
  Scope: machine                  # adds the Explorer preview handler (HKLM)
  InstallerSwitches:
    Silent: /S /allusers /mdzipExplorerIntegration
  ElevationRequirement: elevatesSelf
ManifestType: installer
ManifestVersion: 1.12.0
```

`MDZip.Studio.locale.en-US.yaml`:
```yaml
# yaml-language-server: $schema=https://aka.ms/winget-manifest.defaultLocale.1.12.0.schema.json
PackageIdentifier: MDZip.Studio
PackageVersion: <ver>
PackageLocale: en-US
Publisher: MDZip Project
PublisherUrl: https://github.com/mdzip-project
PublisherSupportUrl: https://github.com/mdzip-project/mdzip-studio/issues
Author: MDZip Project
PackageName: MDZip Studio
PackageUrl: https://mdzip.org
License: Apache-2.0
LicenseUrl: https://github.com/mdzip-project/mdzip-studio/blob/main/LICENSE
Copyright: Copyright (c) MDZip Project
ShortDescription: Desktop app for viewing and editing .mdz (MDZip) files, with Windows Explorer preview integration.
Moniker: mdzip-studio
Tags:
- mdz
- mdzip
- markdown
- editor
- viewer
ReleaseNotesUrl: https://github.com/mdzip-project/mdzip-studio/releases/tag/v<ver>
ManifestType: defaultLocale
ManifestVersion: 1.12.0
```

`MDZip.Studio.yaml`:
```yaml
# yaml-language-server: $schema=https://aka.ms/winget-manifest.version.1.12.0.schema.json
PackageIdentifier: MDZip.Studio
PackageVersion: <ver>
DefaultLocale: en-US
ManifestType: version
ManifestVersion: 1.12.0
```

## Validate & submit

```powershell
winget validate --manifest winget/MDZip.Studio/<ver>
wingetcreate submit --prtitle "New package: MDZip.Studio version <ver>" winget/MDZip.Studio/<ver>
```

For later releases, copy the folder, bump `PackageVersion` / `InstallerUrl` /
`InstallerSha256` (re-edit switches/dependency only if they change), validate, submit.

## Which releases need a WinGet update

**Every release, automatically.** Publishing a release runs
`.github/workflows/winget.yml`. It uses Komac (via WinGet Releaser) to take the
version already in winget-pkgs, swap in the new installer URL, hash and release
notes for both installers, and open the pull request from the `kylemwhite`
fork. It needs the `WINGET_TOKEN` secret (a classic PAT on `kylemwhite` with
`public_repo` and `workflow`) and skips itself without one. It also skips a
version that's already in winget-pkgs or has an open pull request: a community
maintainer (`pl4nty`) runs an updater that submitted 1.6.1, 1.7.0 and 1.9.0
within a day. After a release, check the run's summary for the pull request
link.

- **Releases that change the installer** (its switches, scopes,
  dependencies, or what it installs) must not go through the workflow,
  since Komac keeps the previous version's switches and dependency. Before
  publishing one, run `gh variable set WINGET_AUTO --body false`; author and
  submit the manifests by hand as above; then `gh variable delete WINGET_AUTO`.
- **Rerun or catch up** a release with Actions → Publish to WinGet → Run
  workflow, giving the tag (`v1.9.1`).
- **`winget/MDZip.Studio/`** in this repo holds the hand-made submissions
  (through 1.9.0, then 1.11.0, the first without .NET). The workflow doesn't add to it; winget-pkgs is the record.

A lagging WinGet version is harmless: installed copies check the published
GitHub release (`electron-updater`), however they were installed, so it only
means `winget install` starts a little old and `winget upgrade` doesn't offer
the latest.

## Notes
- **Default `winget install MDZip.Studio` is user scope = app only.** The Explorer
  previewer needs `winget install MDZip.Studio --scope machine` (HKLM + elevation) —
  document this in release notes.
- **No dependencies since 1.11.0.** The File Explorer preview is one native
  DLL that needs only Windows and the WebView2 runtime. Up to 1.10 the
  machine-scope installer declared `Microsoft.DotNet.DesktopRuntime.10`, so
  winget installed .NET first; 1.11.0's manifests drop it, which is why that
  release goes out by hand.

## 1.11.0, by hand

`winget/MDZip.Studio/1.11.0/` is written, with placeholders for what the
release decides:

1. Before publishing the release: `gh variable set WINGET_AUTO --body false`.
2. After publishing: replace `REPLACE-WITH-SHA256-OF-MDZip-Studio-Setup-1.11.0.exe`
   (both installers) with the published installer's SHA256, and
   `REPLACE-WITH-RELEASE-DATE` with its date (`yyyy-mm-dd`). If the version
   isn't 1.11.0, rename the folder and change the version and URLs.
3. `winget validate --manifest winget/MDZip.Studio/1.11.0`, then
   `wingetcreate submit --prtitle "MDZip.Studio version 1.11.0" winget/MDZip.Studio/1.11.0`.
4. `gh variable delete WINGET_AUTO`.
- The bundled CLI inside Studio is **not** winget-managed — it tracks Studio's
  version; headless users wanting independent CLI updates install `MDZip.Cli`.
- Unsigned installer → users may see SmartScreen until reputation builds
  (accepted by winget; code signing is out of scope for now).
