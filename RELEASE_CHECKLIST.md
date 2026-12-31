# MDZip Studio Release Checklist

Releases are built by CI. You bump the version and push a tag; the
`.github/workflows/release.yml` matrix builds **Windows + Linux + macOS** and uploads
every artifact to a **draft** GitHub release named after the tag. You review the
draft and publish it — `electron-updater` only sees published releases, so
nothing reaches users until you click Publish. To try a version with people who
asked for test versions first, see [Beta versions](#beta-versions).

Steps tagged **(Windows)** / **(Linux)** / **(macOS)** are platform-specific; everything else
applies to the release as a whole.

## 1. Prepare the tree

- Confirm the working tree only contains intended release changes, on `main`.
- Update `CHANGELOG.md`: rename `[Unreleased]` to the version being shipped with
  today's date (e.g. `## [1.3.22] - 2026-09-09`), add a fresh empty
  `[Unreleased]` section above it, and update the compare links at the bottom.
  Commit this.
- Update the start screen's **What's new** (`WHATS_NEW` in
  `src/app/modules/welcome/start-panel-content.ts`) for a minor release: its
  version and three or four highlights. It shows only when the versions match.
- Check the file previews: a release is built with the commits of
  `mdzip-win-prev`, `mdzip-linux-prev` and `mdzip-mac-prev` recorded in
  `preview-versions.json`, not with their newest. `node scripts/preview-versions.mjs`
  shows whether any has changes that aren't recorded yet;
  `node scripts/preview-versions.mjs update` records them (add a repo's name
  for just that one). Commit the file, and test the previews it brings in.
- Sanity-check `package.json` metadata (`description`, `author`, `build.publish`).

## 2. Bump the version and tag

`npm version` bumps `package.json` + `package-lock.json`, runs the `version`
hook (which regenerates `src/app/app-version.ts` and stages it), commits, and
creates the `v<version>` tag. The old auto-increment on `prebuild` is gone —
the version only ever changes here.

```bash
npm version patch          # 1.3.21 -> 1.3.22  (or: minor / major)
git push --follow-tags
```

Pushing the `v*` tag triggers the release workflow. A safety step in the
workflow fails the build if the tag and `package.json` version disagree.

## 3. Watch the build

- GitHub → Actions → **Release** run for the tag.
- The **windows** job builds first (it also compiles the shell preview handler
  from `mdzip-project/mdzip-win-prev`, at the commit in `preview-versions.json`), then **linux**
  builds and uploads into the same draft release, then **macos** (on
  `macos-15`; builds the Quick Look preview and thumbnails from `mdzip-project/mdzip-mac-prev`, at its recorded commit) runs `npm test`,
  builds a universal app and uploads the same way. Its verify step checks
  `lipo -archs` shows both `x86_64` and `arm64` and that the ad-hoc
  signature is valid (`codesign --verify --deep --strict`), and that the app
  contains the Quick Look preview and thumbnails with their entitlements.
- All three jobs run `electron-builder --publish always`, whose GitHub publisher
  defaults to a **draft** release, so the two jobs converge on one draft (the jobs are chained with `needs:` so they never race to create it).
- Last, the **checksums** job (`checksums.yml`) downloads the eight installers from the draft and attaches `SHA256SUMS.txt`, which the Studio page on mdzip.org tells people to check downloads against. If it fails, or you replace an installer on the draft by hand, rerun it: `gh workflow run checksums.yml -f tag=v<version>`.
- After it, the **downloads** job (`release-downloads.yml`) adds a **Which file do I need?** table to the end of the notes, just above the assets: what each file is, with a link to it. With no notes yet, it starts them with the version's `CHANGELOG.md` section. It rewrites only the part between its `<!-- downloads -->` markers; if editing the notes loses it, rerun it: `gh workflow run release-downloads.yml -f tag=v<version>`.
- To test the Mac build without a release, run the **Mac build (test)** workflow (`mac-build.yml`; also runs on pushes to the `macOS` branch). It builds, verifies and uploads the `.dmg`/`.zip` as run artifacts, with no publishing.
  Worth doing before tagging when a release adds code that handles file paths:
  the macOS job runs the tests on macOS, where `path` uses `/` only, and a
  test written on Windows can pass there and fail here (1.8.0's first build).

### If the macOS job is cancelled without running

GitHub's Mac runners are sometimes short: the job waits in the queue and is
then cancelled with "The job was not acquired by Runner of type hosted even
after multiple attempts". Nothing is wrong with the build. Re-run just the
failed jobs; macOS and then checksums upload into the same draft:

```bash
gh run rerun <run-id> --failed
```

If it happens again, build the Mac files on your own Mac instead (about five
minutes). `scripts/build-mac-release.sh` runs the same steps on a clean checkout of
the tag; `--upload` replaces the Mac files on the draft and redoes the checksums
and the download table. Run it on the Mac without `--host`, or from another
computer (Git Bash on Windows) that can reach the Mac over SSH:

```bash
bash scripts/build-mac-release.sh v<version> --host <user>@<mac> --upload
```

### If a job fails (nothing published yet)

A failed job leaves a **draft** with only some of the files. Nobody can see a
draft: the app's updater, Chocolatey and Homebrew all wait for a published
release. So keep the same version:

```bash
gh release delete v<version> --yes        # the draft
git push --delete origin v<version>
git tag -d v<version>
# fix, commit, push main, then tag the fix with the same version:
git tag -a v<version> -m "<version>"
git push origin v<version>
```

The version commit from `npm version` stays as it is; the tag just moves to
the fix. Use the next patch number only once a release has been **published**
(see step 4 for a failed smoke test).

Artifacts that must end up on the release (electron-builder produces all of
these — do not add or rename any by hand):

- **(Windows)** `MDZip-Studio-Setup-<version>.exe`, `.exe.blockmap`, `latest.yml`,
  and `MDZip-Studio-<version>-portable.exe` (the portable version, since 1.6.0;
  smoke-test it too: it should start from any folder and create a
  **MDZip Studio Data** folder beside itself), and
  `MDZip-Studio-<version>-portable.zip` (the same, unzipped once; smoke-test
  it the same way after unzipping it)
- **(Linux)** `MDZip-Studio-<version>.deb`, `MDZip-Studio-<version>.rpm`,
  `MDZip-Studio-<version>.AppImage`, `latest-linux.yml` (the AppImage's
  blockmap is embedded — no separate file)
- **(macOS)** `MDZip-Studio-<version>-universal.dmg`,
  `MDZip-Studio-<version>-universal.zip` (+ `.blockmap` files) and `latest-mac.yml`
- **(all)** `SHA256SUMS.txt`, from the checksums job, listing the eight installers

## 4. Smoke test (MANDATORY — do not skip)

> The 1.3.10 release shipped broken because this step was skipped: the packaged
> app crashed on launch with "Cannot find module 'electron-updater'" — a runtime
> dependency that wasn't bundled. **Launching the packaged build catches this
> class of bug; the dev server (`npm start`) does not, because it runs from the
> full `node_modules`.** CI builds the package but does not run it.

Download the draft release's artifacts (or pull them from the Actions run) and,
on each platform you can reach:

- **Launch the installed/packaged app and confirm it actually starts** — not a
  blank window, not an Electron error dialog.
  - **(Windows)** install `MDZip-Studio-Setup-<version>.exe`, launch it.
  - **(Linux)** `sudo apt install ./MDZip-Studio-<version>.deb`, launch "MDZip
    Studio" from the app menu, and **double-click a `.mdz` in the file manager**
    — it must open in Studio (verifies the `application/vnd.mdzip+zip` association).
    `sudo apt remove mdzip-studio` should leave no dangling associations. Also
    `chmod +x` the AppImage and run it directly, ideally once on a non-Debian
    distro. On Fedora, `sudo dnf install ./MDZip-Studio-<version>.rpm` (on
    openSUSE, `sudo zypper install --allow-unsigned-rpm ./MDZip-Studio-<version>.rpm`),
    then the same menu-entry and double-click checks, and `sudo dnf remove mdzip-studio`.
  - **(macOS)** open the `.dmg`, drag the app to Applications, and follow the
    first-launch steps in the README (Done → Privacy & Security → Open
    Anyway). Check Apple Silicon and, if you can, an Intel Mac or Rosetta.
    **Double-click a `.mdz`** with the app closed and again with it open — it
    must open in Studio (verifies the `org.mdzip.mdz` type) — and check
    **Open With** on a `.md`. Then select a `.mdz` in Finder and press **Space**:
    Studio's reading view must show the document (needs Studio opened once).
- Open and save a sample archive.
- DevTools shows no `ERR_FILE_NOT_FOUND` for JS/CSS bundles.
- **(Windows)** right-click a `.mdz` in Explorer → the preview pane renders
  (the bundled preview handler registered on install), and Large icons show
  its thumbnail.

If a smoke test fails: delete the draft release, delete the tag
(`git push --delete origin v<version>` and `git tag -d v<version>`), fix, and
start again from step 2 with the next patch number. (Moving the tag to the fix
and keeping the version, as for a failed job in step 3, also works while
nothing is published, but a new number keeps any copy you've already handed
out for testing apart from the fixed one.) Never publish a draft that failed a
smoke test.

## 5. Publish

- Title the release `MDZip Studio <version>` (electron-builder names the draft
  just `<version>`): `gh release edit v<version> --title "MDZip Studio <version>"`.
- Edit the draft release notes from the matching `CHANGELOG.md` section so the
  release and changelog agree. Keep the **Which file do I need?** table at the
  end (between its `<!-- downloads -->` markers), or rerun the downloads job.
- Confirm the asset list is complete (step 3) and the asset names are
  space-free — `artifactName` is set so they match the `url` in `latest.yml`
  exactly. A 404 on auto-update download almost always means a space crept into
  an asset name.
- **Publish** the release (not a draft — `electron-updater` ignores drafts).
- Record the released version for your own tracking.

### Package managers

- **Chocolatey** — automatic: publishing the release runs
  `.github/workflows/chocolatey.yml`.
- **WinGet** — automatic: publishing the release runs
  `.github/workflows/winget.yml`, which opens the winget-pkgs pull request (or
  skips if one exists). A release that changes the installer's switches,
  scopes or dependencies needs its own `winget/MDZip.Studio/<version>/`
  before it's tagged. See "Which releases need a WinGet update" in
  [winget-todo.md](winget-todo.md).

### Beta versions

A beta is a version like `1.12.0-beta.1`, published as a GitHub **pre-release**.
Studio offers it only to people with **Help → About → Get beta versions** on
(from 1.12.0; a beta someone installed by hand starts with it on). The release
page is public, so anyone can find it there.

- Leave `CHANGELOG.md`'s `[Unreleased]` as it is: the draft's notes start with it.
- Tag it: `npm version 1.12.0-beta.1` (the next one: `npm version prerelease`),
  then `git push --follow-tags`. The build is the same as a release's, and it
  marks the draft as a pre-release.
- Before publishing, check that **Set as a pre-release** is ticked. Published
  without it, the beta goes to everyone as the latest version.
- Chocolatey, Homebrew and WinGet skip betas.
- To test updating, install the beta before and use **Help → About**.
- Then release as usual: `npm version minor` turns `1.12.0-beta.2` into
  `1.12.0`, and everyone on a beta is offered it.

## 6. Auto-updates

`electron-updater` is wired into the main process. A quiet background check runs
~15s after launch and every 6h; it only marks the Help menu (never a dialog,
never an unattended download). Help → "Check for Updates..." is the user-driven
path. Nothing installs without two confirmation dialogs. It reads the GitHub
`publish` config baked into `app-update.yml` and queries this repo's **published**
releases, so:

- `latest.yml` / `latest-linux.yml` / `latest-mac.yml` and the Windows blockmap are **required**
  every release — they are what the installed app reads to detect and
  differentially download an update.
- **(Linux)** All three package types self-update:
  - **AppImage** — `AppImageUpdater` downloads the new `.AppImage` and swaps it
    in place on restart. The smooth path.
  - **`.deb`** — `DebUpdater` downloads the new `.deb` and, on restart, runs
    `pkexec dpkg -i <file>` (a graphical polkit password prompt every update),
    falling back to `apt-get install -f` for missing deps. Works, but newer /
    less battle-tested than the AppImage path.
  - **`.rpm`** — `RpmUpdater` downloads the new `.rpm` and, on restart, installs
    it with zypper, dnf or yum (or plain `rpm`) through a polkit password
    prompt. The package isn't signed, so it passes `--nogpgcheck` (dnf, yum)
    or `--allow-unsigned-rpm` (zypper).
- **(macOS)** The app is ad-hoc signed and not notarized, so it cannot swap
  itself in place (Squirrel.Mac needs a real signature). Check for Updates
  finds the new version and downloads the `.dmg` instead; the user installs
  it by hand. See the macOS code path in `electron/` for the exact behavior.
- With **Get beta versions** on, Studio reads GitHub's list of releases for the
  newest version. When that's a beta, it takes `latest*.yml` from that release
  (`detectUpdateChannel` is off in `package.json` so betas use that name too).
- The tag must be `v<version>` and the release **published**.
- An update only reaches users already running a build that contains the updater
  code — so the first auto-update lands for whoever installed *this* release or
  later, not for older installs.

## Signing

**macOS** builds are **ad-hoc signed** (`mac.identity` is `"-"`) and **not
notarized**, because the project has no Apple Developer account. Users see the
"Apple could not verify…" dialog on first launch and use **Open Anyway** (steps
in the README). Do not paste a Developer ID into the workflow; if the project
ever buys one, set `CSC_LINK`/`CSC_KEY_PASSWORD` and the `APPLE_*`
notarization variables, switch `identity`/`hardenedRuntime`/`notarize` in
`package.json`, and drop `CSC_IDENTITY_AUTO_DISCOVERY`.

Paste this into the release notes of each release (the README has the same text):

> **macOS:** download the `.dmg` and drag MDZip Studio to Applications. The app
> is not signed by Apple, so on first launch click **Done** on the "Apple could
> not verify…" dialog, then open **System Settings → Privacy & Security** and
> click **Open Anyway**. Or run
> `xattr -dr com.apple.quarantine "/Applications/MDZip Studio.app"`.
> Homebrew: `brew install --cask mdzip-project/mdzip/mdzip-studio`
> (upgrade with `brew upgrade --cask mdzip-studio`).

**Homebrew tap (automatic).** Publishing the draft release fires
`.github/workflows/bump-tap.yml`, which downloads the `-universal.dmg`, computes
its sha256 and commits the new `version` and `sha256` to
`Casks/mdzip-studio.rb` in `mdzip-project/homebrew-mdzip`. Check that the tap's
latest commit matches the release. It skips quietly if the release has no mac
`.dmg`. One-time setup:

1. Create the public repo `mdzip-project/homebrew-mdzip` and push the contents
   of the local `homebrew-mdzip` folder to `main`.
2. Create a fine-grained personal access token limited to that one repository
   with **Contents: Read and write**.
3. Add it to `mdzip-studio` as the Actions secret `HOMEBREW_TAP_TOKEN`.

Windows builds are currently **unsigned** (SmartScreen will warn on first run).
To sign, add `CSC_LINK` (base64-encoded `.pfx`) and `CSC_KEY_PASSWORD` as repo
secrets and uncomment the matching lines in `release.yml`. `win.signExts` already
lists the bundled native DLLs that should be signed alongside the app.

## Manual build (fallback)

If CI is unavailable, the local flow still works — `npm run build` runs
`prebuild` (sync version → generate About data → **(Windows)** build the preview
handler) then `build:angular` + `build:electron`. `electron-builder` builds for
the **host OS only**, so a three-platform release is three machines (the macOS
build needs a Mac). Publish with:

```bash
# from each build machine, after `npm run build`:
npx electron-builder --publish always        # uploads to the draft for the current tag
# GH_TOKEN must be set; the tag must already exist (step 2).
```

**(Linux)** `build:preview-handler` auto-skips off Windows — no `dotnet` or
`mdzip-win-prev` checkout needed. **(Windows)** it needs the .NET SDK and either
a sibling `../mdzip-win-prev` checkout or `MDZIP_WIN_PREV_DIR` pointing at one.
