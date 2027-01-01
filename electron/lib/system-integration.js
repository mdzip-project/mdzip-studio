const fs = require('fs');
const path = require('path');

// Help > System Integration… (studio#11): how MDZip fits into the rest of the
// computer: who opens .md files, Explorer previews of .mdz, classic Outlook's
// attachment block, and helper programs other Studio features can use.
// Electron-free: the registry, file system and process runner are passed in,
// so this is unit-testable; main.js wires the real ones.

const MDZ_PREVIEW_CLSID = '{CA7A244F-7A83-4B5E-9D7A-9F13EF5E8B3A}';
// The file type (ProgID) Studio's installer registers for .mdz.
const MDZ_PROGID = 'MDZip.Studio.Document';
// IPreviewHandler's shell extension key.
const PREVIEW_HANDLER_IID = '{8895b1c6-b41f-4c1c-a562-0d564250836f}';
// The .mdz thumbnails that come with the preview, and IThumbnailProvider's key.
const MDZ_THUMBNAIL_CLSID = '{BCF97231-E9B4-4860-8093-C871C0F4CB6D}';
const THUMBNAIL_PROVIDER_IID = '{e357fccd-a995-4576-b01f-234630154e96}';
// The .mdz filter for Windows Search, and the persistent handler that ties it
// to the file type.
const MDZ_SEARCH_CLSID = '{7C0F2E5B-4D36-4B0A-9E57-2A6D81C3F94E}';
const MDZ_SEARCH_HANDLER = '{A3D5E1C2-6B7F-4E08-8C19-5F20B4D7E63A}';
// Classic Outlook versions (16.0 covers 2016, 2019, 2021, 2024 and Microsoft 365).
const OUTLOOK_VERSIONS = Object.freeze(['16.0', '15.0']);

// ---- reg.exe ---------------------------------------------------------------

// The value lines of `reg query` output: "    Name    REG_SZ    data". The name
// of the default value is localized ("(Default)", "(Standard)", …), so callers
// that query /ve take the first line instead of matching its name.
function parseRegValues(stdout) {
  const values = [];
  for (const line of String(stdout ?? '').split(/\r?\n/)) {
    const match = /^ {2,}(.*?) {4}(REG_[A-Z_]+)(?: {4}(.*))?$/.exec(line);
    if (match) values.push({ name: match[1], type: match[2], data: match[3] ?? '' });
  }
  return values;
}

// A small reg.exe wrapper over `run(file, args)`, which resolves to
// { code, stdout } (code 0 = success; reg exits 1 when a key or value is missing).
function createRegistry(run) {
  return {
    async keyExists(key) {
      return (await run('reg', ['query', key])).code === 0;
    },
    // name null → the key's default value.
    async read(key, name) {
      const result = await run('reg', ['query', key, ...(name === null ? ['/ve'] : ['/v', name])]);
      if (result.code !== 0) return null;
      const [value] = parseRegValues(result.stdout);
      return value ? value.data : null;
    },
    // name null → the key's default value.
    async writeString(key, name, data) {
      const result = await run('reg', ['add', key, ...(name === null ? ['/ve'] : ['/v', name]), '/t', 'REG_SZ', '/d', data, '/f']);
      if (result.code !== 0) throw new Error(`Could not write ${key}\\${name ?? ''}`);
    },
    async deleteValue(key, name) {
      const result = await run('reg', ['delete', key, '/v', name, '/f']);
      if (result.code !== 0) throw new Error(`Could not remove ${key}\\${name}`);
    },
    // Deletes a key and everything under it; a missing key is fine.
    async deleteKey(key) {
      if ((await run('reg', ['query', key])).code !== 0) return;
      const result = await run('reg', ['delete', key, '/f']);
      if (result.code !== 0 && (await run('reg', ['query', key])).code === 0) {
        throw new Error(`Could not remove ${key}`);
      }
    },
    // True when the key holds no values and no subkeys (or doesn't exist).
    async isEmptyKey(key) {
      const result = await run('reg', ['query', key]);
      if (result.code !== 0) return true;
      return !String(result.stdout).split(/\r?\n/).some((line) => line.trim() && !/^HKEY_/i.test(line.trim()));
    },
  };
}

// ---- Default app ------------------------------------------------------------

// The ProgID Windows opens `ext` with for this user, or null when none was
// chosen. Windows 11 (24H2 and later updates) records the choice in
// UserChoiceLatest\ProgId and follows it, leaving any older UserChoice
// behind, so that one comes first; earlier Windows only has UserChoice.
async function userChoiceProgId(reg, ext) {
  const base = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\${ext}`;
  const latest = await reg.read(`${base}\\UserChoiceLatest\\ProgId`, 'ProgId');
  if (latest && latest.trim()) return latest.trim();
  const legacy = await reg.read(`${base}\\UserChoice`, 'ProgId');
  return legacy && legacy.trim() ? legacy.trim() : null;
}

// ---- Outlook ---------------------------------------------------------------

// Level1Remove is a semicolon-separated list of extensions (".mdz;.exe");
// Outlook also accepts commas and leading-dot-less entries.
function extensionList(value) {
  return String(value ?? '')
    .split(/[;,]/)
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
    .map((entry) => (entry.startsWith('.') ? entry : `.${entry}`));
}

function hasExtension(value, ext) {
  return extensionList(value).includes(ext.toLowerCase());
}

// The value with `ext` added, keeping the other entries as written.
function withExtension(value, ext) {
  if (hasExtension(value, ext)) return String(value);
  const entries = String(value ?? '').split(/[;,]/).map((entry) => entry.trim()).filter(Boolean);
  return [...entries, ext].join(';');
}

// The value with `ext` removed ('' when nothing is left).
function withoutExtension(value, ext) {
  return String(value ?? '')
    .split(/[;,]/)
    .map((entry) => entry.trim())
    .filter((entry) => entry && extensionList(entry)[0] !== ext.toLowerCase())
    .join(';');
}

const outlookSecurityKey = (version) => `HKCU\\Software\\Microsoft\\Office\\${version}\\Outlook\\Security`;
const outlookPolicyKey = (version) => `HKCU\\Software\\Policies\\Microsoft\\Office\\${version}\\Outlook\\Security`;

// Classic Outlook blocks .mdz attachments (Level 1). Adding .mdz to the user's
// Level1Remove lets them through as normal attachments after Outlook restarts.
// The new Outlook ignores this setting. An organization's policy value, when
// set, wins over the user's.
async function outlookStatus(reg) {
  let version = null;
  for (const candidate of OUTLOOK_VERSIONS) {
    if (await reg.keyExists(`HKCU\\Software\\Microsoft\\Office\\${candidate}\\Outlook`)) {
      version = candidate;
      break;
    }
  }
  if (!version) return { state: 'not-found' };
  const policy = await reg.read(outlookPolicyKey(version), 'Level1Remove');
  if (policy !== null) {
    return { state: hasExtension(policy, '.mdz') ? 'allowed' : 'managed', version, managed: true };
  }
  const value = await reg.read(outlookSecurityKey(version), 'Level1Remove');
  return { state: hasExtension(value, '.mdz') ? 'allowed' : 'blocked', version, managed: false };
}

async function setOutlookAllowed(reg, allow) {
  const status = await outlookStatus(reg);
  if (status.state === 'not-found') throw new Error('Classic Outlook was not found for this user.');
  if (status.managed) throw new Error('Your organization manages this Outlook setting.');
  const key = outlookSecurityKey(status.version);
  const current = (await reg.read(key, 'Level1Remove')) ?? '';
  const next = allow ? withExtension(current, '.mdz') : withoutExtension(current, '.mdz');
  if (next === current) return;
  if (next) {
    await reg.writeString(key, 'Level1Remove', next);
  } else {
    await reg.deleteValue(key, 'Level1Remove');
  }
}

// ---- Explorer preview handler ---------------------------------------------

// Whether Explorer can preview .mdz with Studio's handler. Only an all-users
// install registers it (preview handlers live under HKLM); a per-user install
// or the portable .exe can't. `fileExists(path)` is sync. The handler is one
// native DLL with nothing else to install, so present means working.
async function previewHandlerStatus({ reg, isPortable, fileExists }) {
  if (isPortable) return { state: 'portable' };
  // The extension's entry outranks SystemFileAssociations', so another
  // program's there wins; with none there, Studio's in either place works
  // (the .mdz key's can be lost when another app takes over .mdz).
  const handler = await reg.read(EXTENSION_PREVIEW_KEY, null);
  if (handler && handler.trim() && !isStudioHandler(handler)) {
    return { state: 'other', handler: handler.trim() };
  }
  const dll = await reg.read(PREVIEW_SERVER_KEY, null);
  if (!isStudioHandler(handler) && !isStudioHandler(await reg.read(SYSTEM_PREVIEW_KEY, null))) {
    // Registered, but no file type names it: turned off (for everyone).
    if (dll && !isStudioHandler(await reg.read(PROGID_PREVIEW_KEY, null))) {
      return { state: 'off', other: await otherPreviewHandler(reg) };
    }
    return { state: 'not-installed' };
  }
  const other = await otherPreviewHandler(reg);
  if (!dll || !fileExists(dll.trim())) return { state: 'broken', reason: 'files' };
  return { state: 'installed', other };
}

const isClsid = (value) => /^\{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}$/i.test(String(value ?? '').trim());
const isHandler = (value, clsid) => String(value ?? '').trim().toUpperCase() === clsid.toUpperCase();
const isStudioHandler = (value) => isHandler(value, MDZ_PREVIEW_CLSID);

// Where the installer registers the preview: on the extension, on Studio's
// file type (used while Studio is the default), and under
// SystemFileAssociations, for whichever app is the default for .mdz, unless
// another program's preview is already there.
const EXTENSION_PREVIEW_KEY = `HKLM\\Software\\Classes\\.mdz\\ShellEx\\${PREVIEW_HANDLER_IID}`;
const PROGID_PREVIEW_KEY = `HKLM\\Software\\Classes\\${MDZ_PROGID}\\ShellEx\\${PREVIEW_HANDLER_IID}`;
const SYSTEM_PREVIEW_KEY = `HKLM\\Software\\Classes\\SystemFileAssociations\\.mdz\\ShellEx\\${PREVIEW_HANDLER_IID}`;
const PREVIEW_SERVER_KEY = `HKLM\\Software\\Classes\\CLSID\\${MDZ_PREVIEW_CLSID}\\InprocServer32`;
const THUMBNAIL_SERVER_KEY = `HKLM\\Software\\Classes\\CLSID\\${MDZ_THUMBNAIL_CLSID}\\InprocServer32`;
// Remembers "off" for the installer: an upgrade runs the old version's
// uninstaller, which removes every preview entry, so the entries alone can't
// say the preview was turned off. Uninstallers before this didn't know it, so
// it survives them.
const PREVIEW_SETTING = { key: 'HKLM\\Software\\MDZip\\Studio', name: 'ExplorerPreview' };

// Turning the preview off or on, and .mdz thumbnails with it (where the
// installed Studio has them), for everyone on the computer: File Explorer
// ignores per-user (HKCU) preview entries, so only the machine-wide ones
// count. Off removes the entries that name Studio's handler (another
// program's, under SystemFileAssociations, then shows); on puts them back,
// leaving any other program's in place. The handler stays registered, so
// Studio and its installer can tell "off" from "not installed".
// Returns the changes to make as an administrator: [{ key, name?, value }];
// with no name it's the key's default value, and value null deletes the key
// (or, with a name, the value).
async function previewMachineChanges(reg, on) {
  const changes = [];
  const entries = [EXTENSION_PREVIEW_KEY, PROGID_PREVIEW_KEY, SYSTEM_PREVIEW_KEY]
    .map((key) => ({ key, clsid: MDZ_PREVIEW_CLSID, onFileType: key === PROGID_PREVIEW_KEY }));
  if (!on || (await reg.keyExists(THUMBNAIL_SERVER_KEY))) {
    entries.push(...entries.map((entry) => ({
      ...entry,
      key: entry.key.replace(PREVIEW_HANDLER_IID, THUMBNAIL_PROVIDER_IID),
      clsid: MDZ_THUMBNAIL_CLSID,
    })));
  }
  for (const { key, clsid, onFileType } of entries) {
    const current = await reg.read(key, null);
    if (!on) {
      if (isHandler(current, clsid)) changes.push({ key, value: null });
    } else if (!current || !current.trim()) {
      // Studio's file type only when it's there; another program's entry stays.
      if (onFileType && !(await reg.keyExists(`HKLM\\Software\\Classes\\${MDZ_PROGID}`))) continue;
      changes.push({ key, value: clsid });
    }
  }
  const setting = await reg.read(PREVIEW_SETTING.key, PREVIEW_SETTING.name);
  if (!on && setting !== 'off') changes.push({ ...PREVIEW_SETTING, value: 'off' });
  if (on && setting !== null) changes.push({ ...PREVIEW_SETTING, value: null });
  return changes;
}

// The changes as a .reg file for `reg import` (UTF-16 with a BOM).
function regFileFor(changes) {
  const lines = ['Windows Registry Editor Version 5.00', ''];
  const quote = (text) => `"${String(text).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  for (const { key, name, value } of changes) {
    const full = key.replace(/^HKLM\\/i, 'HKEY_LOCAL_MACHINE\\').replace(/^HKCU\\/i, 'HKEY_CURRENT_USER\\');
    if (value === null && !name) {
      lines.push(`[-${full}]`, '');
    } else {
      lines.push(`[${full}]`, `${name ? quote(name) : '@'}=${value === null ? '-' : quote(value)}`, '');
    }
  }
  return Buffer.from(`\ufeff${lines.join('\r\n')}\r\n`, 'utf16le');
}

// Turns Studio's Explorer preview on or off for everyone: one administrator
// prompt runs `reg import` on the changes, then Explorer is told file
// associations changed so it picks them up. `run(file, args)` resolves to
// { code }; it must allow minutes, for the permission prompt.
// Resolves to { ok: true } or { ok: false, error }.
async function setPreviewForEveryone({ reg, run, tmpdir }, on) {
  await clearUserPreviewOverrides(reg);
  return changeForEveryone({ run, tmpdir }, await previewMachineChanges(reg, on));
}

async function changeForEveryone({ run, tmpdir }, changes) {
  if (!changes.length) return { ok: true };
  const file = path.join(tmpdir, `mdzip-integration-${Date.now()}.reg`);
  fs.writeFileSync(file, regFileFor(changes));
  const script = [
    `$file = '${file.replace(/'/g, "''")}'`,
    'try {',
    "  $p = Start-Process reg.exe -ArgumentList ('import \"' + $file + '\"') -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ErrorAction Stop",
    '  $code = $p.ExitCode',
    '} catch { $code = 1223 }',
    "Add-Type -Namespace MDZip -Name Shell -MemberDefinition '[DllImport(\"shell32.dll\")] public static extern void SHChangeNotify(int e, uint f, System.IntPtr a, System.IntPtr b);'",
    '[MDZip.Shell]::SHChangeNotify(0x08000000, 0, [System.IntPtr]::Zero, [System.IntPtr]::Zero)',
    'exit $code',
  ].join('\n');
  try {
    const result = await run('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64'),
    ]);
    if (result.code === 1223) return { ok: false, error: 'The change needs an administrator’s permission, which wasn’t given.' };
    if (result.code !== 0) return { ok: false, error: `Windows couldn’t change the setting (reg import exit code ${result.code}).` };
    return { ok: true };
  } finally {
    try { fs.unlinkSync(file); } catch { /* already gone */ }
  }
}

// Blank per-user entries left by Studio 1.10 and earlier, whose switch was per
// user (and which Explorer ignores on current Windows 11). Removed so they
// can't hide the preview on a Windows that does read them.
async function clearUserPreviewOverrides(reg) {
  for (const key of [
    `HKCU\\Software\\Classes\\.mdz\\ShellEx\\${PREVIEW_HANDLER_IID}`,
    `HKCU\\Software\\Classes\\${MDZ_PROGID}\\ShellEx\\${PREVIEW_HANDLER_IID}`,
    `HKCU\\Software\\Classes\\SystemFileAssociations\\.mdz\\ShellEx\\${PREVIEW_HANDLER_IID}`,
  ]) {
    if (!(await reg.keyExists(key)) || isClsid(await reg.read(key, null))) continue;
    await reg.deleteKey(key);
    const shellEx = key.slice(0, key.lastIndexOf('\\'));
    const parent = shellEx.slice(0, shellEx.lastIndexOf('\\'));
    if (await reg.isEmptyKey(shellEx)) await reg.deleteKey(shellEx);
    if (await reg.isEmptyKey(parent)) await reg.deleteKey(parent);
  }
}

// Another program's .mdz preview handler, registered where Windows looks when
// the file type and extension name none (SystemFileAssociations): it shows
// when Studio's is turned off. { clsid, name } or null.
async function otherPreviewHandler(reg) {
  for (const root of ['HKCU\\Software\\Classes', 'HKLM\\Software\\Classes']) {
    const value = await reg.read(`${root}\\SystemFileAssociations\\.mdz\\shellex\\${PREVIEW_HANDLER_IID}`, null);
    if (isClsid(value) && value.trim().toUpperCase() !== MDZ_PREVIEW_CLSID.toUpperCase()) {
      const clsid = value.trim();
      const name = (await reg.read(`HKCU\\Software\\Classes\\CLSID\\${clsid}`, null))
        ?? (await reg.read(`HKLM\\Software\\Classes\\CLSID\\${clsid}`, null));
      return { clsid, name: name && name.trim() && !name.trim().startsWith('(') ? name.trim() : null };
    }
  }
  return null;
}

// ---- Windows Search --------------------------------------------------------

// Whether Windows Search finds .mdz files by the words inside them. Like the
// preview, only an all-users install with Explorer integration sets it up.
const SEARCH_TYPE_KEY = 'HKLM\\Software\\Classes\\.mdz\\PersistentHandler';
const SEARCH_SERVER_KEY = `HKLM\\Software\\Classes\\CLSID\\${MDZ_SEARCH_CLSID}\\InprocServer32`;
// Remembers "off" for the installer, as PREVIEW_SETTING does.
const SEARCH_SETTING = { key: 'HKLM\\Software\\MDZip\\Studio', name: 'WindowsSearch' };

async function searchFilterStatus({ reg, isPortable, fileExists }) {
  if (isPortable) return { state: 'portable' };
  const handler = await reg.read(SEARCH_TYPE_KEY, null);
  const dll = await reg.read(SEARCH_SERVER_KEY, null);
  if (handler && handler.trim() && !isHandler(handler, MDZ_SEARCH_HANDLER)) return { state: 'other' };
  if (!isHandler(handler, MDZ_SEARCH_HANDLER)) return { state: dll ? 'off' : 'not-installed' };
  return dll && fileExists(dll.trim()) ? { state: 'installed' } : { state: 'broken' };
}

// Turning it off or on, as an administrator (see previewMachineChanges).
async function searchMachineChanges(reg, on) {
  const changes = [];
  const current = await reg.read(SEARCH_TYPE_KEY, null);
  if (!on && isHandler(current, MDZ_SEARCH_HANDLER)) changes.push({ key: SEARCH_TYPE_KEY, value: null });
  if (on && (!current || !current.trim())) changes.push({ key: SEARCH_TYPE_KEY, value: MDZ_SEARCH_HANDLER });
  const setting = await reg.read(SEARCH_SETTING.key, SEARCH_SETTING.name);
  if (!on && setting !== 'off') changes.push({ ...SEARCH_SETTING, value: 'off' });
  if (on && setting !== null) changes.push({ ...SEARCH_SETTING, value: null });
  return changes;
}

async function setSearchForEveryone({ reg, run, tmpdir }, on) {
  return changeForEveryone({ run, tmpdir }, await searchMachineChanges(reg, on));
}

// ---- Helper programs ------------------------------------------------------

// Programs other Studio features can use when they're installed: Export
// (studio#41) and Import (studio#33). Each is checked with `<command> --version`.
// `install` maps a platform (or `all`) to a package manager and package, or
// on Windows to a list of them, tried in order (chooseInstall): winget, then
// Scoop (no administrator rights), then Chocolatey, for companies that block
// winget. Scoop's main bucket and Chocolatey have Pandoc and Typst at their
// newest versions (checked 2026-11-30); mdz falls back to its own install
// script, which needs only PowerShell;
// `latest` names where its newest release is published (GitHub releases, the
// npm registry or PyPI), when there's somewhere to ask. `size`: what installing
// it costs, shown on its card (measured 2026-11-23; round, as it changes).
const HELPER_PROGRAMS = Object.freeze([
  {
    id: 'pandoc',
    name: 'Pandoc',
    purpose: 'Converts documents to Word, EPUB, LaTeX and many other formats.',
    command: 'pandoc',
    install: { win32: [{ winget: 'JohnMacFarlane.Pandoc' }, { scoop: 'pandoc' }, { choco: 'pandoc' }], darwin: { brew: 'pandoc' } },
    size: 'About 45 MB to download.',
    url: 'https://pandoc.org/installing.html',
    latest: { github: 'jgm/pandoc' },
  },
  {
    id: 'typst',
    name: 'Typst',
    purpose: "Typesets PDFs from what Pandoc produces. Studio's own PDF export doesn't need it: it's for running the PDF command from Export… in a terminal.",
    command: 'typst',
    install: { win32: [{ winget: 'Typst.Typst' }, { scoop: 'typst' }, { choco: 'typst' }], darwin: { brew: 'typst' } },
    size: 'About 20 MB to download.',
    url: 'https://github.com/typst/typst#installation',
    latest: { github: 'typst/typst' },
  },
  {
    id: 'rsvg-convert',
    name: 'rsvg-convert',
    purpose: 'Turns SVG pictures into images Word documents can show.',
    command: 'rsvg-convert',
    install: { darwin: { brew: 'librsvg' } },
    url: 'https://gitlab.gnome.org/GNOME/librsvg',
  },
  {
    id: 'mmdc',
    name: 'Mermaid CLI',
    purpose: 'Draws Mermaid diagrams as pictures when you run Pandoc yourself. Studio\u2019s Export draws them without it.',
    command: 'mmdc',
    // Not Homebrew's mermaid-cli: it leaves out the Chrome mmdc draws with.
    install: { all: { npm: '@mermaid-js/mermaid-cli' } },
    // Puppeteer's Chrome and Chrome Headless Shell, 443 + 283 MB on Windows.
    size: 'Takes about 750 MB of disk space: it downloads two copies of Chrome to draw with.',
    uninstallNote: 'Its copies of Chrome (about 730 MB) stay, in %USERPROFILE%\\.cache\\puppeteer (~/.cache/puppeteer on a Mac). Delete that folder too, unless another program that uses Puppeteer needs it.',
    url: 'https://github.com/mermaid-js/mermaid-cli',
    latest: { npm: '@mermaid-js/mermaid-cli' },
  },
  {
    id: 'markitdown-mdz',
    name: 'markitdown-mdz',
    purpose: 'Imports Word, PowerPoint and PDF files as MDZip documents.',
    command: 'markitdown-mdz',
    // [all]: MarkItDown's readers for Word, PowerPoint, Excel and PDF, which
    // plain markitdown-mdzip leaves out.
    install: { all: { pip: 'markitdown-mdzip', extras: 'all' } },
    // 53 packages with [all]; speech recognition (32 MB) and onnxruntime the biggest.
    size: "About 115 MB to download, with MarkItDown's readers.",
    uninstallNote: "MarkItDown and its readers stay: other Python programs may use them.",
    url: 'https://pypi.org/project/markitdown-mdzip/',
    latest: { pypi: 'markitdown-mdzip' },
  },
  {
    id: 'mdz',
    name: 'mdz command line',
    purpose: 'Validates, creates and compares .mdz files from a terminal.',
    command: 'mdz',
    install: { win32: [{ winget: 'MDZip.Cli' }, { script: 'mdz-cli' }] },
    size: 'About 7 MB to download.',
    url: 'https://github.com/mdzip-project/mdzip-cli/releases/latest',
    latest: { github: 'mdzip-project/mdzip-cli' },
  },
]);

// What installing a helper needs first, by how it installs: the program the
// install command starts, how to check it's there, and where to get it.
// `always`: the card names it even when it's there (Python and Node.js, which
// many don't have; winget comes with Windows, and Homebrew users know).
// `minVersion`, `belowVersion`: outside them doesn't count. markitdown-mdzip
// needs MarkItDown's Python, 3.10 to 3.14 (MarkItDown 0.1.8 on): a Mac's own
// python3 (Apple's Command Line Tools) is 3.9, where pip finds nothing to
// install; with 3.15 pip falls back to an older MarkItDown, whose onnxruntime
// has no 3.15 build, and fails with a dependency conflict. Raise
// belowVersion when MarkItDown supports 3.15.
const REQUIREMENTS = Object.freeze({
  pip: { name: 'Python 3.10 to 3.14', always: true, minVersion: '3.10', belowVersion: '3.15', command: { win32: 'py', other: 'python3' }, url: 'https://www.python.org/downloads/' },
  npm: { name: 'Node.js', always: true, command: { win32: 'npm', other: 'npm' }, url: 'https://nodejs.org/en/download' },
  winget: { name: 'winget', always: false, command: { win32: 'winget', other: 'winget' }, url: 'https://learn.microsoft.com/windows/package-manager/winget/' },
  brew: { name: 'Homebrew', always: false, command: { win32: 'brew', other: 'brew' }, url: 'https://brew.sh' },
  scoop: { name: 'Scoop', always: false, command: { win32: 'scoop', other: 'scoop' }, url: 'https://scoop.sh' },
  choco: { name: 'Chocolatey', always: false, command: { win32: 'choco', other: 'choco' }, url: 'https://chocolatey.org/install' },
});

// Install scripts a helper can fall back to: they need only PowerShell. mdz's
// puts it in %LOCALAPPDATA%\mdz-cli with an mdz.cmd launcher in
// %LOCALAPPDATA%\Microsoft\WindowsApps (on PATH), for this user, no
// administrator rights; running it again updates. (A batch file expands
// %LOCALAPPDATA%, so these use PowerShell's $env: instead of a %.)
const INSTALL_SCRIPTS = Object.freeze({
  'mdz-cli': {
    install: 'powershell -NoProfile -Command "irm https://raw.githubusercontent.com/mdzip-project/mdzip-cli/main/scripts/install.ps1 | iex"',
    uninstall: 'powershell -NoProfile -Command "Remove-Item -Recurse -Force -LiteralPath (Join-Path $env:LOCALAPPDATA \'mdz-cli\'), (Join-Path $env:LOCALAPPDATA \'Microsoft\\WindowsApps\\mdz.cmd\')"',
  },
});

// How `helper` can install on `platform`, in the order to try them: [] when
// it can't. Each is one package manager and its package ({ winget: '...' }).
function installOptions(helper, platform) {
  const spec = helper.install[platform] ?? helper.install.all;
  if (!spec) return [];
  return Array.isArray(spec) ? spec : [spec];
}

const INSTALL_KINDS = Object.freeze(['winget', 'scoop', 'choco', 'brew', 'npm', 'pip', 'script']);

// The package manager an install option uses ('winget', 'script'...).
function installKind(spec) {
  return spec ? INSTALL_KINDS.find((kind) => spec[kind]) ?? null : null;
}

// The install option `via` names ('scoop'), or the first when `via` isn't
// given; null when there's none.
function installSpec(helper, platform, via) {
  const options = installOptions(helper, platform);
  return (via ? options.find((spec) => installKind(spec) === via) : options[0]) ?? null;
}

// `helper`'s requirement on `platform` (with the install option `via`, else
// its first): { name, always, command, url }, or null when it doesn't install
// from a package manager here.
function requirementFor(helper, platform, via) {
  const kind = installKind(installSpec(helper, platform, via));
  if (!kind || !REQUIREMENTS[kind]) return null;
  const requirement = REQUIREMENTS[kind];
  return {
    name: requirement.name,
    always: requirement.always,
    minVersion: requirement.minVersion ?? null,
    belowVersion: requirement.belowVersion ?? null,
    command: requirement.command[platform] ?? requirement.command.other,
    url: requirement.url,
  };
}

// Whether `command --version` runs and prints a version `requirement` allows
// (at least its `minVersion`, below its `belowVersion`). A version it doesn't
// print counts.
async function runsAllowedVersion(run, command, args, requirement) {
  try {
    const result = await run(command, [...args, '--version']);
    if (result.code !== 0) return false;
    const version = parseVersion(`${result.stdout ?? ''} ${result.stderr ?? ''}`);
    if (!version) return true;
    if (requirement.minVersion && compareVersions(version, requirement.minVersion) < 0) return false;
    return !requirement.belowVersion || compareVersions(version, requirement.belowVersion) < 0;
  } catch {
    return false;
  }
}

// The Python versions REQUIREMENTS.pip allows, newest first: ['3.14', ..., '3.10'].
function allowedPythons() {
  const { minVersion, belowVersion } = REQUIREMENTS.pip;
  const [major, lowest] = minVersion.split('.').map(Number);
  const highest = Number(belowVersion.split('.')[1]) - 1;
  return Array.from({ length: highest - lowest + 1 }, (_, i) => `${major}.${highest - i}`);
}

// The Python versions `py -0` lists (" -V:3.14 *", " -3.12-64", "PythonCore/3.13").
// Free-threaded builds (3.14t) are left out: not every package has them.
function parsePythonList(text) {
  return [...String(text ?? '').matchAll(/-(?:V:)?(?:PythonCore\/)?(\d+\.\d+)(?![\w.])/g)].map((match) => match[1]);
}

// The Python pip installs with. The usual one (`py`, `python3`) when it's a
// version markitdown-mdzip can use; otherwise the newest usable one installed
// beside it: `py -3.14` on Windows, from `py -0`'s list (py runs the newest
// installed, 3.15 say), or `python3.14` elsewhere (a Mac's python3 is Apple's
// 3.9; python.org's and Homebrew's add python3.x). `found`: false when there's
// none, and `python` is then the usual one, for the card's command.
async function choosePython(platform, run) {
  const requirement = REQUIREMENTS.pip;
  const usual = requirement.command[platform] ?? requirement.command.other;
  if (await runsAllowedVersion(run, usual, [], requirement)) return { python: usual, found: true };
  const allowed = allowedPythons();
  if (platform === 'win32') {
    let listed = [];
    try {
      const result = await run('py', ['-0']);
      listed = result.code === 0 ? parsePythonList(`${result.stdout ?? ''} ${result.stderr ?? ''}`) : [];
    } catch {
      listed = [];
    }
    for (const version of allowed.filter((candidate) => listed.includes(candidate))) {
      if (await runsAllowedVersion(run, 'py', [`-${version}`], requirement)) return { python: `py -${version}`, found: true };
    }
  } else {
    for (const version of allowed) {
      if (await runsAllowedVersion(run, `python${version}`, [], requirement)) return { python: `python${version}`, found: true };
    }
  }
  return { python: usual, found: false };
}

// Whether `helper`'s requirement is there, and a version it allows: `run(
// command, ['--version'])` as for helperStatus; for pip, any usable Python
// (choosePython). True when there's nothing to check.
async function requirementInstalled(helper, platform, run) {
  const requirement = requirementFor(helper, platform);
  if (!requirement) return true;
  if (usesPip(helper, platform)) return (await choosePython(platform, run)).found;
  return runsAllowedVersion(run, requirement.command, [], requirement);
}

// The names of the package managers `kinds` uses, for a card: "winget, Scoop
// or Chocolatey". Install scripts aren't named: they need nothing.
function requirementNames(kinds) {
  const names = kinds.filter((kind) => REQUIREMENTS[kind]).map((kind) => REQUIREMENTS[kind].name);
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
}

// Group Policy values that turn winget off: the App Installer itself, its
// command line, or the winget source Studio's commands use. winget.exe is
// still there then, and `winget --version` may still answer, but installs
// fail. DWORD 0 = off; missing = not managed.
const WINGET_POLICY_KEY = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\AppInstaller';
const WINGET_POLICY_VALUES = Object.freeze(['EnableAppInstaller', 'EnableWindowsPackageManagerCommandLineInterfaces', 'EnableDefaultSource']);

async function wingetOffByPolicy(reg) {
  for (const name of WINGET_POLICY_VALUES) {
    const value = await reg.read(WINGET_POLICY_KEY, name);
    if (value !== null && Number(value) === 0) return true;
  }
  return false;
}

// Whether winget's own source (the one Studio's commands name) is there and
// answering. `winget --version` can answer while installs do nothing: on a
// managed PC (an Intune policy, a removed or blocked source) `winget install`
// returned at once with no output. `source list` is local (no network) and
// lists the source's type, which isn't translated.
async function wingetSourceWorks(run) {
  try {
    const result = await run('winget', ['source', 'list', '--name', 'winget']);
    return result.code === 0 && String(result.stdout ?? '').includes('Microsoft.PreIndexed.Package');
  } catch {
    return false;
  }
}

// Whether winget lists the package `packageId` as installed: it installed it,
// or it recognizes the program's own installer's entry, so `winget upgrade`
// and `winget uninstall` work on it. A program it doesn't list was installed
// some other way (its own installer, a zip). --accept-source-agreements and
// --disable-interactivity: it must never stop to ask.
async function wingetListed(run, packageId) {
  try {
    const result = await run('winget', ['list', '--id', packageId, '--exact', '--source', 'winget', '--accept-source-agreements', '--disable-interactivity']);
    return result.code === 0 && String(result.stdout ?? '').toLowerCase().includes(packageId.toLowerCase());
  } catch {
    return false;
  }
}

// Whether the package manager `kind` is here: `kind --version` runs. An
// install script always is.
async function packageManagerPresent(kind, { run }) {
  if (kind === 'script') return true;
  const requirement = REQUIREMENTS[kind];
  if (!requirement) return false;
  try {
    const result = await run(requirement.command.win32, ['--version']);
    return result.code === 0;
  } catch {
    return false;
  }
}

// Whether the package manager `kind` can install here: it's present, and for
// winget, Group Policy hasn't turned it off and its source answers. Studio
// picks from these by itself; the Install menu also offers ones only present,
// in case the check is wrong.
async function packageManagerUsable(kind, { run, reg }) {
  if (!(await packageManagerPresent(kind, { run }))) return false;
  if (kind !== 'winget') return true;
  return !(await wingetOffByPolicy(reg)) && (await wingetSourceWorks(run));
}

// What an install option is called in the Install menu ("Install with Scoop").
function installChoiceName(kind) {
  return kind === 'script' ? 'the install script' : REQUIREMENTS[kind]?.name ?? kind;
}

// The Install menu for `helper`: each way it installs here, in order, with
// whether Studio would pick it (usable) and whether it can be picked at all
// (present). [] with one way or none: there's nothing to choose.
async function installChoices(helper, platform, { present, usable }) {
  const kinds = installOptions(helper, platform).map(installKind).filter(Boolean);
  if (kinds.length <= 1) return [];
  return Promise.all(kinds.map(async (kind) => {
    const isPresent = await present(kind);
    return { kind, name: installChoiceName(kind), present: isPresent, usable: isPresent && (await usable(kind)) };
  }));
}

// Which package manager put the program at `file` there, from its folder:
// Scoop's shims, Chocolatey's bin, or an install script's launcher in
// WindowsApps (mdz.cmd). null for anything else (winget, an installer of its
// own, a copy someone put there).
function installSourceFromPath(file, env = {}) {
  if (!file) return null;
  const lower = path.win32.normalize(String(file)).toLowerCase();
  const under = (folder) => Boolean(folder) && lower.startsWith(`${path.win32.normalize(folder).toLowerCase().replace(/\\$/, '')}\\`);
  if (under(env.SCOOP) || under(env.SCOOP_GLOBAL) || lower.includes('\\scoop\\')) return 'scoop';
  if (under(env.ChocolateyInstall) || under(env.ProgramData && path.win32.join(env.ProgramData, 'chocolatey'))) return 'choco';
  if (under(env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, 'Microsoft', 'WindowsApps')) && lower.endsWith('.cmd')) return 'script';
  return null;
}

// Where Windows finds `command` (`where`'s first answer), or null.
async function whereIs(run, command) {
  try {
    const result = await run('where', [command]);
    if (result.code !== 0) return null;
    return String(result.stdout ?? '').split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? null;
  } catch {
    return null;
  }
}

// How Studio installs, updates and removes `helper` here: { via, options }.
// `via`: the install option's kind, or null when none can. `options`: the
// kinds it could use, in order. With one option, that one (its card says
// when what it needs is missing). With several (Windows): installed, the one
// that installed it (`locate()` finds the program; a source Studio can't
// tell, winget's or an installer's, is winget's when winget works, else
// none, so it isn't installed twice); not installed, `preferred` (the one last
// picked from an Install menu) if this helper has it and it's usable, else the
// first `usable(kind)`. `listed(packageId)`: whether winget lists it
// (wingetListed); without it, a working winget is assumed to have.
async function chooseInstall(helper, platform, { installed = false, usable, locate, env = {}, preferred = null, listed = null }) {
  const options = installOptions(helper, platform).map(installKind);
  if (options.length <= 1) return { via: options[0] ?? null, options };
  if (installed) {
    const source = installSourceFromPath(await locate(), env);
    if (source && options.includes(source)) return { via: source, options };
    if (!options.includes('winget') || !(await usable('winget'))) return { via: null, options };
    const packageId = installSpec(helper, platform, 'winget').winget;
    return { via: !listed || (await listed(packageId)) ? 'winget' : null, options };
  }
  if (preferred && options.includes(preferred) && (await usable(preferred))) return { via: preferred, options };
  for (const kind of options) {
    if (await usable(kind)) return { via: kind, options };
  }
  return { via: null, options };
}

// Chocolatey changes programs for all users, so it needs an administrator
// terminal: ask for one (UAC) and wait, so the calling window reports its
// exit code. `args`: choco's, without quotes ("install pandoc -y").
function elevatedChoco(args) {
  return `powershell -NoProfile -Command "exit (Start-Process choco -ArgumentList '${args}' -Verb RunAs -Wait -PassThru).ExitCode"`;
}

// What a terminal window runs for a helper's command: a choco command as
// administrator (elevatedChoco), anything else as it is.
function terminalCommand(command) {
  const match = /^choco (.+)$/.exec(String(command ?? ''));
  return match ? elevatedChoco(match[1]) : command;
}

// Installing MDZip Studio from its portable version (Windows). Both package
// managers install for all users with Windows Explorer integration: winget's
// machine scope (its manifest adds /allusers /mdzipExplorerIntegration), and the Chocolatey package by default.
const STUDIO_PACKAGES = Object.freeze({
  winget: {
    shown: 'winget install --id MDZip.Studio --exact --source winget --scope machine',
    // winget asks for administrator rights itself.
    run: 'winget install --id MDZip.Studio --exact --source winget --scope machine',
  },
  choco: {
    shown: 'choco install mdzip-studio -y',
    run: elevatedChoco('install mdzip-studio -y'),
  },
});

// Where the installer puts Studio: Program Files for all users,
// %LOCALAPPDATA%\Programs for one.
function studioInstallPaths({ programFiles, localAppData }) {
  return {
    machine: programFiles ? path.join(programFiles, 'MDZip Studio', 'MDZip Studio.exe') : null,
    user: localAppData ? path.join(localAppData, 'Programs', 'MDZip Studio', 'MDZip Studio.exe') : null,
  };
}

// Whether Studio is installed ('machine', 'user' or null) and, when it
// isn't, which package manager can install it (winget first: it comes with
// Windows and has the newest version) and the command it runs.
async function studioInstallStatus({ run, fileExists, programFiles, localAppData }) {
  const paths = studioInstallPaths({ programFiles, localAppData });
  const installed = paths.machine && fileExists(paths.machine) ? 'machine'
    : paths.user && fileExists(paths.user) ? 'user'
      : null;
  if (installed) return { installed, via: null, command: null };
  const has = async (command) => {
    try {
      return (await run(command, ['--version'])).code === 0;
    } catch {
      return false;
    }
  };
  const [winget, choco] = await Promise.all([has('winget'), has('choco')]);
  const via = winget ? 'winget' : choco ? 'choco' : null;
  return { installed, via, command: via ? STUDIO_PACKAGES[via].shown : null };
}

// What a terminal window runs for Install, Update or Uninstall: `command`,
// then its exit code written to `marker`, so Studio knows when it's done and
// can check the card again. The window stays open to read.
//
// Windows: a batch file, which `cmd /k` runs in a window `start` opens (see
// runInTerminal). The command's line is echoed, so the window shows what ran;
// `call` brings control back from a .cmd (npm is one); %errorlevel% is read
// when its own line runs, after the command; and the redirection comes first,
// so a code like 1 isn't read as "1>". No command here has a % in it, which
// a batch file would expand. A command that fails says so in the window, with
// its code (winget's are negative), instead of leaving a bare prompt.
// macOS: a shell line for Terminal.
function terminalScript(command, title, platform, marker) {
  if (platform === 'win32') {
    return [
      `@title ${title}`,
      `call ${command}`,
      '@set MDZIP_CODE=%errorlevel%',
      `@>"${marker}" echo %MDZIP_CODE%`,
      '@if not "%MDZIP_CODE%"=="0" echo.& echo This command stopped with error %MDZIP_CODE%.',
      '',
    ].join('\r\n');
  }
  return `${command}; echo $? > '${marker}'`;
}

// The exit code a terminal script wrote ("0\r\n" -> 0); null if unreadable.
function parseExitCode(text) {
  const code = Number.parseInt(String(text ?? '').trim(), 10);
  return Number.isFinite(code) ? code : null;
}

// A pip package with its extras, quoted so zsh doesn't read the brackets as a
// file pattern: "markitdown-mdzip[all]".
function pipPackage(spec) {
  return spec.extras ? `"${spec.pip}[${spec.extras}]"` : spec.pip;
}

// `npm <verb> -g`, into the user's ~/.local outside Windows: Node.js from
// nodejs.org (and Linux packages) keep npm's global folder in /usr/local or
// /usr, which only root can write to, so a plain -g fails there. Programs
// land in ~/.local/bin, which `freshPath` searches.
function npmGlobal(verb, platform) {
  return platform === 'win32' ? `npm ${verb} -g` : `npm ${verb} -g --prefix ~/.local`;
}

// `<python> -m pip`: `python` from choosePython, or the usual one (py, python3).
function pip(platform, python) {
  return `${python ?? (platform === 'win32' ? 'py' : 'python3')} -m pip`;
}

// Whether `helper` installs with pip on `platform` (so its commands take a Python).
function usesPip(helper, platform) {
  return installOptions(helper, platform).some((spec) => spec.pip);
}

// The terminal command that installs Scoop, then `helper` with it, for an
// Install menu where Scoop isn't there yet; null when `helper` doesn't
// install with Scoop. Scoop's own installer (get.scoop.sh) installs for this
// user, without administrator rights; Bypass is for this PowerShell only (it
// changes no setting), and Scoop's shims run PowerShell their own way after.
// The new Scoop isn't on this window's PATH yet, so its shim is called by
// where the installer put it. (PowerShell's $env:, not a batch file's %.)
function scoopBootstrapCommandFor(helper, platform) {
  const spec = installSpec(helper, platform, 'scoop');
  if (platform !== 'win32' || !spec?.scoop) return null;
  const scoop = "(Join-Path $(if ($env:SCOOP) { $env:SCOOP } else { Join-Path $env:USERPROFILE 'scoop' }) 'shims\\scoop.cmd')";
  return `powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://get.scoop.sh | iex; & ${scoop} install ${spec.scoop}"`;
}

// The terminal command that installs `helper` on `platform`, or null when
// there's no package to install (the row links to the download page instead).
// `python`: the Python pip runs with, from choosePython.
// `via`: the install option to use (chooseInstall), else the first.
function installCommandFor(helper, platform, { python, via } = {}) {
  const spec = installSpec(helper, platform, via);
  if (!spec) return null;
  if (spec.winget) return `winget install --id ${spec.winget} --exact --source winget`;
  if (spec.scoop) return `scoop install ${spec.scoop}`;
  if (spec.choco) return `choco install ${spec.choco} -y`;
  if (spec.script) return INSTALL_SCRIPTS[spec.script].install;
  if (spec.brew) return `brew install ${spec.brew}`;
  if (spec.npm) return `${npmGlobal('install', platform)} ${spec.npm}`;
  if (spec.pip) return `${pip(platform, python)} install --user ${pipPackage(spec)}`;
  return null;
}

// The terminal command that updates `helper` to its newest release on `platform`.
function upgradeCommandFor(helper, platform, { python, via } = {}) {
  const spec = installSpec(helper, platform, via);
  if (!spec) return null;
  if (spec.winget) return `winget upgrade --id ${spec.winget} --exact --source winget`;
  if (spec.scoop) return `scoop update ${spec.scoop}`;
  if (spec.choco) return `choco upgrade ${spec.choco} -y`;
  if (spec.script) return INSTALL_SCRIPTS[spec.script].install;
  if (spec.brew) return `brew upgrade ${spec.brew}`;
  if (spec.npm) return `${npmGlobal('install', platform)} ${spec.npm}@latest`;
  if (spec.pip) return `${pip(platform, python)} install --user --upgrade ${pipPackage(spec)}`;
  return null;
}

// The terminal command that removes `helper` on `platform`. pip's own
// "Proceed?" is answered (-y): Studio asks first. Only the program itself:
// what it brought along stays (see `uninstallNote`).
function uninstallCommandFor(helper, platform, { python, via } = {}) {
  const spec = installSpec(helper, platform, via);
  if (!spec) return null;
  if (spec.winget) return `winget uninstall --id ${spec.winget} --exact --source winget`;
  if (spec.scoop) return `scoop uninstall ${spec.scoop}`;
  if (spec.choco) return `choco uninstall ${spec.choco} -y`;
  if (spec.script) return INSTALL_SCRIPTS[spec.script].uninstall;
  if (spec.brew) return `brew uninstall ${spec.brew}`;
  if (spec.npm) return `${npmGlobal('uninstall', platform)} ${spec.npm}`;
  if (spec.pip) return `${pip(platform, python)} uninstall -y ${spec.pip}`;
  return null;
}

// Where `helper`'s newest version is published, as a JSON URL, or null.
function latestVersionUrl(helper) {
  const latest = helper.latest;
  if (!latest) return null;
  if (latest.github) return `https://api.github.com/repos/${latest.github}/releases/latest`;
  if (latest.npm) return `https://registry.npmjs.org/${latest.npm.replace('/', '%2F')}/latest`;
  if (latest.pypi) return `https://pypi.org/pypi/${encodeURIComponent(latest.pypi)}/json`;
  return null;
}

// The version number in that JSON: a GitHub release's tag ("v0.15.1", "3.14"),
// the npm package's version, or PyPI's info.version.
function latestVersionFrom(helper, json) {
  const latest = helper.latest ?? {};
  const raw = latest.github ? json?.tag_name : latest.npm ? json?.version : latest.pypi ? json?.info?.version : null;
  return typeof raw === 'string' ? parseVersion(raw) : null;
}

// Asks `helper`'s publisher for its newest version: `fetchJson(url)` resolves
// to the parsed JSON. Null when there's nowhere to ask, or the answer didn't
// come (offline, rate-limited, a changed format): the row then just doesn't
// say whether it's the latest.
async function latestVersion(helper, fetchJson) {
  const url = latestVersionUrl(helper);
  if (!url) return null;
  try {
    return latestVersionFrom(helper, await fetchJson(url));
  } catch {
    return null;
  }
}

// Compares dotted version numbers ("3.6.4" vs "3.14"): negative, 0 or positive.
// Missing parts count as 0, so "3.14" equals "3.14.0".
function compareVersions(a, b) {
  const left = String(a ?? '').split('.').map((part) => Number.parseInt(part, 10) || 0);
  const right = String(b ?? '').split('.').map((part) => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

// "pandoc 3.1.9", "typst 0.12.0 (abc)", "rsvg-convert version 2.58.0", "11.4.2" → the first version number.
function parseVersion(text) {
  const match = /(\d+\.\d+(?:\.\d+)?)/.exec(String(text ?? ''));
  return match ? match[1] : null;
}

// The kinds of file a program says it can't read for want of a package:
// markitdown-mdz 0.1.1 and later end --version with "Missing readers: docx,
// pptx (...)" when MarkItDown was installed without its extras. [] when it
// doesn't say (all there, or an older version that doesn't check).
function parseMissingReaders(text) {
  const match = /^Missing readers: ([a-z0-9]+(?:, *[a-z0-9]+)*)/im.exec(String(text ?? ''));
  return match ? match[1].split(',').map((kind) => kind.trim().toLowerCase()).filter(Boolean) : [];
}

// `run(command, ['--version'])` resolves to { code, stdout, stderr } (code
// null/negative when the program isn't there).
async function helperStatus(helper, run) {
  try {
    const result = await run(helper.command, ['--version']);
    if (result.code !== 0) return { id: helper.id, installed: false, version: null, missingReaders: [] };
    const text = `${result.stdout}\n${result.stderr ?? ''}`;
    return { id: helper.id, installed: true, version: parseVersion(text), missingReaders: parseMissingReaders(text) };
  } catch {
    return { id: helper.id, installed: false, version: null, missingReaders: [] };
  }
}

// PATH as a newly started program would see it. Studio's own PATH was fixed
// when it started, so a program installed since (winget, npm -g) wouldn't be
// found with it. Windows: the machine and user Path values from the registry,
// with %VARIABLES% expanded. macOS: GUI apps get a minimal PATH, so add
// Homebrew's and the user's usual bin folders, Homebrew's and /usr/local/bin
// first as in Terminal: a Python from python.org or Homebrew there, not the
// older one in /usr/bin.
//
// Everywhere: the folders `pip install --user` puts programs in
// (markitdown-mdz), which pip doesn't add to PATH; it only warns, in a
// terminal window that has usually closed. One per Python version, newest
// first; `listDir(folder)` names a folder's entries ([] when it's missing).
async function freshPath({ platform, reg, env, listDir = listDirectory }) {
  const current = env.PATH ?? env.Path ?? '';
  if (platform === 'win32') {
    const machine = await reg.read('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment', 'Path');
    const user = await reg.read('HKCU\\Environment', 'Path');
    const expand = (value) => String(value ?? '').replace(/%([^%]+)%/g, (whole, name) => {
      const key = Object.keys(env).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
      return key ? env[key] : whole;
    });
    return uniquePathList([expand(machine), expand(user), current, ...pipUserFolders(platform, env, listDir)], ';');
  }
  if (platform === 'darwin') {
    const home = env.HOME ?? '';
    return uniquePathList([
      '/opt/homebrew/bin',
      '/usr/local/bin',
      current,
      home ? `${home}/.local/bin` : '',
      ...pipUserFolders(platform, env, listDir),
    ], ':');
  }
  return uniquePathList([current, ...pipUserFolders(platform, env, listDir)], ':');
}

// Where `pip install --user` puts programs: Windows
// %APPDATA%\Python\Python314\Scripts, macOS ~/Library/Python/3.14/bin
// (one per Python version that has any, newest first), Linux ~/.local/bin.
function pipUserFolders(platform, env, listDir) {
  const newestFirst = (names, pattern) => names
    .map((name) => ({ name, version: pattern.exec(name) }))
    .filter((entry) => entry.version)
    .sort((a, b) => Number(b.version[2]) - Number(a.version[2]) || Number(b.version[1]) - Number(a.version[1]))
    .map((entry) => entry.name);
  if (platform === 'win32') {
    const appData = env.APPDATA;
    if (!appData) return [];
    const base = path.win32.join(appData, 'Python');
    return newestFirst(listDir(base), /^Python(\d)(\d+)$/i).map((name) => path.win32.join(base, name, 'Scripts'));
  }
  const home = env.HOME;
  if (!home) return [];
  if (platform === 'darwin') {
    const base = `${home}/Library/Python`;
    return newestFirst(listDir(base), /^(\d+)\.(\d+)$/).map((name) => `${base}/${name}/bin`);
  }
  return [`${home}/.local/bin`];
}

function listDirectory(folder) {
  try {
    return fs.readdirSync(folder);
  } catch {
    return [];
  }
}

function uniquePathList(parts, separator) {
  const seen = new Set();
  const out = [];
  for (const part of parts) {
    for (const entry of String(part ?? '').split(separator)) {
      const trimmed = entry.trim();
      const key = separator === ';' ? trimmed.toLowerCase() : trimmed;
      if (trimmed && !seen.has(key)) {
        seen.add(key);
        out.push(trimmed);
      }
    }
  }
  return out.join(separator);
}

// Linux: whether the file manager can preview .mdz and Markdown files, and
// what's missing if not. GNOME Files previews with Sushi, through the plugin
// the .deb and .rpm put in /usr/lib/sushi/plugins-1, which needs Sushi 51 or
// later; Linux Mint's Nemo with nemo-preview, through the viewer in
// /usr/share/nemo-preview/js/viewers. Other desktops have no preview.
// desktop: the session's XDG_CURRENT_DESKTOP ("ubuntu:GNOME", "X-Cinnamon").
// osRelease: /etc/os-release's text. run(file, args): { code, stdout }.
const SUSHI_PLUGIN = '/usr/lib/sushi/plugins-1/mdzip-preview.js';
const SUSHI_SERVICE = '/usr/libexec/org.gnome.NautilusPreviewer';
const SUSHI_MIN_MAJOR = 51;
// Sushi 50 and earlier: the packages' viewer, and the loader that turns it on
// for one user by going in the only folder those versions read viewers from.
const SUSHI50_VIEWER = '/usr/lib/sushi/plugins-1/mdzip-preview/sushi50.js';
const SUSHI50_LOADER = '/usr/lib/sushi/plugins-1/mdzip-preview/sushi50-loader.js';
const sushi50UserViewer = (userDataDir) => path.join(userDataDir, 'sushi', 'viewers', 'mdzip.js');
const NEMO_VIEWER = '/usr/share/nemo-preview/js/viewers/mdzip.js';
const NEMO_PREVIEW = '/usr/bin/nemo-preview';

function osReleaseIds(osRelease) {
  const ids = [];
  for (const line of String(osRelease || '').split('\n')) {
    const match = /^(ID|ID_LIKE)=(.*)$/.exec(line.trim());
    if (match) ids.push(...match[2].replace(/["']/g, '').split(/\s+/).filter(Boolean));
  }
  return ids.map((id) => id.toLowerCase());
}

function linuxDesktop(desktop) {
  const names = String(desktop || '').toLowerCase().split(':');
  if (names.some((name) => name.includes('cinnamon'))) return 'cinnamon';
  if (names.includes('gnome')) return 'gnome';
  if (names.includes('kde')) return 'kde';
  return 'other';
}

// The installed Sushi's version ("46.0-3" -> "46.0"), from dpkg or rpm.
async function sushiVersion(run) {
  for (const [file, args] of [
    ['dpkg-query', ['-W', '-f=${Version}', 'gnome-sushi']],
    ['rpm', ['-q', '--qf', '%{VERSION}', 'sushi']],
  ]) {
    const result = await run(file, args).catch(() => null);
    const version = result && result.code === 0 ? /^(?:\d+:)?(\d+(?:\.\d+)*)/.exec(result.stdout.trim()) : null;
    if (version) return version[1];
  }
  return null;
}

// The newest Sushi the package manager offers, from apt's candidate or dnf's
// cached metadata (-C: no download, so it answers in a second or two).
async function availableSushiVersion(run, { apt, dnf }) {
  const query = apt ? ['apt-cache', ['policy', 'gnome-sushi'], /^\s*Candidate:\s*(?:\d+:)?(\d+(?:\.\d+)*)/m]
    : dnf ? ['dnf', ['repoquery', '-C', '-q', '--latest-limit', '1', '--qf', '%{version}\n', 'sushi'], /^(\d+(?:\.\d+)*)/m]
      : null;
  if (!query) return null;
  const result = await run(query[0], query[1]).catch(() => null);
  const version = result && result.code === 0 ? query[2].exec(result.stdout) : null;
  return version ? version[1] : null;
}

async function linuxPreviewStatus({ desktop, osRelease, fileExists, run, userDataDir }) {
  const kind = linuxDesktop(desktop);
  const ids = osReleaseIds(osRelease);
  const apt = ids.some((id) => ['debian', 'ubuntu', 'linuxmint'].includes(id));
  const dnf = ids.some((id) => ['fedora', 'rhel'].includes(id));
  if (kind === 'cinnamon') {
    if (!fileExists(NEMO_VIEWER)) return { state: 'not-installed', desktop: kind };
    if (fileExists(NEMO_PREVIEW)) return { state: 'on', desktop: kind, previewer: 'nemo-preview' };
    // Mint ships nemo-preview; elsewhere it may not be packaged.
    return ids.includes('linuxmint')
      ? { state: 'previewer-missing', desktop: kind, previewer: 'nemo-preview', command: 'sudo apt install nemo-preview' }
      : { state: 'unsupported', desktop: kind };
  }
  if (kind === 'gnome') {
    if (!fileExists(SUSHI_PLUGIN)) return { state: 'not-installed', desktop: kind };
    if (!fileExists(SUSHI_SERVICE)) {
      const command = apt ? 'sudo apt install gnome-sushi' : dnf ? 'sudo dnf install sushi' : null;
      return { state: 'previewer-missing', desktop: kind, previewer: 'sushi', command };
    }
    const version = await sushiVersion(run);
    const major = version ? Number(version.split('.')[0]) : null;
    if (major !== null && major < SUSHI_MIN_MAJOR) {
      // The older viewer, turned on for this user, previews here too.
      const legacy = fileExists(SUSHI50_VIEWER) && fileExists(SUSHI50_LOADER) && Boolean(userDataDir);
      if (legacy && fileExists(sushi50UserViewer(userDataDir))) {
        return { state: 'on', desktop: kind, previewer: 'sushi', version, perUser: true };
      }
      const status = legacy
        ? { state: 'off', desktop: kind, previewer: 'sushi', version }
        : { state: 'previewer-old', desktop: kind, previewer: 'sushi', version, needs: String(SUSHI_MIN_MAJOR) };
      // When the distribution has a new enough Sushi, the card offers the update.
      const available = await availableSushiVersion(run, { apt, dnf });
      if (available && Number(available.split('.')[0]) >= SUSHI_MIN_MAJOR) {
        return { ...status, available, command: apt ? 'sudo apt install --only-upgrade gnome-sushi' : 'sudo dnf upgrade sushi' };
      }
      return status;
    }
    return { state: 'on', desktop: kind, previewer: 'sushi', version };
  }
  return { state: 'unsupported', desktop: kind, name: String(desktop || '').split(':').pop() || null };
}

// Turns the Sushi 50 preview on or off for this user: the packages' loader,
// copied into Sushi's viewers folder, or taken out of it. Sushi picks it up
// the next time it starts (it quits a few seconds after a preview closes).
async function setSushi50Preview({ userDataDir, fsp }, on) {
  const target = sushi50UserViewer(userDataDir);
  if (on) {
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.copyFile(SUSHI50_LOADER, target);
  } else {
    await fsp.rm(target, { force: true });
  }
  return { ok: true };
}

module.exports = {
  setSushi50Preview,
  linuxPreviewStatus,
  linuxDesktop,
  HELPER_PROGRAMS,
  INSTALL_SCRIPTS,
  chooseInstall,
  installSourceFromPath,
  packageManagerUsable,
  packageManagerPresent,
  wingetListed,
  scoopBootstrapCommandFor,
  installChoices,
  installChoiceName,
  requirementNames,
  terminalCommand,
  whereIs,
  wingetOffByPolicy,
  MDZ_PREVIEW_CLSID,
  MDZ_THUMBNAIL_CLSID,
  MDZ_SEARCH_CLSID,
  MDZ_SEARCH_HANDLER,
  PREVIEW_HANDLER_IID,
  THUMBNAIL_PROVIDER_IID,
  compareVersions,
  createRegistry,
  extensionList,
  freshPath,
  helperStatus,
  parseMissingReaders,
  requirementFor,
  requirementInstalled,
  choosePython,
  parsePythonList,
  usesPip,
  installCommandFor,
  latestVersion,
  latestVersionUrl,
  outlookStatus,
  parseRegValues,
  parseVersion,
  previewHandlerStatus,
  previewMachineChanges,
  setPreviewForEveryone,
  searchFilterStatus,
  searchMachineChanges,
  setSearchForEveryone,
  clearUserPreviewOverrides,
  regFileFor,
  setOutlookAllowed,
  STUDIO_PACKAGES,
  studioInstallPaths,
  studioInstallStatus,
  upgradeCommandFor,
  uninstallCommandFor,
  terminalScript,
  parseExitCode,
  userChoiceProgId,
  withExtension,
  withoutExtension,
};
