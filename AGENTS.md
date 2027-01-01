# MDZip Studio - Development Guide

## Project Overview

MDZip Studio is a reference desktop application for the MDZip ecosystem, built with Electron, Angular, and TypeScript. It demonstrates best practices for creating, viewing, editing, and validating MDZip archives.

**References:**
- [MDZip Specification](https://github.com/mdzip-project/mdzip-spec)
- [MDZip Organization](https://github.com/mdzip-project)
- [MDZip Website](https://mdzip.org)

## Repository Boundaries

Do not modify sibling repositories (for example `mdzip-editor`, `mdzip-core-js`,
or `mdzip-mark`) unless the user explicitly asks for cross-repository edits.
When a requested change belongs in another MDZip repo, the normal procedure is
to file a GitHub issue or enhancement request in that repo and keep Studio
changes limited to this repository.

**Design documents** — read these before working on features or UI, when you have them
(`private/` is on the maintainer's computer, not in the repository):
- `private/design/MDZip Studio Plan.md` — goals, scope, and phased roadmap
- `private/design/UX.mdz` — UX designs and interaction specs (open in MDZip Studio to view)
- `private/design/Enhancements.mdz` — proposed enhancements and feature ideas (open in MDZip Studio to view)

## Platforms and releases

MDZip Studio ships for **Windows** (NSIS installer + portable), **Linux**
(`.deb`, `.rpm` + AppImage) and **macOS** (universal `.dmg` + `.zip`). Tag pushes
(`v*`) run `.github/workflows/release.yml`, which builds each platform on its
own runner into one draft GitHub release; see `private/RELEASE_CHECKLIST.md`
(kept on the maintainer's computer; `private/` is not in the repository).

- `electron-builder` only builds for the host OS. The macOS target can only be
  built on a Mac (CI uses `macos-15`); Windows and Linux outputs must not change
  when editing the `build.mac` section of `package.json`.
- macOS builds are **ad-hoc signed and not notarized** (`mac.identity: "-"`);
  there is no Apple Developer account. Document types (`.mdz` exported as
  `org.mdzip.mdz`, `.md` imported as an alternate handler) live in
  `mac.extendInfo`. Icons are `build/icon.icns` and `build/mdz.icns`, wrapped
  from the PNGs by `scripts/make-icns.cjs`.
- The Mac app contains a Quick Look preview and thumbnails for Finder,
  `MDZipPreview.appex` and `MDZipThumbnails.appex` in `Contents/PlugIns`, and
  Spotlight's importer, `MDZip.mdimporter` in `Contents/Library/Spotlight`.
  `scripts/build-quick-look.cjs` builds them from the sibling `mdzip-mac-prev`
  repo (`MDZIP_MAC_PREV_DIR`) in `prebuild`, on macOS only, and electron-builder's
  `afterPack` hook, `scripts/add-quick-look.cjs`, puts them in the app. They keep
  their own signatures: never sign the app with `--deep`, which drops the
  extensions' entitlements, and macOS then ignores them without an error.
- Releases build the previews from the commits of `mdzip-win-prev`,
  `mdzip-linux-prev` and `mdzip-mac-prev` recorded in `preview-versions.json`.
  A merged preview change ships only once `node scripts/preview-versions.mjs update`
  has recorded it. Local builds use the sibling checkouts as they are.
- Windows-only features (Explorer preview handler, default Markdown editor
  button, portable mode) are not available on macOS or Linux.
- The Linux `.deb` and `.rpm` install files outside `/opt` from
  `build/linux-root`, which `scripts/stage-linux-files.cjs` makes (in
  `prebuild`, on Linux only) and `deb.fpm` / `rpm.fpm` map to `/`: the `.mdz`
  file type with its icon (`build/linux`), the GNOME Files preview (a
  Sushi plugin, and its viewer for Sushi 50 and earlier), the Nemo preview
  (a nemo-preview viewer), the thumbnailer and search inside `.mdz` files (a
  Nemo helper, and a LocalSearch module compiled with `cc`), all copied
  from the sibling `mdzip-linux-prev` repo (`MDZIP_LINUX_PREV_DIR`). Linux has no `fileAssociations`: electron-builder
  would write the file type itself, always with the generic document icon.

## Architecture

### Dependency Stack
```
@mdzip/core-js (archive format library)
      ↓
@mdzip/editor (framework-independent workspace engine)
      ↓
@mdzip/editor-ng (Angular component wrapper)
      ↓
mdzip-studio (Electron + Angular desktop app)
```

### Technology Stack
- **Electron 42+**: Desktop application runtime
- **Angular 21**: UI framework with standalone components
- **TypeScript 5.9+**: Type-safe development
- **SCSS**: Styling
- **RxJS**: Reactive state management
- **PrimeNG 21**: UI component library

## Project Structure

```
mdzip-studio/
├── src/
│   ├── app/
│   │   ├── core/
│   │   │   └── services/           # Core business logic
│   │   │       ├── archive.service.ts     # Archive state management
│   │   │       ├── validation.service.ts  # Validation logic
│   │   │       ├── file.service.ts        # File I/O (Electron IPC)
│   │   │       ├── storage.service.ts     # Local storage/preferences
│   │   │       └── dialog.service.ts      # Modal dialogs
│   │   ├── modules/
│   │   │   ├── welcome/            # Home screen
│   │   │   ├── navigation/         # Left sidebar
│   │   │   ├── workspace/          # Workspace container
│   │   │   ├── editor/             # Markdown editor
│   │   │   ├── preview/            # Markdown preview
│   │   │   ├── assets/             # Asset browser
│   │   │   ├── manifest/           # Manifest editor
│   │   │   ├── validation/         # Validation results display
│   │   │   └── dialogs/            # Dialog container
│   │   ├── app.component.ts        # Root component (hosts MdzipWorkspaceComponent)
│   │   ├── app.config.ts           # Angular app configuration
│   │   └── app.routes.ts           # Route configuration
│   ├── main.ts                     # Angular bootstrap
│   ├── index.html                  # Entry HTML
│   └── styles.scss                 # Global styles
├── electron/
│   ├── main.js                     # Electron main process
│   └── preload.js                  # IPC preload script
├── package.json                    # Dependencies and scripts
├── angular.json                    # Angular CLI configuration
├── tsconfig.json                   # TypeScript configuration
├── vitest.config.ts                # Test runner (Vitest)
└── README.md                       # Usage documentation
```

## Core Services

### ArchiveService
Central state management for MDZip archives using RxJS BehaviorSubjects.

**Key Methods:**
- `createNewArchive(name, mode)` - Create new archive
- `openArchive(path)` - Load archive from file
- `addDocument(document)` - Add document to archive
- `updateDocument(id, content)` - Update document content
- `removeDocument(id)` - Delete document
- `addAsset(asset)` - Add asset to archive
- `removeAsset(id)` - Delete asset
- `updateManifest(manifest)` - Update archive manifest
- `saveArchive()` - Save archive to file
- `closeArchive()` - Close current archive

**Observable Streams:**
- `currentArchive$` - Current archive state
- `recentFiles$` - Recent files list

### ValidationService
Validates archives against MDZip specification.

**Key Methods:**
- `validateArchive(archive)` - Full archive validation
- `validateManifest(manifest)` - Manifest validation
- `validateMarkdown(content)` - Markdown content validation

Returns `ValidationResult` with errors array and valid flag.

### FileService
File I/O operations (currently stubs - needs Electron IPC implementation).

**Key Methods:**
- `openFile(filters)` - Show file open dialog
- `saveFile(defaultPath, filters)` - Show save dialog
- `readFile(path)` - Read file contents
- `writeFile(path, data)` - Write file contents
- `fileExists(path)` - Check file existence
- `directoryExists(path)` - Check directory existence

### StorageService
Local storage wrapper for preferences and state.

**Key Methods:**
- `setItem(key, value)` - Save to localStorage
- `getItem<T>(key, defaultValue)` - Load from localStorage
- `getRecentFiles()` - Get recent files list
- `addRecentFile(path)` - Add to recent files
- `setTheme(theme)` - Save theme preference

### DialogService
Modal dialog management.

**Key Methods:**
- `openManifestDialog(manifest)` - Edit manifest
- `openValidationDialog(data)` - Show validation results
- `closeDialog()` - Close modal
- `confirmDialog(message)` - Confirmation dialog

## Component Hierarchy

```
AppComponent (root — manages all archive state)
├── MdzipWorkspaceComponent (@mdzip/editor-ng, selector: mdzip-workspace)
│   └── MdzipWorkspaceView (@mdzip/editor — full editor UI rendered into a host div)
└── p-dialog (PrimeNG — "Create Document" modal)
```

The sidebar, tabs, media panel, and internals panel are all inline in `AppComponent`'s template. Standalone Angular modules from `src/app/modules/` exist but are not yet wired into the main app shell.

## Phase 1 Implementation Status

### ✅ Complete
- [x] Project structure and setup
- [x] Electron main process with IPC (open/save dialogs, file I/O)
- [x] Angular 21 app configuration with PrimeNG
- [x] Core services (Archive, Validation, Storage, Dialog)
- [x] `@mdzip/editor-ng` integrated as the workspace editor
- [x] `@mdzip/core-js` used for archive parsing and packaging
- [x] Archive open/save (Electron IPC + web file picker)
- [x] Internals panel (manifest fields, validation summary)
- [x] Media panel (asset tile/list view)
- [x] Document sidebar with tree view

### 🔄 In Progress / TODO
- [ ] Theme support (light/dark mode)
- [ ] Keyboard shortcuts
- [ ] Settings dialog
- [ ] Recent files list in welcome screen

### 📋 Phase 2+ (Future)
- [ ] Archive-wide search
- [ ] Manifest designer UI
- [ ] Archive inspector
- [ ] Spec conformance reporting
- [ ] AI context package builder
- [ ] Token analysis

## Development Workflow

### Running the Application

```bash
# Install dependencies
npm install

# Start development (Angular + Electron)
npm start

# This will:
# 1. Start Angular dev server on http://localhost:4300
# 2. Launch Electron app once Angular is ready
# 3. Open DevTools in Electron window
```

### Building for Production

```bash
# Build and package
npm run build

# Creates optimized bundles and Electron package
```

### Testing

```bash
# Run unit tests
npm test

# Test configuration in vitest.config.ts
```

## Key Implementation Notes

### State Management
- Uses Angular signals (`signal`, `computed`) for reactive state in `AppComponent`
- `ArchiveService` holds the in-memory `MDZipArchive` model (documents, assets, manifest)
- `workspaceBytes` signal holds the raw `.mdz` bytes passed to `<mdzip-workspace>`
- `latestWorkspaceBytes` caches the most recent bytes emitted by the editor (used for save)

### MDZip Library Integration
- `@mdzip/editor-ng` provides `<mdzip-workspace>` — pass `[bytes]`, `[mode]`, `[controls]`, etc.
- `@mdzip/editor` provides `MdzipWorkspaceView`, types (`MdzipWorkspaceSnapshot`, `MdzipWorkspaceChange`, etc.)
- `@mdzip/core-js` provides `MdzPackagerCore.buildArchive()` and `MdzArchiveCore.open()` for building/parsing `.mdz` files

### Styling
- SCSS for component styles
- Global styles in `src/styles.scss`
- PrimeNG theming via `@primeng/themes`
- Flexbox for layout

### IPC (Electron ↔ Renderer)
- Preload script exposes `window.mdzipStudio` with `openDocument` and `saveDocument`
- Main process handles file dialogs and file system read/write via `ipcMain.handle`

### Help pages
- `src/assets/help/mdzip-studio-help.mdz` is **generated**: don't edit it. Its
  pages are mdzip.org's `docs-src/studio-*.mdz` (the list is in
  `src/app/modules/help/help-pages.ts`). Edit those, with the site's link forms
  (`studio-import-export.html`, `../studio.html`, `cli.html`), then run
  `npm run sync:help` here, which rewrites the links for the archive.
  `npm run sync:help -- --check` says whether it's up to date.

## Next Steps for Implementation

1. **Theme support**
   - Wire light/dark toggle to `initialColorScheme` on `<mdzip-workspace>`
   - Persist preference via `StorageService`

2. **Recent files welcome screen**
   - Surface `StorageService.getRecentFiles()` on the empty state
   - Allow reopening from the list

3. **Settings dialog**
   - Theme selection
   - Keyboard shortcuts reference

## Testing Strategy

- Unit tests for services (validation logic)
- Component tests for UI interactions
- Integration tests for archive workflow
- E2E tests for complete user flows

## Performance Considerations

- Archive loaded entirely in memory (OK for Phase 1)
- Lazy load large documents if needed
- Debounce markdown preview rendering
- Virtual scrolling for large asset lists (future)

## Changelog

- Start a line that's only for some systems with their names: "On Windows, …", "On Mac, …", "On Windows and Linux, …". **Help → About** goes by those words to leave out other systems' changes (`src/app/modules/about/platform-notes.ts`).

## Security Notes

- Electron: contextIsolation enabled for security
- IPC: Explicit allowlist of exposed APIs
- File access: Only through Electron IPC (no direct FS)
- No eval/unsafe inline scripts

## Debugging

- DevTools open in Electron window (development)
- Console logs in both main and renderer processes
- Chrome DevTools for Angular component debugging
- Angular DevTools browser extension recommended

## Additional Resources

- [Angular 21 Docs](https://angular.io)
- [Electron Docs](https://www.electronjs.org/docs)
- [RxJS Docs](https://rxjs.dev)
- [PrimeNG Docs](https://primeng.org)
- [MDZip Spec](https://github.com/mdzip-project/mdzip-spec)
