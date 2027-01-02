const path = require('path');

// Native menus can't show a tooltip or style part of a label, so the folder
// goes in the label itself, middle-shortened when long. '&' marks a mnemonic in
// Windows (and Linux) menu labels, so a literal one must be doubled; macOS menus
// have no mnemonics.
function shortenFolder(dir, max = 40) {
  if (dir.length <= max) return dir;
  const sep = dir.includes('\\') ? '\\' : '/';
  const parts = dir.split(/[\\/]+/).filter((part, i) => part || i === 0);
  const head = parts[0];
  let tail = parts.slice(1);
  let kept = [];
  while (tail.length) {
    const next = [tail.at(-1), ...kept];
    if ((head + sep + '…' + sep + next.join(sep)).length > max && kept.length) break;
    kept = next;
    tail = tail.slice(0, -1);
  }
  return head + sep + '…' + sep + kept.join(sep);
}

// A recent path may be a Windows one (drive letter or backslashes) even when this code
// runs elsewhere, so pick the matching path flavour from the path itself.
function pathFlavourFor(filePath) {
  return /^[a-zA-Z]:[\\/]|\\/.test(filePath) ? path.win32 : path.posix;
}

function recentLabel(filePath, platform = process.platform) {
  const flavour = pathFlavourFor(filePath);
  const label = `${flavour.basename(filePath)} — ${shortenFolder(flavour.dirname(filePath))}`;
  return platform === 'darwin' ? label : label.replace(/&/g, '&&');
}

// Pure builder for the application menu template. Electron-free: takes the
// state that decides shape (documentOpen/isDev/platform) plus a bag of click
// handlers, and returns a plain template array — no Menu/BrowserWindow/app
// references, so it's unit-testable without a running main process.
// Opens About, which has what's new and the buttons. `update` is menuUpdateOf()
// in update-state.js.
const UPDATE_LABELS = { available: 'Download Update', downloading: 'Downloading Update', downloaded: 'Install Update' };
function updateMenuItem(update, handlers) {
  return {
    label: update ? `${UPDATE_LABELS[update.stage]} (${update.version})...` : 'Check for Updates...',
    click: handlers.showUpdates,
  };
}

function buildMenuTemplate({ documentOpen, isDev, platform, handlers, update = null, recentFiles = [], pinnedCount = 0, remoteImages = true, folderTrust = null, outlineLeft = false, documentStyles = true, recentPreviews = true, colorScheme = 'system' }) {
  // Electron's native Windows menu doesn't expose a styleable disabled state, so
  // the document-only items would look enabled until hovered. Instead of greying
  // them out, omit them entirely when no document is open — unambiguous, and they
  // reappear when one is. (The menu is rebuilt on the document-open IPC.)
  const isMac = platform === 'darwin';
  // The pinned files (the first pinnedCount), then up to ten recent ones.
  const recentItem = (filePath) => ({ label: recentLabel(filePath, platform), click: () => handlers.openRecentPath(filePath) });
  const pinnedItems = recentFiles.slice(0, pinnedCount).map(recentItem);
  const recentItems = recentFiles.slice(pinnedCount, pinnedCount + 10).map(recentItem);
  const openRecentSubmenu = recentFiles.length
    ? [...pinnedItems, ...(pinnedItems.length && recentItems.length ? [{ type: 'separator' }] : []), ...recentItems]
    : [{ label: 'No Recent Documents', enabled: false }];

  const fileSubmenu = [
    { label: 'New Document', accelerator: 'CmdOrCtrl+N', click: handlers.newDocument },
    { label: 'New Window', accelerator: 'CmdOrCtrl+Shift+N', click: handlers.newWindow },
    { label: 'Open Document...', accelerator: 'CmdOrCtrl+O', click: handlers.openDocument },
    { label: 'Open Recent', submenu: openRecentSubmenu },
    // Word, PowerPoint, PDF and others, as a new .mdz (Pandoc or markitdown-mdz).
    { label: 'Import...', click: handlers.importDocument },
    { label: 'Pack Folder to .mdz...', click: handlers.packFolder },
    { label: 'Unpack .mdz to Folder...', click: handlers.unpackMdz },
  ];
  if (documentOpen) {
    fileSubmenu.push(
      { type: 'separator' },
      { label: 'Save', accelerator: 'CmdOrCtrl+S', click: handlers.save },
      { label: 'Save As...', accelerator: 'CmdOrCtrl+Shift+S', click: handlers.saveAs },
      { type: 'separator' },
      // Word, PDF, a web page, EPUB and others.
      { label: 'Export...', accelerator: 'CmdOrCtrl+E', click: handlers.exportDocument },
      { label: 'Print...', accelerator: 'CmdOrCtrl+P', click: handlers.print },
      { type: 'separator' },
      { label: isMac ? 'Reveal in Finder' : 'Show in File Manager', click: handlers.showInFolder },
      { label: 'Copy File Path', click: handlers.copyFilePath },
      { label: 'Copy Folder Path', click: handlers.copyFolderPath },
      // A saved .mdz's folder: files there that the document uses from
      // outside it (a video beside it) load without asking (spec §9.6).
      // `folderTrust` is { trusted } for a saved .mdz, null otherwise.
      ...(folderTrust
        ? [{ label: 'Trust Files in This Folder', type: 'checkbox', checked: folderTrust.trusted === true, click: handlers.toggleTrustFolder }]
        : []),
      { type: 'separator' },
      { label: 'Insert AGENTS.md', click: handlers.insertAgentsGuide },
      { label: 'Insert README.md', click: handlers.insertReadme },
      // Word styles for Export, from Pandoc (see mdzip:word-template).
      { label: 'Insert Word Template', click: handlers.insertWordTemplate },
      // Copies the document's images from the web into it (studio#45); asks first.
      { label: 'Download Web Images...', click: handlers.downloadWebImages },
      { type: 'separator' },
      { label: 'Close Document', accelerator: 'CmdOrCtrl+W', click: handlers.closeDocument },
    );
  }
  // On macOS, Quit lives in the app menu.
  if (!isMac) {
    fileSubmenu.push(
      { type: 'separator' },
      { label: 'Exit', accelerator: 'CmdOrCtrl+Q', click: handlers.quit },
    );
  }

  // `update` is set while a newer release waits to be downloaded or installed.
  // Electron menus have no badge API on Windows/Linux, so the "indicator dot" is
  // a bullet appended to the Help label (visible without opening the menu) and
  // the check item itself renames to a call to action.
  const helpLabel = update ? 'Help •' : 'Help';
  const updateItem = updateMenuItem(update, handlers);

  const template = [
    {
      label: 'File',
      submenu: fileSubmenu,
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        ...(isMac ? [{ role: 'selectAll' }] : []),
      ],
    },
    {
      label: 'View',
      submenu: [
        // The document as it is now, in a reader window: contents, no menu or toolbar.
        { label: 'Reading View', enabled: documentOpen, click: handlers.openReadingView },
        { type: 'separator' },
        { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: handlers.reload },
        {
          label: 'Line Numbers',
          type: 'checkbox',
          checked: true,
          click: handlers.toggleLineNumbers,
        },
        {
          label: 'Load Remote Images',
          type: 'checkbox',
          checked: remoteImages,
          click: handlers.toggleRemoteImages,
        },
        {
          label: 'Outline on the Left',
          type: 'checkbox',
          checked: outlineLeft,
          click: handlers.toggleOutlineSide,
        },
        // The editor's light/dark button is the same choice.
        {
          label: 'Appearance',
          submenu: [
            ['light', 'Light'],
            ['dark', 'Dark'],
            ['system', 'Use System Setting'],
          ].map(([value, label]) => ({
            label,
            type: 'radio',
            checked: colorScheme === value,
            click: () => handlers.setColorScheme(value),
          })),
        },
        // A document's own stylesheet (its manifest's styles), or Studio's look.
        {
          label: 'Document Style',
          type: 'checkbox',
          checked: documentStyles,
          click: handlers.toggleDocumentStyles,
        },
        // The start screen shows the recent file you point at.
        {
          label: 'Preview Recent Files',
          type: 'checkbox',
          checked: recentPreviews,
          click: handlers.toggleRecentPreviews,
        },
        { type: 'separator' },
        {
          label: 'Toggle DevTools',
          accelerator: 'CmdOrCtrl+Shift+I',
          click: handlers.toggleDevTools,
        },
      ],
    },
    {
      label: helpLabel,
      submenu: [
        { label: 'MDZip Studio Help', accelerator: 'F1', click: handlers.showHelp },
        { label: 'System Integration...', click: handlers.showSystemIntegration },
        { type: 'separator' },
        { label: 'Known Issues', click: handlers.showKnownIssues },
        { label: 'Change Log', click: handlers.showChangelog },
        { type: 'separator' },
        { label: 'Privacy Policy', click: handlers.showPrivacyPolicy },
        { label: 'Report a Problem...', click: handlers.reportProblem },
        // On macOS, About and Check for Updates live in the app menu. Its name
        // can't carry the dot, so a waiting update is listed here as well.
        ...(isMac
          ? (update ? [{ type: 'separator' }, updateItem] : [])
          : [
              { type: 'separator' },
              updateItem,
              { type: 'separator' },
              { label: 'About MDZip Studio', click: handlers.showAbout },
            ]),
      ],
    },
  ];

  if (isDev) {
    template.splice(3, 0, {
      label: 'Developer',
      submenu: [
        {
          label: 'Export Studio JSON Draft',
          click: handlers.exportDraft,
        },
      ],
    });
  }

  if (isMac) {
    // Window menu goes just before Help.
    template.splice(template.length - 1, 0, { role: 'windowMenu' });
    template.unshift({
      label: 'MDZip Studio',
      submenu: [
        { label: 'About MDZip Studio', click: handlers.showAbout },
        { type: 'separator' },
        updateItem,
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { label: 'Quit MDZip Studio', accelerator: 'Cmd+Q', click: handlers.quit },
      ],
    });
  }

  return template;
}

// macOS only: the app menu is global, so the print-preview window (which has no
// document commands) gets its own: app menu, Print, Edit, Window.
function buildPreviewMenuTemplate({ handlers, update = null }) {
  const updateItem = updateMenuItem(update, handlers);
  return [
    {
      label: 'MDZip Studio',
      submenu: [
        { label: 'About MDZip Studio', click: handlers.showAbout },
        { type: 'separator' },
        updateItem,
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { label: 'Quit MDZip Studio', accelerator: 'Cmd+Q', click: handlers.quit },
      ],
    },
    {
      label: 'Print',
      submenu: [
        { label: 'Quick Print to Default Printer', accelerator: 'Cmd+P', click: handlers.quickPrint },
        { type: 'separator' },
        { label: 'Close Preview', accelerator: 'Cmd+W', click: handlers.closePreview },
      ],
    },
    {
      label: 'Edit',
      submenu: [{ role: 'copy' }, { role: 'selectAll' }],
    },
    { role: 'windowMenu' },
  ];
}

// macOS Dock icon menu — the same actions the Windows Jump List tasks trigger.
function buildDockMenuTemplate({ handlers }) {
  return [
    { label: 'New Markdown Document', click: handlers.newMarkdown },
    { label: 'New MDZip Document', click: handlers.newMdz },
    { label: 'New Window', click: handlers.newWindow },
  ];
}

module.exports = { buildMenuTemplate, buildPreviewMenuTemplate, buildDockMenuTemplate, recentLabel, shortenFolder };
