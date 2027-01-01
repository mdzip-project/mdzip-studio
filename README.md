# MDZip Studio

Reference desktop application for the MDZip ecosystem.

## Installing (Windows)

Download the latest `MDZip-Studio-Setup-<version>.exe` from the
[Releases page](https://github.com/mdzip-project/mdzip-studio/releases/latest)
and run it.

Or install it with [Chocolatey](https://community.chocolatey.org/packages/mdzip-studio):

```powershell
choco install mdzip-studio
choco upgrade mdzip-studio
```

> **"Windows protected your PC" / "isn't commonly downloaded"** — the installer
> is not signed with a reputation-bearing certificate, so Microsoft SmartScreen
> warns on first download. This is expected and does not indicate a problem with
> the file. To proceed: in the browser's download list choose **Keep**, then on
> the SmartScreen prompt click **More info → Run anyway**.

Nothing downloads or installs on its own. Studio looks for a newer release in
the background, and puts a dot on **Help** when there is one. **Help → About**
shows what's new, downloads it and installs it when you say so, and can turn the
background checks off. **Help → Check for Updates…** looks right away.

### Portable version (no install)

`MDZip-Studio-<version>-portable.exe` on the same Releases page runs without
installing: put it anywhere (a USB stick, a folder you can write to) and run it.
It keeps its settings in a **MDZip Studio Data** folder beside the `.exe`, so
the folder travels with it. It takes a few seconds longer to start, because it
unpacks itself each time. `MDZip-Studio-<version>-portable.zip` is the same,
already unpacked, so it starts at once: unzip it into a folder of its own and
run `MDZip Studio.exe`. Both skip what only the installer sets up:
double-clicking `.mdz` files, the Explorer preview, making Studio the default
Markdown editor, the taskbar recent-files list, and installing updates (**Check
for Updates** offers the download page instead; replace the `.exe`, or the unzipped
folder's contents, with the new one).

## Installing (macOS)

Download `MDZip-Studio-<version>-universal.dmg` from the
[Releases page](https://github.com/mdzip-project/mdzip-studio/releases/latest),
open it, and drag **MDZip Studio** onto the **Applications** folder. One build
runs natively on both Apple Silicon and Intel Macs (macOS 12 or later).

> **First launch: "Apple could not verify…"** — MDZip Studio is not signed or
> notarized by Apple, because the project does not pay for an Apple Developer
> account. macOS therefore blocks the first launch. This is expected and does
> not indicate a problem with the file. To proceed:
>
> 1. Open **MDZip Studio** from Applications. When macOS says it could not
>    verify the app, click **Done**.
> 2. Open **System Settings → Privacy & Security** and scroll down to the
>    message about "MDZip Studio" being blocked.
> 3. Click **Open Anyway**, then confirm (Touch ID or your password).
>
> You only do this once; later launches open normally. If you prefer
> Terminal, this clears the quarantine flag instead:
>
> ```bash
> xattr -dr com.apple.quarantine "/Applications/MDZip Studio.app"
> ```

### Homebrew

```bash
brew install --cask mdzip-project/mdzip/mdzip-studio
brew upgrade --cask mdzip-studio
```

The same first-launch steps apply, since the app is the same unsigned build.

### Updates on Mac

As on Windows, **MDZip Studio → About MDZip Studio** shows when there's a newer
release, and **Check for Updates…** in the same menu looks right away. Studio
downloads the new `.dmg` for you to open and drag to Applications over the old
copy. Homebrew users can run `brew upgrade --cask mdzip-studio` instead.

### What is different on Mac

Finder previews `.mdz` and Markdown files with Quick Look: select one and press
Space, or show Finder's preview pane. Open Studio once first, so macOS finds the
preview. If another app also previews these files, macOS chooses between them;
turn the other one off in **System Settings → General → Login Items &
Extensions → Quick Look**.

Finder also shows a thumbnail for each `.mdz` file: a page with the document's
title and author (or page count), or its cover image when it has one. Spotlight
and Finder's search find `.mdz` files by the words inside them.

The **Make default Markdown editor** button in Settings is only on Windows. `.mdz` files open in Studio by
double-click, and Studio is offered under **Open With** for `.md` files;
to make it the default for `.md`, use Finder's **Get Info → Open with →
Change All…**.

## Getting Started

### Prerequisites

- Node.js 20+ and npm (the Angular/Electron toolchain is installed via `npm install`)

For building the Windows installer only (see below), you also need:
- .NET 10 SDK
- The sibling [`mdzip-win-prev`](https://github.com/mdzip-project) repository checked out next to this one (or pointed to via `MDZIP_WIN_PREV_DIR`), which provides the Explorer preview handler

For building the Linux `.deb` and `.rpm`, you also need the sibling [`mdzip-linux-prev`](https://github.com/mdzip-project/mdzip-linux-prev) repository checked out next to this one (or pointed to via `MDZIP_LINUX_PREV_DIR`), which provides the GNOME Files preview, and `rpmbuild` for the `.rpm`.

For building the Mac app, you also need Xcode and the sibling [`mdzip-mac-prev`](https://github.com/mdzip-project/mdzip-mac-prev) repository checked out next to this one (or pointed to via `MDZIP_MAC_PREV_DIR`), which provides the Quick Look preview and thumbnails.

### Installation

```bash
npm install
```

### Development

Start the Angular dev server and Electron together:

```bash
npm start
```

This will:
1. Start the Angular dev server on `http://localhost:4300`
2. Launch the Electron application once Angular is ready

`npm start` does **not** require the preview-handler prerequisites above.

> **After updating a bundled `@mdzip/*` dependency (editor, editor-ng, core-js),
> fully restart `npm start`.** The Angular dev server bundles these into the app
> when it boots and does **not** pick up `node_modules` changes while running, so
> the editor in the Electron window keeps showing the old version until the dev
> server is restarted. If a restart doesn't seem to take effect, make sure there
> isn't an **orphaned `ng serve` still holding port 4300** from a previous
> session — a stale server makes Electron load the old bundle. Check with
> `Get-NetTCPConnection -LocalPort 4300 -State Listen` and stop that process, or
> clear `.angular/cache` and restart. (`npm start` now uses
> `concurrently --kill-others`, so closing the Electron window also stops the dev
> server — this should keep orphans from accumulating.)

### Building

Build just the web bundle:

```bash
npm run build:angular
```

Build the full Windows installer:

```bash
npm run build
```

This bumps the patch version, regenerates about-data, builds the preview handler
(`dotnet publish` of the sibling `mdzip-win-prev` project into
`build/preview-handler/`), produces the production Angular bundle, and packages a
signed-capable NSIS installer under `dist/`.

> The full installer build requires the .NET 10 SDK and the `mdzip-win-prev`
> sibling repo. Without them the `build:preview-handler` step fails with a clear
> message — use `npm run build:angular` / `npm start` if you only need the app
> itself. Installers are currently shipped unsigned.

### Testing

Run the test suite:

```bash
npm test
```

## Project Structure

```
mdzip-studio/
├── src/                    # Angular application source
│   ├── app/               # Angular components and services
│   │   ├── app.component.ts
│   │   ├── app.config.ts
│   │   └── app.routes.ts
│   ├── styles.scss        # Global styles
│   ├── index.html         # Entry HTML
│   └── main.ts            # Angular bootstrap
├── electron/              # Electron main process
│   ├── main.js           # Main process entry
│   └── preload.js        # IPC preload script
├── scripts/              # Build helpers (version bump, about-data, preview handler)
├── build/                # Installer resources (icon, installer.nsh)
├── dist/                 # Build output (git-ignored)
├── package.json          # Dependencies and scripts
├── angular.json          # Angular configuration
├── tsconfig.json         # TypeScript configuration
├── vitest.config.ts      # Test runner configuration
└── README.md             # This file
```

## Architecture

MDZip Studio is built with:

- **Electron**: Desktop application shell
- **Angular**: UI framework
- **TypeScript**: Type-safe development
- **@mdzip/core-js**: Archive format library
- **@mdzip/editor**: Framework-independent workspace engine
- **@mdzip/editor-ng**: Angular component wrapper

## Markdown Support

MDZip Studio supports standard Markdown editing with CommonMark syntax and previews content with GitHub Flavored Markdown-style rendering.

- CommonMark-based editing
- GFM-style preview rendering
- Sanitized HTML output
- Highlighted fenced code blocks
- Common Markdown extras such as tables, task lists, strikethrough, and autolinks

### Dependency Hierarchy

```
@mdzip/core-js
      ↓
@mdzip/editor
      ↓
@mdzip/editor-ng
      ↓
mdzip-studio (Electron + Angular)
```

## Features

- Create, open, and save `.mdz` archives and standalone Markdown files
- Browse archive contents (documents and assets) in a tree view
- Edit Markdown with a live split editor/preview
- Render Mermaid diagrams (` ```mermaid ` blocks) inline in the preview
- Manage embedded assets and images
- Edit archive manifest metadata
- Validate archives against the MDZip specification
- Convert a Markdown file into an `.mdz` archive
- Read-only files are indicated in the title and protected from accidental
  in-place saves (Save As writes a copy)

### Desktop integration (Windows)

- `.mdz` file association — double-click to open in MDZip Studio
- `.md` files list MDZip Studio under **Open with**; an optional installer
  checkbox can also make it the default `.md` editor (Windows protects an
  existing default, so it applies only when `.md` has no current association)
- Optional Explorer **preview handler** for `.mdz` files (all-users install),
  with thumbnails: the title and author, or the cover image when the manifest
  names one
- Native Open/Save dialogs and menus

### Desktop integration (Linux)

The `.deb` and `.rpm` (not the AppImage, which can't install system files) add:

- the `.mdz` file type, with MDZip's file icon, opened by MDZip Studio
- MDZip Studio under **Open With** for Markdown files, with `.mdown`,
  `.mkdn`, `.mdwn`, `.mdtxt` and `.mdtext` recognized as Markdown too
- a preview in GNOME Files: select a `.mdz` or Markdown file and press
  Space. It's the Sushi plugin from
  [`mdzip-linux-prev`](https://github.com/mdzip-project/mdzip-linux-prev);
  with GNOME 50 and earlier, **Help → System Integration** turns it on for
  your account.
- thumbnails of `.mdz` files in GNOME Files, Nemo and Dolphin: the title and
  author, or the cover image when the manifest names one. The `.deb`
  recommends `python3-gi-cairo`, which draws their text best.
- a preview in Nemo on Linux Mint (Cinnamon): select a `.mdz` or Markdown
  file and press Space. It's the same repo's viewer for nemo-preview.
- search inside `.mdz` files, in Nemo's content search and in GNOME Files (in
  the folders GNOME indexes). GNOME reads files from before the installation
  once they're saved again, or after `localsearch reset -f FOLDER`.

## References

- [MDZip Organization](https://github.com/mdzip-project)
- [MDZip Specification](https://github.com/mdzip-project/mdzip-spec)
- [MDZip Website](https://mdzip.org)

## Development Guidelines

- Favor simplicity and transparency
- Focus on spec compliance
- Demonstrate MDZip best practices
- Avoid feature bloat

## License

Apache License 2.0 — see the [LICENSE](LICENSE) file for details.
