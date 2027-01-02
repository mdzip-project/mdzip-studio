# Changelog

All notable changes to MDZip Studio are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Math: LaTeX formulas are drawn in the preview, in PDFs and prints, and in the file previews on Windows, Mac and Linux. Write `$x^2$` in text, or `$$` around a formula on lines of its own, as on GitHub. Prices and other dollar signs stay text.
- On Windows, File Explorer shows a thumbnail for each `.mdz` file: a page with the document's title and author (or page count), or its cover image when it has one. It comes with Windows Explorer integration, and **Help → System Integration** turns it on and off together with the preview.
- On Windows, File Explorer's search finds `.mdz` files by the words in their documents, not just by name, in the folders Windows indexes. It comes with Windows Explorer integration, and **Help → System Integration** turns it on and off. Windows keeps those words in its index on your computer, as it does for other documents, and after you turn this off it keeps the ones it has until a file changes or you rebuild the index. It may not look inside files you already had until Windows restarts.
- On Mac, Finder shows a thumbnail for each `.mdz` file: a page with the document's title and author (or page count), or its cover image when it has one. Open Studio once after updating, so macOS finds it.
- On Mac, Spotlight and Finder's search find `.mdz` files by the words in their documents, not just by name. Open Studio once after updating, so macOS finds it. Spotlight keeps those words in its index on your Mac, as it does for other documents. **Help → System Integration** turns it on and off for your account.
- On Linux, with the `.deb` or `.rpm`, file managers find `.mdz` files by the words in their documents, not just by name: Nemo with its content search, and GNOME Files and KDE's Dolphin in the folders those desktops index. GNOME and KDE look inside `.mdz` files you already had once they're saved again. **Help → System Integration** turns it on and off for your account.
- On the start screen, point at a recent file for a button that shows it in your file manager.
- In a beta, **Go back to the latest full release** in **Help → About** replaces it with that version. A beta you installed yourself starts with **Get beta versions** on.
- **Help → About** has **Check for updates automatically**, on by default. Turn it off and Studio asks GitHub about new versions only when you tell it to.
- **Help → Privacy Policy** shows MDZip's privacy policy, which lists everything Studio connects to. It's part of Studio's help, so it opens offline too, and **Help → About** has a link to it.
- Pin a recent file on the start screen to keep it at the top, however many others you open. Pinned files also come first in **File → Open Recent**, and **Clear** leaves them in place.
- The file previews on Windows, Mac and Linux say when they haven't loaded a document's images from the web, and show each as a labeled box instead of a broken picture. A link opens the file in Studio; on Windows and Linux, a second one goes straight to saving the images in an `.mdz` file.

### Changed

- Studio has its own icon: the MDZip folder with a pencil, on a slate blue tile. `.mdz` files keep the MDZip icon, so the app and its documents are easier to tell apart. A shortcut pinned to the taskbar can show the old icon until you unpin it and pin it again.
- Documents open in **View**, to read them, instead of Split. The buttons at the top of the document switch to Split or Edit as before. New and empty documents still open in Split, ready to type, and so do Mermaid files, with the diagram beside its source. Reloading or converting a document keeps the view it's in.
- The start screen's preview of a recent file shows each image from the web as a labeled box, and says they aren't loaded, as the File Explorer preview does.
- With **View → Load Remote Images** off, a document shows each image from the web as a labeled box instead of a broken picture.
- **Check for Updates** and **Download Update** in the menus open **About**, which has what's new, the download's progress and the button to install it, instead of a series of messages. What's new there leaves out changes that are only for other systems. The dot on **Help** stays until the update is installed, and the menu item then says **Install Update**.

### Fixed

- Footnotes in a long document keep their numbers. They could show as 7 and 8 instead of 1 and 2 after the preview was drawn again, as it is while you type.
- Switching between light and dark keeps your place in the document, in Studio and in the File Explorer, Quick Look and Linux previews. It used to go back to the top.
- Turning off **View → Load Remote Images** takes effect at once, in every open window. Images a window had already shown used to stay until Studio was restarted.
- Exporting a document you imported with **Conversion notes** on no longer shows a warning that the notes were left out. Studio adds them for you to read, not to export.
- The Import dialog's message when no program can convert a file reads properly for every kind of file.
- Pointing at a recent file on the start screen never loads a background image from the web that the file asks for.
- On Mac, **Help** lists **Download Update** when there is one, as the dot on it suggests. It was only in the **MDZip Studio** menu.
- On Linux, with the `.deb` or `.rpm`, Studio can install another update after one has reopened it. It had to be closed and opened again first, and **Restart and install** did nothing.
- **Help → About** says when an update wasn't installed, for example because the password window was closed.
- On Windows, the File Explorer preview's log no longer names the files you preview, and stays small. A log with names in it is deleted the first time you use the new preview.
- On Windows, since 1.12.0-beta.1: thumbnails in File Explorer no longer have small black corners. Files you looked at with that beta can keep theirs until they change.

## [1.11.1] - 2027-01-01

### Added

- **Help → About** has **Get beta versions**, off by default: Studio then offers test versions before a release, and the full release when it's out. A beta may have bugs, so keep copies of important files. Turn it off and you keep the version you have until a newer full release is out.

## [1.11.0] - 2026-12-28

### Added

- Studio opens every common Markdown extension: `.markdown`, `.mdown`, `.mkdn`, `.mkd`, `.mdwn`, `.mdtxt` and `.mdtext` as well as `.md`. On Windows, Studio appears under **Open with** for each, and you can make it the default app for any of them in **Settings → Default apps**. On Mac and Linux, it's under **Open With** for each too; on Linux that needs the `.deb` or `.rpm`, which didn't offer Studio for Markdown files before. Saving keeps the file's own extension.
- File Explorer previews Markdown files as well as `.mdz`: `.md` and the other extensions above, with the pictures beside them. It's the installer's new **Preview Markdown files too** option, on by default with Windows Explorer integration (`/mdzipNoMarkdownPreview` for a silent install, `/NoMarkdownPreview` with Chocolatey). Where another program's Markdown preview is set up for everyone, Studio leaves it in place. PowerToys' Markdown preview, while it's on, is the one File Explorer shows.
- File Explorer previews `.mdz` files in project mode, which used to show only a message: the starting document first, with the others in the file list.
- On Mac, Finder previews `.mdz` and Markdown files with Quick Look: select one and press Space, or show the preview pane. It's the same reading view as Studio, with the pictures, Mermaid diagrams and an archive's file list, light or dark with the system. Open Studio once after installing it, so macOS finds the preview. If another app also previews these files, macOS chooses which one to show.
- On Linux, the `.deb` and `.rpm` preview `.mdz` and Markdown files in GNOME Files: select one and press Space. It's the same reading view as Studio, with the pictures, Mermaid diagrams and an archive's file list, light or dark with the desktop. With GNOME 51 or later (Fedora 45, for one) it's on for everyone; with GNOME 50 and earlier (Ubuntu 26.04 LTS), **Help → System Integration** turns it on for your account. The AppImage can't install it.
- On Linux Mint, the `.deb` adds the same preview to Nemo: select a `.mdz` or Markdown file and press Space.
- On Linux, `.mdz` files have thumbnails in GNOME Files, Nemo and KDE's Dolphin: a page with the document's title and author (or page count), or its cover image when it has one. Dolphin's Information panel (F11) shows the document's first lines too.
- On Linux, **Help → System Integration** says whether your file manager can preview `.mdz` files, and gives the command that installs or updates its previewer when that's what's missing.
- Previews show where a link goes: with the mouse over one, the link is highlighted and its address shows in the bottom corner.
- Studio opens Mermaid diagram files (`.mmd` and `.mermaid`): the diagram beside its source, drawn again as you type. **Save** keeps the file plain Mermaid source, and **Save As** a `.md` or `.mdz` puts the diagram in a document. On Windows, Studio appears under **Open with** for them; it isn't made the default.
- Drop a document on the Studio window to open it. If the window already has one open, the dropped one opens in a new window. Dropping on the source text or the file list still adds the file there.
- **Help → About** says whether a newer Studio is out and what's new in it, including any versions you skipped. **Download update** gets it while you work, then **Restart and install** installs it.
- The start screen previews your recent files: point at one, or move to it with the keyboard, and its first page fades in beside the list, with its pictures and diagrams. Nothing opens or changes, and pictures from the web aren't loaded. **View → Preview Recent Files** turns it off.
- When you aren't pointing at a recent file, that side of the start screen has something useful: a welcome the first time you use Studio, with a sample document to try; what's new after an update; and otherwise a tip.
- **Help → Report a Problem…** opens a new report on Studio's GitHub page, with your Studio version and operating system filled in. It says first that you'll need a GitHub account and that reports are public.
- **View → Appearance** makes all of Studio light or dark, or follows the system: menus, dialogs, help and every open window. The editor's light/dark button is now the same choice; it used to change only that window's document. Printing and PDFs stay light.

### Changed

- The edit pane is plainer: a light gray page (dark gray in dark mode), with formatting shown by weight and shades of gray instead of color.
- **Clear**, above the recent files on the start screen, asks before it empties the list.
- File Explorer previews no longer need .NET, so installing Studio for all users with Windows Explorer integration no longer downloads and installs the .NET 10 Desktop Runtime. On a PC without it, that took 10 to 15 minutes; now the whole install takes about 20 seconds. The preview is a single native file, and it shows documents with the same reading view as Studio. Updating keeps your previews and moves them to the new one. The .NET 10 Desktop Runtime stays installed if you have it; Studio no longer uses it, so you can remove it in **Settings → Apps** if nothing else needs it.
- The installer shows MDZip's own picture beside its first and last pages.
- On Windows, **Help → System Integration** names the app that opens `.md` files, or says that none is chosen, instead of "Another app". It also says which app opens `.mdz` files when that isn't Studio.

### Removed

- The installer's **Make MDZip Studio the default editor for .md files** option. Windows doesn't let an installer choose the default app, so it almost never did anything; Studio already offers, the first time it starts, to open the place where you choose it. `/mdzipMakeMdDefault` (Chocolatey: `/MakeMdDefault`) is still accepted, and does nothing.

### Fixed

- File Explorer previews `.mdz` files whichever app opens them. Installing another app that opens `.mdz` (SoloMD, for one) could turn Studio's preview off. The installer now also registers the preview where Windows looks for every `.mdz` file, unless another program's preview is already there.
- A silent upgrade without `/mdzipExplorerIntegration` keeps Windows Explorer integration that an earlier install put in. It used to lose the File Explorer preview.
- Turning off File Explorer previews in **Help → System Integration** works again. It only hid them for you, and current Windows 11 ignores that, so it now turns them off (or back on) for everyone on the computer, after Windows asks for an administrator's permission. Upgrading Studio keeps them off.
- On Linux, `.mdz` files show MDZip's file icon instead of a plain document.
- **Save As** no longer opens the document again: you stay on the file you were on, and can still undo. Reloading an `.mdz` from disk also keeps you on the file you were on, instead of going back to its first page.
- On Mac, the source text and inline code are in a fixed-width font again. Since 1.9.1, Studio's Mac app was missing the file that says which fonts to use, and showed them in Times.
- Scrollbars are dark in dark mode. They stayed bright.
- Studio carries on when the terminal it was started from closes. It could show "A JavaScript error occurred in the main process".
- Undo stays in the file you're editing. After opening another file in an `.mdz`, Ctrl+Z could replace its text with the text of the file you came from, and saving kept that. Opening another file now starts its undo history afresh.

## [1.10.0] - 2026-12-20

### Added

- Images from the web can go inside the file. When a document uses images from the web, Convert to MDZip offers to download them into the file, and so do Save As `.mdz`, Pack Folder and Import. **File → Download Web Images…** does it for any open document. Studio says which images it couldn't get and why, and those keep their links. Nothing is downloaded unless you say so.
- An `.rpm` package for Fedora, openSUSE and other distros that use RPM. It installs MDZip Studio with an app-menu entry and the `.mdz` file type, and updates itself like the `.deb`.

### Changed

- `.mdz` files use the MIME type `application/vnd.mdzip+zip` from MDZip specification 1.2.2. The old name, `application/vnd.mdzip`, is still recognized. On Linux, the `.deb`, `.rpm` and AppImage register the new name, and Studio opens files labelled with either. On macOS, the `org.mdzip.mdz` type lists both names. The web version labels downloaded archives with the new name.

### Fixed

- Exporting a project as one document (its linked documents combined) could give two headings the same identifier when a heading in another document got a name the main document already used, so links went to the wrong heading. The second one is now numbered and links follow it (mdzip-pandoc 0.9.1).

## [1.9.1] - 2026-12-01

### Added

- **A portable `.zip`** for Windows: the portable version, already unpacked, so it starts at once. Unzip it into a folder of its own and run `MDZip Studio.exe`; it keeps its settings in a **MDZip Studio Data** folder beside it, like the portable `.exe`.
- The release page lists what each download is, with a link to it.

### Changed

- The portable `.exe` starts in about half the time.
- System Integration's AI tools tab calls Cursor by its new name, Grok Build.
- Clicking a link to a web page in System Integration no longer has it check everything again when you come back from the browser.
- System Integration lets you choose how to install a program. Where there's more than one way (winget, Scoop, Chocolatey), the button names the one Studio picked, for example **Install with Scoop**, and its arrow lists the others. Studio tries the one you pick first from then on. Without Scoop, the list offers to install it first (for you only, no administrator rights), then the program with it.
- An installed program's card in System Integration says what installed it, for example **Installed with Scoop, version 3.14**.
- The Chocolatey package no longer depends on the `dotnet-10.0-desktopruntime` package, which pulled in Visual C++ and Windows update packages that could fail and stop the install. Studio's installer installs the .NET 10 Desktop Runtime itself when the File Explorer preview needs it.

### Fixed

- System Integration no longer installs with winget where winget runs but installs nothing, as on some managed work PCs. It now checks that winget's own source answers, and otherwise uses Scoop or Chocolatey.
- A command run from System Integration that fails says so in its window, with its error code, instead of just leaving a prompt.
- System Integration's terminal windows find programs installed since Studio started (Node.js, Python, Scoop), without restarting Studio.
- Export draws Mermaid diagrams as pictures in Word, EPUB, OpenDocument, PowerPoint, Rich Text and web pages, as the preview draws them. They came out as their source. It needs nothing installed: not the Mermaid CLI, Node.js or a browser. A diagram with a mistake stays as source, and the export's warnings say what's wrong with it (mdzip-pandoc 0.9.0).
- An exported Word, OpenDocument or PowerPoint file records how it was made, as custom document properties (in Word: **File → Info → Properties → Advanced Properties → Custom**): the Studio, Pandoc and mdzip-pandoc versions, the Pandoc command, and what became of its Mermaid diagrams. They name no folders.
- In View, the search button's tip says **Find** instead of **Find/replace**, since View only finds, and names the shortcut as Ctrl+F (⌘F on a Mac) instead of "Mod-F" (`@mdzip/editor` 2.7.1).
- The installer no longer downloads and installs the .NET 10 Desktop Runtime when it's already installed. It missed it every time, which added minutes to each install and update.
- While System Integration checks again, its buttons wait and **Check Again** says **Checking…**. After an install or uninstall, that card shows **Checking…** instead of its old state.

## [1.9.0] - 2026-11-30

### Added
- **Video in documents.** A video in the `.mdz` plays in the preview, and a link to it with a time (`reel.mp4#t=1:23`) plays it from there. A video beside the `.mdz` (`../reel.mp4`) plays too, when you click it; its hover tip says where the file is. **File → Trust Files in This Folder** lets such videos in the `.mdz`'s folder, or below it, load without the click.
- **AI tools in System Integration.** Connect the MDZip MCP server to Claude Desktop, Claude Code, Codex, GitHub Copilot or Cursor with one click, so they can read, search and edit `.mdz` files. It needs Node.js 20 or later.

### Changed
- **System Integration has tabs**: Windows, Import & export and AI tools, instead of one long list. A dot on a tab means one of its cards needs attention or has an update.
- **System Integration finds a Python markitdown-mdz can use.** When `py` or `python3` runs a Python that's too new (3.15) or too old (a Mac's 3.9), but 3.10 to 3.14 is installed too, the markitdown-mdz card installs, updates and uninstalls with that one (`py -3.14`, `python3.14`) instead of asking for another Python.
- **System Integration works where winget is blocked.** On Windows, when winget is missing or turned off by Group Policy, Pandoc and Typst install with Scoop or Chocolatey, and the mdz command line with its own install script. With none of these, the card links to the download page. An installed program is updated and uninstalled with the tool that installed it.

### Fixed
- **A link to a picture or another file in the document opens it**, at full size for a picture, as clicking it in the contents pane does. It used to do nothing (`@mdzip/editor` 2.7.0).
- **Links that aren't web or mail links no longer leave Studio.** Studio handed any link it didn't recognize to the system, so a `file:` link in a document opened that file with whatever the system opens it with, a program included. Web (`http`, `https`) and mail links still open in the browser or mail app; other links do nothing.

## [1.8.0] - 2026-11-23

### Added
- **File → Import…** (#33) turns a Word, PowerPoint, Excel, PDF (text only), web page, EPUB, OpenDocument, Rich Text, Jupyter, LaTeX, reStructuredText or Org file into an `.mdz`, pictures included, with Pandoc or markitdown-mdz. It can keep the original's look (picture sizes, complex tables, fonts and colours), its Word styles for exporting back to Word, a copy of the original, and notes on what didn't come across.
- **File → Export…** (Ctrl+E, #41) saves a document as Word, PDF, a one-file web page, EPUB, OpenDocument, PowerPoint, Rich Text or LaTeX, optionally with the pages it links to. PDF needs nothing installed; the others need Pandoc. Import and Export show the command they run, to copy.
- **File → Insert Word Template** gives exported Word documents your own styles.
- **A document's own stylesheet.** An `.mdz` can name `styles/style.css` in its manifest, and the preview, Print and PDF use it, in light and dark. **View → Document Style** turns it off.
- **Help → System Integration…** (#11). On Windows: whether Studio opens `.md` files, whether File Explorer previews `.mdz` files and whether Outlook blocks them, with buttons to fix each. Everywhere: the programs Import and Export use (Pandoc, Typst, rsvg-convert, Mermaid CLI, markitdown-mdz, `mdz`), with **Install**, **Update** and **Uninstall**. The portable version offers to install Studio.
- **Help → About** says whether Studio is the portable or installed version (Windows).
- **MDZip Studio Help** (F1): Studio's help, offline, in its own window. The **(?)** on each System Integration card opens its section.
- **View → Reading View** opens the document in its own window for reading.
- **Outline panel**: a table of contents beside the preview, on the left or right.
- **Find in View** searches the rendered document.
- **Extract…** saves files from a document to disk, and **Open in Word** (or another app) edits a file in the document, with your changes coming back (#29).
- Files the preview can't show, such as a Word document or a ZIP, show a card with **Extract…** and **Replace…**.

### Changed
- **The manifest opens as a form or as JSON** (#43), and the JSON can be edited, with problems marked as you type. This replaces the Settings/JSON view.
- **Print** shows its progress, with Cancel, and no longer times out on long documents with many pictures.
- In Split, the source stays level with the preview.
- **Help → Known Issues** and **Help → Change Log** open in help windows.
- **Help → Set as Default for .md Files…** is replaced by System Integration, as Windows 11 refuses it.

### Fixed
- Empty table rows are a full line tall in the preview and when printed.

## [1.7.0] - 2026-11-07

### Added
- **MDZip Studio for macOS.** One `.dmg` runs natively on Apple Silicon and Intel Macs (macOS 12 or later). The app isn't signed by Apple, so the first launch needs **System Settings → Privacy & Security → Open Anyway**; the README has the steps.
- **Homebrew:** `brew install --cask mdzip-project/mdzip/mdzip-studio`, upgrade with `brew upgrade --cask mdzip-studio`.
- On Mac, `.mdz` files open in Studio by double-click and show the MDZip document icon in Finder. Studio is offered under **Open With** for `.md` files without taking over as their default.
- Mac menus: an **MDZip Studio** app menu (About, Check for Updates, Hide, Quit), a **Window** menu, **Reveal in Finder**, and `⌘` shortcuts in menus and tooltips. The menu follows the focused window.
- Mac Dock: open files by dropping them on the Dock icon; the Dock menu has **New Markdown Document**, **New MDZip Document** and **New Window**, and recent documents.
- **Check for Updates on Mac** downloads the new `.dmg` to Downloads and opens it, for you to drag the new app to Applications. Homebrew installs are told to run `brew upgrade --cask mdzip-studio` instead.

### Not on Mac yet
- The Explorer preview pane has no Quick Look counterpart, and **Make default Markdown editor** is Windows-only (use Finder's **Get Info → Open with → Change All…**).

## [1.6.1] - 2026-11-02

### Fixed
- **Right-aligned text stays right-aligned in the preview.** Content inside an HTML wrapper such as `<div align="right">` could show on the left in a long document, because the preview drew it in chunks and split the wrapper. The "Me" messages in Google Voice exports, for example, now sit on the right (`@mdzip/editor` 2.4.1).
- **The front matter table no longer shows up a second time while you type.** In a long document with front matter, typing made a copy of the table appear under the heading you were editing. Editing the front matter itself now updates the table, which used to keep the old values (`@mdzip/editor` 2.4.2).
- **Image syntax shown as an example in an HTML table or `<pre>` is no longer reported as a missing image** (`@mdzip/core-js` 2.2.1).
- **Inserting `AGENTS.md` or `README.md` marks the document unsaved** (#28). The new file could be lost by closing the document or opening another one without a prompt. Converting a Markdown file to MDZip now marks it unsaved too, and an undo no longer clears the unsaved mark after either.
- **File Explorer previews show SVG images**, such as the letter avatars in Google Voice exports. Scripts in a previewed document now run in an isolated frame.
- **The installer no longer looks stuck while it sets up File Explorer previews** (#21). Its header says when it is downloading and installing the .NET 10 Desktop Runtime and that the install can take several minutes. It shows download progress in its details, retries a stalled download, and waits for another installation that's still running (for example one left behind by a closed installer) instead of failing. If the download or the install fails, it offers **Retry**.

### Changed
- Uses `@mdzip/editor` 2.4.2 and `@mdzip/core-js` 2.2.1. Links in SVG diagrams, such as draw.io `.drawio.svg` files, can be clicked, and a `.drawio` image shows a card that explains how to display the diagram instead of a broken image.

## [1.6.0] - 2026-10-16

### Added
- **Portable version**: `MDZip-Studio-<version>-portable.exe`, a single `.exe` that runs without installing and keeps its settings in a **MDZip Studio Data** folder beside it. It doesn't register file types or the Explorer preview, and **Check for Updates** offers the download page instead of installing.
- **View → Load Remote Images** (on by default). Images from `https://` URLs in documents load only while it's checked; turning it off stops documents from telling remote servers they were opened. The choice is saved in `settings.json` in Studio's user-data folder (studio#13).
- The editor toolbar's **color scheme** menu (Light, Dark, System) and new **page width** menu (Narrow, Default, Wide, Full Width). Studio remembers both choices in the same `settings.json`; each window opens with them. System, the default, follows Windows' light/dark setting live.
- The preview's right-click menu has **Copy** and **Copy All** submenus by format (Plain Text, Formatted Text, HTML, and Markdown for the whole document) and **Select All**. Ctrl+A selects the rendered document; Ctrl+A, Ctrl+C copies all of it as formatted text with images embedded, for Word or email.

### Fixed
- **Large documents show their images within seconds.** The preview now renders in chunks near what's on screen, as in VS Code. Before, Studio built the whole document first; on a large chat export (a Google Voice archive with about 15,000 images) the text appeared quickly but images stayed blank for minutes.
- **Plain `http://` images are no longer loaded** in documents, following MDZip spec 1.2.0 §9.2. Images inside an archive (and `data:` images) are unaffected.

### Changed
- Uses `@mdzip/editor` 2.2.0 and Mermaid 12: ER diagrams and flowcharts use the ELK layout (right-angle lines), switching light/dark keeps the preview in place, and footnotes and task list checkboxes render (see the editor's 2.1.0 and 2.2.0 changelogs). Studio's own code that pushed Windows' light/dark changes into the editor is gone: the editor follows Windows itself, and no longer overrides a Light or Dark choice when Windows changes.
- Uses `@mdzip/core-js` 2.0.1 (MDZip spec 1.2.0). Saved archives always contain a `manifest.json` with `spec.version`, `title`, `entryPoint` and `mode`, and keep unknown manifest fields and untouched files byte-for-byte. Paths inside an archive are case-sensitive: `![](Images/Logo.png)` no longer shows `images/logo.png`, and the orphaned-image markers follow the same rule. Renaming a file to a different case of its own name now works.

## [1.5.1] - 2026-10-08

### Fixed

- **Nested lists weren't indented in the preview.** Second- and third-level
  bullets and numbered items sat flush with their parent (they only changed
  marker), and top-level bullets hung at the pane's edge. Lists now indent
  per level as in VS Code and on GitHub (#27).

## [1.5.0] - 2026-10-07

### Added

- **File location actions**: File menu items **Copy File Path** and
  **Copy Folder Path**, and the full path as a tooltip on
  the title bar's document name.
- **Linked images in `.md`** now open the same insert dialog a `.mdz` gets — Markdown or HTML, alt text, size and alignment. Cancelling writes nothing (#24).
- **Open Recent** entries now show the folder after the file name
  (`notes.mdz — F:\Docs`), shortened in the middle when long.
- **Front matter** — a leading `---` YAML block now renders as front matter
  in the preview instead of a stray rule plus heading.
- **Heading links** — every heading gets a GitHub-style anchor, so
  `[text](#some-heading)` links (and `other.md#heading`) scroll the preview
  to the target, and it stays on target while images or diagrams above it
  are still loading.

### Changed

- **`@mdzip/editor` / `@mdzip/editor-ng` updated from 1.4.0 to 1.5.0.** Most
  of the entries above and below come from it. Editing is lighter: Mermaid
  diagrams and images no longer re-render on every keystroke in short
  documents, and fenced code in an uncommon language renders unhighlighted
  rather than loading every highlighter.

### Fixed

- **Saving a `.mdz` jumped back to the entry-point document** when you were
  editing another `.md` file inside it. Save now leaves you where you were.
- **Editor and preview jumping scroll position** when starting to edit a
  document with images or a Mermaid diagram.
- **A Mermaid diagram failing to render** ("Cannot read properties of null")
  after an edit that re-rendered the preview twice in quick succession, such
  as adding an image.
- **The status bar keeps showing "Viewing <file>" for the file you're on**
  when you open another file in a `.mdz`. The updated editor no longer
  reports plain navigation as an archive change, so the status bar now
  follows the selection instead.
- **Clicking a preview link with malformed percent-encoding** (e.g.
  `bad%E0%A4%A.md`) threw an error. It's now treated as an unresolved link.

- **Every keystroke causing a brief visible flash** (toolbar
  disappearing/reappearing, scrollbar jumping to the title bar) while
  editing. Studio's global `html`/`body` had `height: 100%` but no
  `overflow: hidden`; since every layout ancestor down to `.app-shell` is
  already a fixed `100vh` with `overflow: hidden`, the document itself
  should never need to scroll — but without that constraint, any transient
  internal content overflow (even for a single frame) made the browser
  show a native document scrollbar, narrowing and reflowing the entire app
  for that instant. Added `overflow: hidden` to `html`/`body` and to the
  app's `:host`.

- **Shift+Right-Click for spell-check suggestions did nothing.** Electron
  builds no context menu on its own, and the embedded editor's own
  right-click handler unconditionally suppressed the native one it would
  otherwise fall through to (its own bug, fixed in `@mdzip/editor` 1.4.5 —
  see its CHANGELOG; `@mdzip/editor`/`-ng` bumped to `^1.4.5`). Added a `context-menu` handler on
  each window that builds a native menu from Chromium's own spelling
  suggestions (plus cut/copy/paste) whenever something actionable is
  actually there. Closes #22.

- **File > Open Document... (and Open Recent) replaced the current
  document instead of opening alongside it**, even though Studio already
  supports multiple windows. Both now open in a new window when the
  requesting window already has a document open; a "New" empty window still
  loads in place, since there's nothing to lose. Also added a native "Open
  Recent" submenu (previously only reachable from the empty welcome
  screen), so recent files are reachable without closing what's open. The
  Windows taskbar Jump List also gets "New Markdown Document", "New MDZip
  Document" and "New Window" tasks, since clicking the app's own entry there
  only focused the running window. Closes #23.

## [1.4.0] - 2026-09-10

The first published release since 1.3.21. Rolls up the Linux packaging and
release-pipeline work that was tagged as 1.3.22 and 1.3.23 but never published.

### Added

- **Linux packaging** — `electron-builder` now produces a `.deb` package and an
  AppImage for x64 alongside the Windows installer (`npm run build` on Linux).
  The `.deb` registers a `.mdz` file association (MIME type
  `application/vnd.mdzip`, per the spec) so double-clicking an archive opens
  Studio; the Windows-only shell preview handler is excluded from non-Windows
  builds. (mdzip-studio#9)
- **CI release pipeline** — pushing a `v*` tag now builds Windows **and** Linux
  in GitHub Actions and uploads every artifact (`.exe`/`.deb`/`.AppImage` plus
  the `latest*.yml` update feeds and blockmap) to a draft GitHub release for
  review before publishing. (mdzip-studio#9)
- **Background update check** — Studio now checks for a newer release shortly
  after launch and every few hours after that. Nothing downloads or installs on
  its own; when an update is found the Help menu gets a "•" and its
  "Check for Updates..." entry becomes "Download Update (x.y.z)...". "Up to
  date" and connection errors from the background check are silent — only a
  check you start from the menu reports those. (mdzip-studio#17)
- **Document stats in the status bar** — word, character, and line counts, plus
  reading time past a minute, for the open Markdown document; live as you type.
  Hidden for the manifest panel and on a narrow window. (mdzip-studio#16)
- **Title from the file name** — opening an empty `.md` with a real, chosen name
  (e.g. `weekly-report.md` created in the file manager) seeds a `# Weekly Report`
  heading so you don't start on a blank page. Studio's own default names and
  repo meta files (`README.md`, `index.md`, …) stay blank; the seeded heading
  counts as an unsaved change until you save. (mdzip-studio#18) The same applies
  when a document-mode `.mdz` archive's entry-point document is still empty —
  the heading is seeded from the archive's file name. (mdzip-studio#19)

### Changed

- **New Document no longer prompts for a name.** `File > New` (and the
  welcome-screen buttons) create an untitled document immediately; the name and
  location are chosen at the first Save, via the existing Save As dialog — the
  way most editors handle "Untitled". (mdzip-studio#15)
- The `@mdzip/core-js`, `@mdzip/editor`, and `@mdzip/editor-ng` dependencies are
  now the published npm releases (`^1.5.0` / `^1.4.0`) instead of local `.tgz`
  paths, so the project builds from a clean checkout. The About dialog now
  reports the versions actually shipped.
- Releasing no longer auto-increments the patch version on every `npm run build`.
  The version changes only via `npm version <patch|minor|major>`, which also
  tags the release; `prebuild` just syncs `src/app/app-version.ts` to whatever
  is in `package.json`.

### Fixed

- **Linux: first launch could open no window.** The window is created hidden and
  shown on `ready-to-show`, which on Linux (X11/XWayland, software GPU) can fail
  to fire for the first window — the app was running but invisible, so the first
  launch looked like nothing happened and a second launch was needed. It now
  also reveals on `did-finish-load` with a timeout backstop.
- **Closing a window or quitting no longer discards unsaved work silently.**
  Clicking a window's close button, or quitting the app, now runs the same
  Save / Don't Save / Cancel prompt as `File > Close` for each window that has
  unsaved changes — a Cancel on any of them aborts the quit with every window
  still open. (mdzip-studio#8)
- The document passed by a Linux `.desktop` launcher (a `file://` URI) is now
  resolved to a real path on open, matching the Windows/macOS association
  behaviour.
- Linux/macOS builds no longer crash on an OS theme change — the window icon is
  a PNG there instead of the Windows-only `.ico` (which Electron can't load
  outside Windows, throwing from the `nativeTheme` handler).
- Removed an invalid `linux.syncDesktopName` key from the `electron-builder`
  config that made `electron-builder` reject the whole configuration on any
  Linux build (the option was dropped in electron-builder 25; desktop-file
  naming is handled automatically now).

## [1.3.21] - 2026-07-08

### Added

- **Find & Replace in the editor (Ctrl/Cmd+F)** — the search panel from
  `@mdzip/editor` 1.3.15, with a toolbar search button. Works in edit and
  read-only viewing alike; opening search from preview mode switches to a
  layout with the source visible.
- Added **File -> Print... (Ctrl+P)** in the desktop app. It opens a paginated
  print preview of the open document (rendered light, with images and Mermaid
  diagrams included), from which you can print via the system dialog or save a
  PDF. For `.mdz` archives it prints the document entry currently being viewed.
  Unsaved edits are included, the same as Save.
- The print preview window has a small **Print** menu: **Quick Print to
  Default Printer (Ctrl+P)** sends the document straight to the default
  printer with no further dialogs, and **Close Preview (Ctrl+W)** closes the
  preview (instead of falling through to the main window and closing the
  document).
- The manifest.json view (formerly "Document Internals") is now titled
  **Manifest** and has two tabs: the **Settings** form and a read-only
  **JSON** tab showing the manifest as it will be saved, pretty-printed with
  greyscale syntax highlighting.

### Fixed

- Images referenced only by raw HTML `<img>` tags no longer show as orphaned
  in the contents pane when it is first opened, and images referenced from a
  different document than the open one are no longer flagged either.
- The manifest Settings form no longer shows stale values after an edit when
  the manifest entry is reopened.

### Changed

- Updated the embedded MDZip editor libraries to the published
  `@mdzip/editor` / `@mdzip/editor-ng` **1.3.15** (from npm rather than local
  packages): find/replace search, raw HTML tag muting in the source pane,
  image layout attributes for raw HTML `<img>`, table alignment fixes, and
  contained Mermaid error rendering.

## [1.3.20] - 2026-06-22

### Added

- Added **File -> Unpack .mdz to Folder...** in the desktop app. It writes an
  archive into a normal folder using the archive-relative paths, so regular
  Markdown editors can open the unpacked `.md` files with local image links
  intact.
- Added **Help -> Known Issues** and **Help -> Change Log** views inside the
  app. The help viewer loads the current GitHub copy when available and falls
  back to bundled files when offline.
- Added a **View -> Line Numbers** toggle for the hosted editor.
- Added a design note for a possible future standalone Markdown Hints effort:
  portable Markdown comments carrying optional presentation hints, with MDZip
  Studio as a possible early testbed.

### Changed

- Updated the embedded MDZip editor libraries to `@mdzip/editor` /
  `@mdzip/editor-ng` 1.3.12.
- Tightened Studio's table preview behavior so ordinary Markdown tables use the
  available width, honor Markdown alignment markers, and avoid wrapping short
  right-aligned values such as prices.
- Raw HTML image layout in Studio preview now honors native `width`, `height`,
  and `align` attributes directly, instead of depending on Studio-specific
  source markup.

### Fixed

- Mermaid syntax errors no longer leave Mermaid's own large error SVGs stuck in
  the app layout after the source is edited or removed.
- Raw HTML image references such as `<img src="images/logo.svg">` are now
  accounted for when Studio corrects the navigation pane's orphaned-asset
  indicators.
- Raw HTML tags in the source editor now get the same muted styling treatment
  as existing `<br>` markers.
- Save As for a converted Markdown document now suggests the original Markdown
  folder instead of starting from a less helpful default location.
- OS-requested document opens, reloads, and dirty-state prompts now handle
  unsaved work more consistently.

## [1.3.19] - 2026-06-18

### Added

- The status bar now makes the open document's format clear: a format icon
  (document for Markdown `.md`, archive for MDZip `.mdz`) plus a clearer label —
  `Viewing/Editing <file>.md` for Markdown, and
  `Viewing/Editing <entry> (<file>.mdz)` for an MDZip archive (so it's obvious
  you're viewing one entry of a bundle).
- Recent files now show Markdown/MDZip file-type icons for faster scanning.

### Changed

- The native **File** menu now hides its document-only items (Save, Save As,
  Show in File Manager, Close Document) when no document is open, instead of
  showing them greyed — Electron's native menu has no clear disabled styling, so
  they looked enabled until hovered.
- Updates are no longer automatic. The app no longer checks for or downloads
  updates on startup, and nothing installs on its own. Use **Help → Check for
  Updates…** to check; if one is found you confirm the download, then choose
  when to restart and install. This keeps a release from reaching users before
  it's been vetted.

### Fixed

- Typing in a Markdown (`.md`) document that references images was laggy: the
  preview inlined each image as a multi-megabyte `data:` URI and re-emitted them
  on every keystroke, so the browser rebuilt a huge preview and re-decoded every
  image each time. The preview now references stable `blob:` object URLs
  (decoded once and reused); the data-URI cache is kept only for embedding
  images on conversion/save.
- Relative images in Markdown (`.md`) previews now keep working with that fast
  blob-backed preview path, including when the editor's progressive image
  placeholder removes the original relative `src` before extension mounting.

## [1.3.18] - 2026-06-17

### Fixed

- The "unsaved changes" prompt on Close / New / Open now also fires for a
  document that was converted, packed, or created but never written to disk —
  previously it only triggered after edits, so closing a just-converted `.mdz`
  discarded it without warning.
- The native **File** menu's document-only items (Save, Save As, Close
  Document, Show in File Manager) are now disabled on the welcome screen when no
  document is open.

## [1.3.17] - 2026-06-17

### Fixed

- Saving a plain Markdown (`.md`) file was slow: every save rebuilt a full
  `.mdz` archive — reading and compressing all referenced images — only to
  discard it when keeping the `.md` format. The archive is now built only when
  you Save As to `.mdz`; an in-place `.md` save just writes the text.

## [1.3.16] - 2026-06-17

### Fixed

- Opening a Markdown (`.md`) file flagged it as having unsaved changes (Save
  enabled and dotted) even though nothing was edited, because the file's on-disk
  path wasn't recorded. Opening a `.md` now records its path, so it isn't
  flagged unsaved and **Save** writes back to the same file instead of prompting
  Save As.

## [1.3.15] - 2026-06-17

### Fixed

- A freshly opened document could show the Save button's "unsaved" dot even
  though nothing had changed. The unsaved-edits state wasn't reset on load, so
  it could carry over from the previously open document; it's now synced from
  the editor whenever a document loads.

## [1.3.14] - 2026-06-17

### Fixed

- Auto-update could detect a new version but failed to download it with HTTP
  404. The installer file name in `latest.yml` used hyphens while the asset
  uploaded to GitHub had spaces converted to dots, so the two never matched.
  Installer artifacts are now built without spaces
  (`MDZip-Studio-Setup-<version>.exe`), so the update feed and the uploaded
  asset names line up.

## [1.3.13] - 2026-06-17

### Fixed

- The Save button stayed disabled for a document that only lives in memory and
  has never been written to disk — a new document, a packed folder, or a `.md`
  just converted to `.mdz` — even though the status bar said to save it. Save is
  now enabled (and dotted) whenever there are unsaved edits *or* the document
  isn't on disk yet. (Ctrl+S and File → Save were never affected.)

## [1.3.12] - 2026-06-17

### Changed

- **Help → Check for Updates…** now reports its result in a dialog ("You're up
  to date", an update was found, or an error) instead of a native notification,
  so the outcome is always visible. The silent startup check still uses
  notifications.

## [1.3.11] - 2026-06-17

### Fixed

- The packaged Windows app failed to launch with "Cannot find module
  'electron-updater'" — no runtime dependencies were being bundled into the
  app. The build now ships `electron-updater` (the only runtime dependency) in
  the package; the renderer libraries remain bundled by the Angular build.

## [1.3.10] - 2026-06-17

### Added

- Automatic updates via `electron-updater`: a silent check runs shortly after
  launch, and **Help → Check for Updates...** triggers one on demand. Updates
  download in the background and install on restart, with native OS
  notifications for "update available", "update ready", "up to date", and
  errors. Updates are delivered from this repo's GitHub Releases.
- The Save button now reflects unsaved state: it is disabled when there is
  nothing to save and shows a dot when you have unsaved edits.
- A prompt to save (or discard) unsaved edits when closing, creating, or
  opening a document.
- A "Saving…" status message while a save is in progress.
- **Show in File Manager** to reveal the saved document on disk.
- Convert a Markdown document to an MDZip archive (with a confirmation
  dialog), embedding the document's relative images so the archive is
  self-contained.
- Relative images referenced by a Markdown document now render in the preview.

### Fixed

- Preview images no longer re-run their reveal animation (fade/slide) on every
  keystroke while editing.

## [1.3.0] - 2026-06-16

### Added

- Pack-a-folder workflow and recent-file management.

### Changed

- Reworked the GitHub release process and checklist.

## [0.1.14] - 2026-06-14

### Added

- First public release: create, view, edit, and validate MDZip archives, with
  Markdown editor/preview, asset browser, and manifest editing.

[Unreleased]: https://github.com/mdzip-project/mdzip-studio/compare/v1.11.1...HEAD
[1.11.1]: https://github.com/mdzip-project/mdzip-studio/compare/v1.11.0...v1.11.1
[1.11.0]: https://github.com/mdzip-project/mdzip-studio/compare/v1.10.0...v1.11.0
[1.10.0]: https://github.com/mdzip-project/mdzip-studio/compare/v1.9.1...v1.10.0
[1.9.1]: https://github.com/mdzip-project/mdzip-studio/compare/v1.9.0...v1.9.1
[1.9.0]: https://github.com/mdzip-project/mdzip-studio/compare/v1.8.0...v1.9.0
[1.8.0]: https://github.com/mdzip-project/mdzip-studio/compare/v1.7.0...v1.8.0
[1.7.0]: https://github.com/mdzip-project/mdzip-studio/compare/v1.6.1...v1.7.0
[1.6.1]: https://github.com/mdzip-project/mdzip-studio/compare/v1.6.0...v1.6.1
[1.6.0]: https://github.com/mdzip-project/mdzip-studio/compare/v1.5.1...v1.6.0
[1.5.1]: https://github.com/mdzip-project/mdzip-studio/compare/v1.5.0...v1.5.1
[1.5.0]: https://github.com/mdzip-project/mdzip-studio/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/mdzip-project/mdzip-studio/compare/v1.3.21...v1.4.0
[1.3.21]: https://github.com/mdzip-project/mdzip-studio/compare/v1.3.20...v1.3.21
[1.3.20]: https://github.com/mdzip-project/mdzip-studio/compare/v1.3.19...v1.3.20
[1.3.19]: https://github.com/mdzip-project/mdzip-studio/compare/v1.3.18...v1.3.19
[1.3.18]: https://github.com/mdzip-project/mdzip-studio/compare/v1.3.17...v1.3.18
[1.3.17]: https://github.com/mdzip-project/mdzip-studio/compare/v1.3.16...v1.3.17
[1.3.16]: https://github.com/mdzip-project/mdzip-studio/compare/v1.3.15...v1.3.16
[1.3.15]: https://github.com/mdzip-project/mdzip-studio/compare/v1.3.14...v1.3.15
[1.3.14]: https://github.com/mdzip-project/mdzip-studio/compare/v1.3.13...v1.3.14
[1.3.13]: https://github.com/mdzip-project/mdzip-studio/compare/v1.3.12...v1.3.13
[1.3.12]: https://github.com/mdzip-project/mdzip-studio/compare/v1.3.11...v1.3.12
[1.3.11]: https://github.com/mdzip-project/mdzip-studio/compare/v1.3.10...v1.3.11
[1.3.10]: https://github.com/mdzip-project/mdzip-studio/compare/v1.3.0...v1.3.10
[1.3.0]: https://github.com/mdzip-project/mdzip-studio/compare/v0.1.14...v1.3.0
[0.1.14]: https://github.com/mdzip-project/mdzip-studio/releases/tag/v0.1.14
