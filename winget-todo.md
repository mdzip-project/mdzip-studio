# Winget — publish MDZip.Studio (pre-authored, interactive, no PAT)

Author the WinGet manifests **in this repo** under `winget/MDZip.Studio/<version>/`
and submit the folder — no interactive wizard, no PAT or repo secret (only a
GitHub browser sign-in during `wingetcreate submit`).

- **PackageIdentifier:** `MDZip.Studio`  **Moniker:** `mdzip-studio`
- Installer is the NSIS setup `MDZip-Studio-Setup-<ver>.exe` (`InstallerType: nullsoft`).
- Full plan/rationale: [design/NET10 Migration and WinGet Publishing.md](design/NET10%20Migration%20and%20WinGet%20Publishing.md) (Phase 6).

## Prereqs (must be true before submitting)
- A **published GitHub release** with the `MDZip-Studio-Setup-<ver>.exe` asset
  (winget needs a public URL + the file to hash).
- .NET 10 migration done and **clean-VM verification passed** (design Phase 5),
  including the silent install `/S /allusers /mdzipExplorerIntegration`.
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
  Dependencies:
    PackageDependencies:
    - PackageIdentifier: Microsoft.DotNet.DesktopRuntime.10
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

**Check first: it may already be done.** A winget-pkgs community maintainer
(`pl4nty`) runs an auto-updater that has submitted 1.6.1, 1.7.0 and 1.9.0 within
a day of the GitHub release. Before authoring, look for the version in
`manifests/m/MDZip/Studio/` on microsoft/winget-pkgs or an open PR; if it's
there, copy those files into `winget/MDZip.Studio/<ver>/` instead.

Not every release. Installed copies check the published GitHub release
(`electron-updater`), however they were installed, and offer the update for the
user to install when they choose, so a lagging WinGet
version only means `winget install` starts a little old and `winget upgrade`
doesn't offer the latest. (Chocolatey updates automatically on publish, so it
never lags.)

- **Update WinGet** for minor and major releases (1.7.0, 2.0.0), and for any
  release that changes the installer: its switches, scopes, the .NET runtime
  dependency, or what it installs.
- **Skip it** for patch releases (1.6.1) that don't touch the installer's
  interface.

## Notes
- **Default `winget install MDZip.Studio` is user scope = app only.** The Explorer
  previewer needs `winget install MDZip.Studio --scope machine` (HKLM + elevation) —
  document this in release notes.
- Declaring `Microsoft.DotNet.DesktopRuntime.10` makes winget install the runtime
  first, so the installer's bundled download is skipped and sandboxed validation
  doesn't hit the network (design Phase 6).
- The bundled CLI inside Studio is **not** winget-managed — it tracks Studio's
  version; headless users wanting independent CLI updates install `MDZip.Cli`.
- Unsigned installer → users may see SmartScreen until reputation builds
  (accepted by winget; code signing is out of scope for now).
