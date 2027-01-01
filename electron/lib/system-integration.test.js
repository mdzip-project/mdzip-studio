const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  HELPER_PROGRAMS,
  INSTALL_SCRIPTS,
  chooseInstall,
  wingetListed,
  installChoices,
  packageManagerPresent,
  scoopBootstrapCommandFor,
  installSourceFromPath,
  packageManagerUsable,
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
  latestVersion,
  latestVersionUrl,
  upgradeCommandFor,
  extensionList,
  freshPath,
  helperStatus,
  parseMissingReaders,
  requirementFor,
  requirementInstalled,
  choosePython,
  parsePythonList,
  usesPip,
  uninstallCommandFor,
  terminalScript,
  parseExitCode,
  installCommandFor,
  outlookStatus,
  parseRegValues,
  parseVersion,
  previewHandlerStatus,
  linuxPreviewStatus,
  linuxDesktop,
  setSushi50Preview,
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
  userChoiceProgId,
  withExtension,
  withoutExtension,
} = require('./system-integration');

// An in-memory registry with the same interface as createRegistry().
function fakeRegistry(initial = {}) {
  const keys = new Map(Object.entries(initial).map(([key, values]) => [key.toLowerCase(), { ...values }]));
  return {
    keys,
    async keyExists(key) {
      const lower = key.toLowerCase();
      return [...keys.keys()].some((candidate) => candidate === lower || candidate.startsWith(`${lower}\\`));
    },
    async deleteKey(key) {
      const lower = key.toLowerCase();
      for (const candidate of [...keys.keys()]) {
        if (candidate === lower || candidate.startsWith(`${lower}\\`)) keys.delete(candidate);
      }
    },
    async isEmptyKey(key) {
      const lower = key.toLowerCase();
      const values = keys.get(lower);
      const hasSubkeys = [...keys.keys()].some((candidate) => candidate.startsWith(`${lower}\\`));
      return !hasSubkeys && (!values || Object.keys(values).length === 0);
    },
    async read(key, name) {
      const values = keys.get(key.toLowerCase());
      if (!values) return null;
      const value = values[name === null ? '' : name];
      return value === undefined ? null : value;
    },
    async writeString(key, name, data) {
      const lower = key.toLowerCase();
      keys.set(lower, { ...(keys.get(lower) ?? {}), [name === null ? '' : name]: data });
    },
    async deleteValue(key, name) {
      delete keys.get(key.toLowerCase())?.[name];
    },
  };
}

const OUTLOOK = 'HKCU\\Software\\Microsoft\\Office\\16.0\\Outlook';
const SECURITY = `${OUTLOOK}\\Security`;

describe('parseRegValues / createRegistry', () => {
  const sample = [
    '',
    'HKEY_CURRENT_USER\\Software\\Microsoft\\Office\\16.0\\Outlook\\Security',
    '    OutlookSecureTempFolder    REG_SZ    C:\\Users\\me\\AppData\\Local\\Temp\\',
    '    Level1Remove    REG_SZ    .mdz;.exe',
    '',
  ].join('\r\n');

  it('reads value lines, names with spaces included', () => {
    expect(parseRegValues(sample)).toEqual([
      { name: 'OutlookSecureTempFolder', type: 'REG_SZ', data: 'C:\\Users\\me\\AppData\\Local\\Temp\\' },
      { name: 'Level1Remove', type: 'REG_SZ', data: '.mdz;.exe' },
    ]);
    expect(parseRegValues('    (Standard)    REG_SZ    {CA7A}')[0].data).toBe('{CA7A}');
    expect(parseRegValues('    Empty    REG_SZ')[0].data).toBe('');
  });

  it('runs reg.exe with the expected arguments', async () => {
    const run = vi.fn(async (_file, args) => (args[0] === 'query'
      ? { code: 0, stdout: '    Level1Remove    REG_SZ    .mdz' }
      : { code: 0, stdout: '' }));
    const reg = createRegistry(run);
    expect(await reg.read(SECURITY, 'Level1Remove')).toBe('.mdz');
    expect(run).toHaveBeenLastCalledWith('reg', ['query', SECURITY, '/v', 'Level1Remove']);
    await reg.read('HKLM\\Software\\Classes\\.mdz', null);
    expect(run).toHaveBeenLastCalledWith('reg', ['query', 'HKLM\\Software\\Classes\\.mdz', '/ve']);
    await reg.writeString(SECURITY, 'Level1Remove', '.mdz;.exe');
    expect(run).toHaveBeenLastCalledWith('reg', ['add', SECURITY, '/v', 'Level1Remove', '/t', 'REG_SZ', '/d', '.mdz;.exe', '/f']);
  });

  it('treats a missing key or value as null', async () => {
    const reg = createRegistry(async () => ({ code: 1, stdout: '' }));
    expect(await reg.read(SECURITY, 'Level1Remove')).toBeNull();
    expect(await reg.keyExists(OUTLOOK)).toBe(false);
  });
});

describe('userChoiceProgId', () => {
  const fileExts = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.md';

  it('follows UserChoiceLatest over a stale UserChoice (current Windows 11)', async () => {
    const reg = fakeRegistry({
      [`${fileExts}\\UserChoice`]: { ProgId: 'ASC.Md', Hash: 'x' },
      [`${fileExts}\\UserChoiceLatest\\ProgId`]: { ProgId: 'MDZip.Studio.Markdown' },
    });
    expect(await userChoiceProgId(reg, '.md')).toBe('MDZip.Studio.Markdown');
  });

  it('falls back to UserChoice, or null when nothing was chosen', async () => {
    expect(await userChoiceProgId(fakeRegistry({ [`${fileExts}\\UserChoice`]: { ProgId: 'ASC.Md' } }), '.md')).toBe('ASC.Md');
    expect(await userChoiceProgId(fakeRegistry(), '.md')).toBeNull();
  });
});

describe('Level1Remove lists', () => {
  it('normalizes separators, case and missing dots', () => {
    expect(extensionList('.MDZ; exe ,.ps1')).toEqual(['.mdz', '.exe', '.ps1']);
    expect(extensionList(null)).toEqual([]);
  });

  it('adds and removes .mdz, keeping the other entries', () => {
    expect(withExtension('', '.mdz')).toBe('.mdz');
    expect(withExtension('.exe', '.mdz')).toBe('.exe;.mdz');
    expect(withExtension('.MDZ;.exe', '.mdz')).toBe('.MDZ;.exe');
    expect(withoutExtension('.exe;.MDZ;mdz', '.mdz')).toBe('.exe');
    expect(withoutExtension('.mdz', '.mdz')).toBe('');
  });
});

describe('Outlook', () => {
  it('reports classic Outlook missing', async () => {
    expect(await outlookStatus(fakeRegistry())).toEqual({ state: 'not-found' });
  });

  it('allows .mdz and undoes it, leaving other extensions alone', async () => {
    const reg = fakeRegistry({ [OUTLOOK]: {}, [SECURITY]: { Level1Remove: '.exe' } });
    expect((await outlookStatus(reg)).state).toBe('blocked');
    await setOutlookAllowed(reg, true);
    expect(await reg.read(SECURITY, 'Level1Remove')).toBe('.exe;.mdz');
    expect((await outlookStatus(reg)).state).toBe('allowed');
    await setOutlookAllowed(reg, false);
    expect(await reg.read(SECURITY, 'Level1Remove')).toBe('.exe');
  });

  it('removes the value when .mdz was the only entry', async () => {
    const reg = fakeRegistry({ [OUTLOOK]: {}, [SECURITY]: { Level1Remove: '.mdz' } });
    await setOutlookAllowed(reg, false);
    expect(await reg.read(SECURITY, 'Level1Remove')).toBeNull();
  });

  it("follows the organization's policy and won't change it", async () => {
    const policy = 'HKCU\\Software\\Policies\\Microsoft\\Office\\16.0\\Outlook\\Security';
    const reg = fakeRegistry({ [OUTLOOK]: {}, [policy]: { Level1Remove: '.exe' } });
    expect(await outlookStatus(reg)).toEqual({ state: 'managed', version: '16.0', managed: true });
    await expect(setOutlookAllowed(reg, true)).rejects.toThrow(/organization/);
  });
});

describe('previewHandlerStatus', () => {
  const handlerKey = `HKLM\\Software\\Classes\\.mdz\\ShellEx\\${PREVIEW_HANDLER_IID}`;
  const serverKey = `HKLM\\Software\\Classes\\CLSID\\${MDZ_PREVIEW_CLSID}\\InprocServer32`;
  const dll = 'C:\\Program Files\\MDZip Studio\\resources\\preview-handler\\mdz_win_prev.dll';
  const base = (reg, overrides = {}) => previewHandlerStatus({
    reg,
    isPortable: false,
    fileExists: (file) => file === dll,
    ...overrides,
  });

  it('is installed when registered and present', async () => {
    const reg = fakeRegistry({ [handlerKey]: { '': MDZ_PREVIEW_CLSID.toLowerCase() }, [serverKey]: { '': dll } });
    expect(await base(reg)).toEqual({ state: 'installed', other: null });
  });

  const systemKey = `HKLM\\Software\\Classes\\SystemFileAssociations\\.mdz\\ShellEx\\${PREVIEW_HANDLER_IID}`;
  const progIdKey = `HKLM\\Software\\Classes\\MDZip.Studio.Document\\ShellEx\\${PREVIEW_HANDLER_IID}`;
  const OTHER = '{6F3A5A7E-9B2C-4D1E-8F0A-2B3C4D5E6F7A}';
  // What `reg import` of the changes does, on the fake registry.
  const apply = async (reg, changes) => {
    for (const { key, name, value } of changes) {
      if (value === null && name) await reg.deleteValue(key, name);
      else if (value === null) await reg.deleteKey(key);
      else await reg.writeString(key, name ?? null, value);
    }
  };
  const setting = { key: 'HKLM\\Software\\MDZip\\Studio', name: 'ExplorerPreview' };

  it('is installed from SystemFileAssociations when another app replaced the .mdz key', async () => {
    const reg = fakeRegistry({ [systemKey]: { '': MDZ_PREVIEW_CLSID }, [serverKey]: { '': dll } });
    expect(await base(reg)).toEqual({ state: 'installed', other: null });
  });

  it("is another program's when the .mdz key names it, whatever SystemFileAssociations says", async () => {
    const reg = fakeRegistry({
      [handlerKey]: { '': OTHER },
      [systemKey]: { '': MDZ_PREVIEW_CLSID },
      [serverKey]: { '': dll },
    });
    expect(await base(reg)).toEqual({ state: 'other', handler: OTHER });
  });

  it('turns off for everyone by removing its entries, and back on', async () => {
    const reg = fakeRegistry({
      [handlerKey]: { '': MDZ_PREVIEW_CLSID },
      [progIdKey]: { '': MDZ_PREVIEW_CLSID },
      [systemKey]: { '': MDZ_PREVIEW_CLSID },
      [serverKey]: { '': dll },
      'HKLM\\Software\\Classes\\MDZip.Studio.Document': { '': 'MDZip Document' },
    });
    const off = await previewMachineChanges(reg, false);
    expect(off).toEqual([
      { key: handlerKey, value: null },
      { key: progIdKey, value: null },
      { key: systemKey, value: null },
      { ...setting, value: 'off' },
    ]);
    await apply(reg, off);
    // Still registered, so it reads as off, not as missing.
    expect(await base(reg)).toEqual({ state: 'off', other: null });
    expect(await previewMachineChanges(reg, false)).toEqual([]);

    const on = await previewMachineChanges(reg, true);
    expect(on.map((change) => change.value)).toEqual([MDZ_PREVIEW_CLSID, MDZ_PREVIEW_CLSID, MDZ_PREVIEW_CLSID, null]);
    expect(on[3]).toEqual({ ...setting, value: null });
    await apply(reg, on);
    expect(await base(reg)).toEqual({ state: 'installed', other: null });
    expect(await previewMachineChanges(reg, true)).toEqual([]);
  });

  it('turns thumbnails off and on with the preview, where the installed Studio has them', async () => {
    const thumbnail = (key) => key.replace(PREVIEW_HANDLER_IID, THUMBNAIL_PROVIDER_IID);
    const reg = fakeRegistry({
      [handlerKey]: { '': MDZ_PREVIEW_CLSID },
      [serverKey]: { '': dll },
      [thumbnail(handlerKey)]: { '': MDZ_THUMBNAIL_CLSID },
      [thumbnail(progIdKey)]: { '': MDZ_THUMBNAIL_CLSID },
      [thumbnail(systemKey)]: { '': OTHER },
      [`HKLM\\Software\\Classes\\CLSID\\${MDZ_THUMBNAIL_CLSID}\\InprocServer32`]: { '': dll },
      'HKLM\\Software\\Classes\\MDZip.Studio.Document': { '': 'MDZip Document' },
    });
    const off = await previewMachineChanges(reg, false);
    expect(off).toEqual([
      { key: handlerKey, value: null },
      { key: thumbnail(handlerKey), value: null },
      { key: thumbnail(progIdKey), value: null },
      { ...setting, value: 'off' },
    ]);
    await apply(reg, off);
    // Another program's thumbnails stay its own.
    expect(await previewMachineChanges(reg, true)).toEqual([
      { key: handlerKey, value: MDZ_PREVIEW_CLSID },
      { key: progIdKey, value: MDZ_PREVIEW_CLSID },
      { key: systemKey, value: MDZ_PREVIEW_CLSID },
      { key: thumbnail(handlerKey), value: MDZ_THUMBNAIL_CLSID },
      { key: thumbnail(progIdKey), value: MDZ_THUMBNAIL_CLSID },
      { ...setting, value: null },
    ]);
  });

  it('names the classes the installer registers', () => {
    const installer = fs.readFileSync(path.join(__dirname, '..', '..', 'build', 'installer.nsh'), 'utf8').toLowerCase();
    for (const [name, id] of [
      ['MDZIP_CLSID', MDZ_PREVIEW_CLSID],
      ['MDZIP_PREVIEW_IID', PREVIEW_HANDLER_IID],
      ['MDZIP_THUMB_CLSID', MDZ_THUMBNAIL_CLSID],
      ['MDZIP_THUMB_IID', THUMBNAIL_PROVIDER_IID],
      ['MDZIP_SEARCH_CLSID', MDZ_SEARCH_CLSID],
      ['MDZIP_SEARCH_HANDLER', MDZ_SEARCH_HANDLER],
    ]) {
      expect(installer).toContain(`!define ${name} "${id}"`.toLowerCase());
    }
  });

  it("leaves another program's SystemFileAssociations preview alone, and names it while Studio's is off", async () => {
    const reg = fakeRegistry({
      [handlerKey]: { '': MDZ_PREVIEW_CLSID },
      [serverKey]: { '': dll },
      [systemKey]: { '': OTHER },
      [`HKLM\\Software\\Classes\\CLSID\\${OTHER}`]: { '': 'MarkdownZip Preview Handler' },
    });
    const off = await previewMachineChanges(reg, false);
    expect(off).toEqual([{ key: handlerKey, value: null }, { ...setting, value: 'off' }]);
    await apply(reg, off);
    expect(await base(reg)).toEqual({ state: 'off', other: { clsid: OTHER, name: 'MarkdownZip Preview Handler' } });
    // On again: back on the extension only; Studio's file type isn't there.
    expect(await previewMachineChanges(reg, true)).toEqual([{ key: handlerKey, value: MDZ_PREVIEW_CLSID }, { ...setting, value: null }]);
  });

  it('is on when only Studio\'s file type names it (Studio is the default app)', async () => {
    const reg = fakeRegistry({ [progIdKey]: { '': MDZ_PREVIEW_CLSID }, [serverKey]: { '': dll } });
    expect((await base(reg)).state).toBe('not-installed');
  });

  it('writes the changes as a .reg file for reg import', () => {
    const text = regFileFor([
      { key: handlerKey, value: null },
      { key: systemKey, value: MDZ_PREVIEW_CLSID },
      { key: 'HKLM\\Software\\MDZip\\Studio', name: 'ExplorerPreview', value: 'off' },
      { key: 'HKLM\\Software\\MDZip\\Studio', name: 'Other', value: null },
    ]).toString('utf16le');
    expect(text).toBe([
      '\ufeffWindows Registry Editor Version 5.00',
      '',
      `[-HKEY_LOCAL_MACHINE\\Software\\Classes\\.mdz\\ShellEx\\${PREVIEW_HANDLER_IID}]`,
      '',
      `[HKEY_LOCAL_MACHINE\\Software\\Classes\\SystemFileAssociations\\.mdz\\ShellEx\\${PREVIEW_HANDLER_IID}]`,
      `@="${MDZ_PREVIEW_CLSID}"`,
      '',
      '[HKEY_LOCAL_MACHINE\\Software\\MDZip\\Studio]',
      '"ExplorerPreview"="off"',
      '',
      '[HKEY_LOCAL_MACHINE\\Software\\MDZip\\Studio]',
      '"Other"=-',
      '',
      '',
    ].join('\r\n'));
  });

  it('applies the changes with one elevated reg import, and reports a refused prompt', async () => {
    const tmpdir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdzip-preview-test-'));
    const reg = fakeRegistry({ [handlerKey]: { '': MDZ_PREVIEW_CLSID }, [serverKey]: { '': dll } });
    let seen = null;
    const run = vi.fn(async (file, args) => {
      const script = Buffer.from(args[args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le');
      const regFile = /\$file = '(.*)'/.exec(script)[1];
      seen = { file, script, reg: fs.readFileSync(regFile).toString('utf16le') };
      return { code: 0 };
    });
    expect(await setPreviewForEveryone({ reg, run, tmpdir }, false)).toEqual({ ok: true });
    expect(seen.file).toBe('powershell.exe');
    expect(seen.script).toMatch(/Start-Process reg\.exe .* -Verb RunAs/);
    expect(seen.reg).toContain(`[-HKEY_LOCAL_MACHINE\\Software\\Classes\\.mdz\\ShellEx\\${PREVIEW_HANDLER_IID}]`);
    // The .reg file is removed afterwards.
    expect(fs.readdirSync(tmpdir)).toEqual([]);

    run.mockResolvedValueOnce({ code: 1223 });
    expect(await setPreviewForEveryone({ reg, run, tmpdir }, false)).toEqual({ ok: false, error: expect.stringMatching(/administrator/) });
    // Nothing to change: no prompt at all.
    const off = fakeRegistry({ [serverKey]: { '': dll }, 'HKLM\\Software\\MDZip\\Studio': { ExplorerPreview: 'off' } });
    run.mockClear();
    expect(await setPreviewForEveryone({ reg: off, run, tmpdir }, false)).toEqual({ ok: true });
    expect(run).not.toHaveBeenCalled();
    fs.rmSync(tmpdir, { recursive: true, force: true });
  });

  it('removes blank per-user entries left by the old per-user switch, keeping other settings', async () => {
    const userKey = `HKCU\\Software\\Classes\\.mdz\\ShellEx\\${PREVIEW_HANDLER_IID}`;
    const userProgIdKey = `HKCU\\Software\\Classes\\MDZip.Studio.Document\\ShellEx\\${PREVIEW_HANDLER_IID}`;
    const reg = fakeRegistry({
      [userKey]: { '': '' },
      [userProgIdKey]: { '': '' },
      'HKCU\\Software\\Classes\\.mdz\\OpenWithProgids': { 'MDZip.Studio.Document': '' },
      [`HKCU\\Software\\Classes\\SystemFileAssociations\\.mdz\\ShellEx\\${PREVIEW_HANDLER_IID}`]: { '': OTHER },
    });
    await clearUserPreviewOverrides(reg);
    expect(await reg.keyExists('HKCU\\Software\\Classes\\.mdz\\ShellEx')).toBe(false);
    expect(await reg.keyExists('HKCU\\Software\\Classes\\MDZip.Studio.Document')).toBe(false);
    expect(await reg.read('HKCU\\Software\\Classes\\.mdz\\OpenWithProgids', 'MDZip.Studio.Document')).toBe('');
    // A per-user entry naming a handler is another program's, not the switch's.
    expect(await reg.read(`HKCU\\Software\\Classes\\SystemFileAssociations\\.mdz\\ShellEx\\${PREVIEW_HANDLER_IID}`, null)).toBe(OTHER);
  });

  it("names another program's .mdz preview, which shows when Studio's is off", async () => {
    const reg = fakeRegistry({
      [handlerKey]: { '': MDZ_PREVIEW_CLSID },
      [serverKey]: { '': dll },
      [`HKLM\\Software\\Classes\\SystemFileAssociations\\.mdz\\shellex\\${PREVIEW_HANDLER_IID}`]: { '': '{6F3A5A7E-9B2C-4D1E-8F0A-2B3C4D5E6F7A}' },
      'HKLM\\Software\\Classes\\CLSID\\{6F3A5A7E-9B2C-4D1E-8F0A-2B3C4D5E6F7A}': { '': 'MarkdownZip Preview Handler' },
    });
    expect(await base(reg)).toEqual({
      state: 'installed',
      other: { clsid: '{6F3A5A7E-9B2C-4D1E-8F0A-2B3C4D5E6F7A}', name: 'MarkdownZip Preview Handler' },
    });
  });

  it('explains why it is not working', async () => {
    expect(await base(fakeRegistry(), { isPortable: true })).toEqual({ state: 'portable' });
    expect(await base(fakeRegistry())).toEqual({ state: 'not-installed' });
    expect(await base(fakeRegistry({ [handlerKey]: { '': '{OTHER}' } }))).toEqual({ state: 'other', handler: '{OTHER}' });
    const registered = fakeRegistry({ [handlerKey]: { '': MDZ_PREVIEW_CLSID }, [serverKey]: { '': 'C:\\gone.dll' } });
    expect(await base(registered)).toEqual({ state: 'broken', reason: 'files' });
  });
});

describe('Windows Search', () => {
  const typeKey = 'HKLM\\Software\\Classes\\.mdz\\PersistentHandler';
  const serverKey = `HKLM\\Software\\Classes\\CLSID\\${MDZ_SEARCH_CLSID}\\InprocServer32`;
  const setting = { key: 'HKLM\\Software\\MDZip\\Studio', name: 'WindowsSearch' };
  const dll = 'C:\\Program Files\\MDZip Studio\\resources\\preview-handler\\mdz_win_search.dll';
  const status = async (entries, overrides = {}) => (await searchFilterStatus({
    reg: fakeRegistry(entries), isPortable: false, fileExists: (file) => file === dll, ...overrides,
  })).state;

  it('says whether it is set up, and by whom', async () => {
    const ours = { [typeKey]: { '': MDZ_SEARCH_HANDLER.toLowerCase() }, [serverKey]: { '': dll } };
    expect(await status(ours)).toBe('installed');
    expect(await status(ours, { fileExists: () => false })).toBe('broken');
    expect(await status(ours, { isPortable: true })).toBe('portable');
    expect(await status({ [serverKey]: { '': dll } })).toBe('off');
    expect(await status({})).toBe('not-installed');
    expect(await status({ ...ours, [typeKey]: { '': '{6F3A5A7E-9B2C-4D1E-8F0A-2B3C4D5E6F7A}' } })).toBe('other');
  });

  it('turns off and on, remembering off, and never touches another program’s filter', async () => {
    const on = fakeRegistry({ [typeKey]: { '': MDZ_SEARCH_HANDLER }, [serverKey]: { '': dll } });
    expect(await searchMachineChanges(on, true)).toEqual([]);
    expect(await searchMachineChanges(on, false)).toEqual([{ key: typeKey, value: null }, { ...setting, value: 'off' }]);
    const off = fakeRegistry({ [serverKey]: { '': dll }, [setting.key]: { WindowsSearch: 'off' } });
    expect(await searchMachineChanges(off, false)).toEqual([]);
    expect(await searchMachineChanges(off, true)).toEqual([{ key: typeKey, value: MDZ_SEARCH_HANDLER }, { ...setting, value: null }]);
    const other = fakeRegistry({ [typeKey]: { '': '{6F3A5A7E-9B2C-4D1E-8F0A-2B3C4D5E6F7A}' }, [serverKey]: { '': dll } });
    expect(await searchMachineChanges(other, false)).toEqual([{ ...setting, value: 'off' }]);
    expect(await searchMachineChanges(other, true)).toEqual([]);
  });

  it('asks for permission only when something changes', async () => {
    const run = vi.fn(async () => ({ code: 1223 }));
    const reg = fakeRegistry({ [typeKey]: { '': MDZ_SEARCH_HANDLER }, [serverKey]: { '': dll } });
    expect(await setSearchForEveryone({ reg, run, tmpdir: os.tmpdir() }, true)).toEqual({ ok: true });
    expect(run).not.toHaveBeenCalled();
    expect(await setSearchForEveryone({ reg, run, tmpdir: os.tmpdir() }, false)).toEqual({ ok: false, error: expect.stringMatching(/administrator/) });
  });
});

describe('helper programs', () => {
  it('reads version numbers from typical --version output', () => {
    expect(parseVersion('pandoc 3.1.9\nFeatures: +server')).toBe('3.1.9');
    expect(parseVersion('typst 0.12.0 (737895d7)')).toBe('0.12.0');
    expect(parseVersion('rsvg-convert version 2.58.0')).toBe('2.58.0');
    expect(parseVersion('11.4.2')).toBe('11.4.2');
    expect(parseVersion('no version here')).toBeNull();
  });

  it('builds an install command per platform, or none', () => {
    const byId = Object.fromEntries(HELPER_PROGRAMS.map((helper) => [helper.id, helper]));
    expect(installCommandFor(byId['pandoc'], 'win32')).toBe('winget install --id JohnMacFarlane.Pandoc --exact --source winget');
    expect(installCommandFor(byId['pandoc'], 'darwin')).toBe('brew install pandoc');
    expect(installCommandFor(byId['pandoc'], 'linux')).toBeNull();
    expect(installCommandFor(byId['rsvg-convert'], 'win32')).toBeNull();
    expect(installCommandFor(byId['mmdc'], 'win32')).toBe('npm install -g @mermaid-js/mermaid-cli');
    expect(installCommandFor(byId['mmdc'], 'darwin')).toBe('npm install -g --prefix ~/.local @mermaid-js/mermaid-cli');
    expect(installCommandFor(byId['markitdown-mdz'], 'win32')).toBe('py -m pip install --user "markitdown-mdzip[all]"');
    expect(installCommandFor(byId['mdz'], 'win32')).toBe('winget install --id MDZip.Cli --exact --source winget');
  });

  it('builds an update command per platform', () => {
    const byId = Object.fromEntries(HELPER_PROGRAMS.map((helper) => [helper.id, helper]));
    expect(upgradeCommandFor(byId['mdz'], 'win32')).toBe('winget upgrade --id MDZip.Cli --exact --source winget');
    expect(upgradeCommandFor(byId['typst'], 'darwin')).toBe('brew upgrade typst');
    expect(upgradeCommandFor(byId['mmdc'], 'linux')).toBe('npm install -g --prefix ~/.local @mermaid-js/mermaid-cli@latest');
    expect(upgradeCommandFor(byId['markitdown-mdz'], 'darwin')).toBe('python3 -m pip install --user --upgrade "markitdown-mdzip[all]"');
    expect(upgradeCommandFor(byId['rsvg-convert'], 'win32')).toBeNull();
  });

  it("reads each publisher's newest version, and gives up quietly", async () => {
    const byId = Object.fromEntries(HELPER_PROGRAMS.map((helper) => [helper.id, helper]));
    const answers = {
      'https://api.github.com/repos/typst/typst/releases/latest': { tag_name: 'v0.15.1' },
      'https://api.github.com/repos/jgm/pandoc/releases/latest': { tag_name: '3.14' },
      'https://registry.npmjs.org/@mermaid-js%2Fmermaid-cli/latest': { version: '12.2.0', scripts: { version: 'node x.js' } },
      'https://pypi.org/pypi/markitdown-mdzip/json': { info: { version: '0.1.0' } },
    };
    const fetchJson = vi.fn(async (url) => {
      if (!(url in answers)) throw new Error('HTTP 403');
      return answers[url];
    });
    expect(await latestVersion(byId['typst'], fetchJson)).toBe('0.15.1');
    expect(await latestVersion(byId['pandoc'], fetchJson)).toBe('3.14');
    expect(await latestVersion(byId['mmdc'], fetchJson)).toBe('12.2.0');
    expect(await latestVersion(byId['markitdown-mdz'], fetchJson)).toBe('0.1.0');
    expect(await latestVersion(byId['mdz'], fetchJson)).toBeNull();
    expect(await latestVersion(byId['rsvg-convert'], fetchJson)).toBeNull();
    expect(latestVersionUrl(byId['rsvg-convert'])).toBeNull();
  });

  it('compares versions as numbers, not text', () => {
    expect(compareVersions('2.0.0', '2.1.0')).toBeLessThan(0);
    expect(compareVersions('3.14', '3.6.4')).toBeGreaterThan(0);
    expect(compareVersions('3.14', '3.14.0')).toBe(0);
  });

  it('checks a program with --version', async () => {
    const helper = HELPER_PROGRAMS[0];
    expect(await helperStatus(helper, async () => ({ code: 0, stdout: 'pandoc 3.14', stderr: '' })))
      .toEqual({ id: 'pandoc', installed: true, version: '3.14', missingReaders: [] });
    expect(await helperStatus(helper, async () => ({ code: 1, stdout: '', stderr: 'not recognized' })))
      .toEqual({ id: 'pandoc', installed: false, version: null, missingReaders: [] });
    expect(await helperStatus(helper, async () => { throw new Error('ENOENT'); }))
      .toEqual({ id: 'pandoc', installed: false, version: null, missingReaders: [] });
  });

  it('knows what installs each program, and checks it is there', async () => {
    const find = (id) => HELPER_PROGRAMS.find((h) => h.id === id);
    expect(requirementFor(find('markitdown-mdz'), 'win32')).toMatchObject({ name: 'Python 3.10 to 3.14', always: true, minVersion: '3.10', belowVersion: '3.15', command: 'py' });
    expect(requirementFor(find('markitdown-mdz'), 'darwin')).toMatchObject({ name: 'Python 3.10 to 3.14', command: 'python3' });
    expect(requirementFor(find('mmdc'), 'win32')).toMatchObject({ minVersion: null, belowVersion: null });
    expect(requirementFor(find('mmdc'), 'linux')).toMatchObject({ name: 'Node.js', always: true, command: 'npm' });
    expect(requirementFor(find('pandoc'), 'win32')).toMatchObject({ name: 'winget', always: false });
    expect(requirementFor(find('pandoc'), 'darwin')).toMatchObject({ name: 'Homebrew' });
    expect(requirementFor(find('mdz'), 'darwin')).toBeNull(); // no package here: a download page
    // Every program with an installer says what installing it costs, except rsvg-convert (Homebrew's libraries vary).
    expect(HELPER_PROGRAMS.filter((h) => !h.size).map((h) => h.id)).toEqual(['rsvg-convert']);

    const calls = [];
    const run = async (command, args) => { calls.push([command, ...args]); return { code: command === 'py' ? 0 : 1, stdout: '', stderr: '' }; };
    expect(await requirementInstalled(find('markitdown-mdz'), 'win32', run)).toBe(true);
    expect(await requirementInstalled(find('mmdc'), 'win32', run)).toBe(false);
    expect(await requirementInstalled(find('mdz'), 'darwin', run)).toBe(true);
    expect(calls).toEqual([['py', '--version'], ['npm', '--version']]);
    expect(await requirementInstalled(find('mmdc'), 'win32', async () => { throw new Error('ENOENT'); })).toBe(false);
  });

  it("doesn't count a Python older or newer than markitdown-mdzip can use", async () => {
    const markitdown = HELPER_PROGRAMS.find((h) => h.id === 'markitdown-mdz');
    const python = (stdout, stderr = '') => async () => ({ code: 0, stdout, stderr });
    expect(await requirementInstalled(markitdown, 'darwin', python('Python 3.9.6\n'))).toBe(false); // a Mac's own
    expect(await requirementInstalled(markitdown, 'darwin', python('Python 3.10.0\n'))).toBe(true);
    expect(await requirementInstalled(markitdown, 'win32', python('Python 3.14.0\r\n'))).toBe(true);
    expect(await requirementInstalled(markitdown, 'win32', python('Python 3.15.0\r\n'))).toBe(false); // MarkItDown: not yet
    expect(await requirementInstalled(markitdown, 'darwin', python('Python 3.15.0rc1\n'))).toBe(false);
    expect(await requirementInstalled(markitdown, 'linux', python('', 'Python 2.7.18\n'))).toBe(false);
    expect(await requirementInstalled(markitdown, 'darwin', python(''))).toBe(true); // no version printed
  });

  // A fake set of installed Pythons: `py` (or python3) runs `usual`; `py -3.x`
  // and `python3.x` run the ones in `others`; `py -0` lists them all.
  const pythons = (usual, others, listing) => async (command, args) => {
    const ok = (version) => ({ code: 0, stdout: `Python ${version}\n`, stderr: '' });
    const missing = { code: 1, stdout: '', stderr: 'not found' };
    if (command === 'py' && args[0] === '-0') return { code: 0, stdout: listing, stderr: '' };
    if (command === 'py' && /^-3\.\d+$/.test(args[0])) return others.includes(`${args[0].slice(1)}.0`) ? ok(`${args[0].slice(1)}.0`) : missing;
    if (command === 'py' || command === 'python3') return usual ? ok(usual) : missing;
    const version = /^python(3\.\d+)$/.exec(command)?.[1];
    return version && others.includes(`${version}.0`) ? ok(`${version}.0`) : missing;
  };

  it('picks a usable Python beside one that is too new or too old', async () => {
    // py runs 3.15; 3.14 is installed too (the Python install manager's list).
    const listing = ' -V:3.15 *        Python 3.15 (64-bit)\n -V:3.14          Python 3.14 (64-bit)\n -V:3.14t         Python 3.14 (64-bit, freethreaded)\n';
    expect(await choosePython('win32', pythons('3.15.0', ['3.15.0', '3.14.0'], listing))).toEqual({ python: 'py -3.14', found: true });
    // The usual one is fine: kept.
    expect(await choosePython('win32', pythons('3.13.1', ['3.13.1'], ' -V:3.13 *\n'))).toEqual({ python: 'py', found: true });
    // Only 3.15: none, and the card shows the usual command.
    expect(await choosePython('win32', pythons('3.15.0', ['3.15.0'], ' -V:3.15 *\n'))).toEqual({ python: 'py', found: false });
    // A Mac: Apple's python3 is 3.9, python.org's 3.13 is python3.13.
    expect(await choosePython('darwin', pythons('3.9.6', ['3.13.0']))).toEqual({ python: 'python3.13', found: true });
    expect(await choosePython('darwin', pythons(null, []))).toEqual({ python: 'python3', found: false });

    const markitdown = HELPER_PROGRAMS.find((h) => h.id === 'markitdown-mdz');
    expect(await requirementInstalled(markitdown, 'win32', pythons('3.15.0', ['3.14.0'], listing))).toBe(true);
    expect(installCommandFor(markitdown, 'win32', { python: 'py -3.14' })).toBe('py -3.14 -m pip install --user "markitdown-mdzip[all]"');
    expect(upgradeCommandFor(markitdown, 'darwin', { python: 'python3.13' })).toBe('python3.13 -m pip install --user --upgrade "markitdown-mdzip[all]"');
    expect(uninstallCommandFor(markitdown, 'win32', { python: 'py -3.14' })).toBe('py -3.14 -m pip uninstall -y markitdown-mdzip');
    // Not pip: no Python in its commands.
    expect(usesPip(HELPER_PROGRAMS.find((h) => h.id === 'mmdc'), 'win32')).toBe(false);
  });

  it("reads the versions py -0 lists, old and new launcher, without free-threaded builds", () => {
    expect(parsePythonList(' -V:3.14 *        C:\\Python314\\python.exe\n -V:3.12          C:\\Python312\\python.exe\n')).toEqual(['3.14', '3.12']);
    expect(parsePythonList(' -3.11-64 *\n -3.10-32\n')).toEqual(['3.11', '3.10']);
    expect(parsePythonList(' -V:PythonCore/3.13\n -V:3.14t\n -V:Astral/CPython3.12\n')).toEqual(['3.13']);
  });

  it('uninstalls with the same tool that installed, without its own question for pip', () => {
    const find = (id) => HELPER_PROGRAMS.find((h) => h.id === id);
    expect(uninstallCommandFor(find('pandoc'), 'win32')).toBe('winget uninstall --id JohnMacFarlane.Pandoc --exact --source winget');
    expect(uninstallCommandFor(find('pandoc'), 'darwin')).toBe('brew uninstall pandoc');
    expect(uninstallCommandFor(find('mmdc'), 'win32')).toBe('npm uninstall -g @mermaid-js/mermaid-cli');
    expect(uninstallCommandFor(find('mmdc'), 'darwin')).toBe('npm uninstall -g --prefix ~/.local @mermaid-js/mermaid-cli');
    expect(uninstallCommandFor(find('markitdown-mdz'), 'win32')).toBe('py -m pip uninstall -y markitdown-mdzip');
    expect(uninstallCommandFor(find('markitdown-mdz'), 'darwin')).toBe('python3 -m pip uninstall -y markitdown-mdzip');
    expect(uninstallCommandFor(find('mdz'), 'darwin')).toBeNull();
    expect(find('mmdc').uninstallNote).toMatch(/puppeteer/);
  });

  it('ends a terminal command by writing its exit code where Studio watches', () => {
    expect(terminalScript('npm uninstall -g x', 'Uninstalling X', 'win32', 'C:/Temp/m.done'))
      .toBe('@title Uninstalling X\r\ncall npm uninstall -g x\r\n@set MDZIP_CODE=%errorlevel%\r\n@>"C:/Temp/m.done" echo %MDZIP_CODE%\r\n'
        + '@if not "%MDZIP_CODE%"=="0" echo.& echo This command stopped with error %MDZIP_CODE%.\r\n');
    expect(terminalScript('brew uninstall pandoc', 'Uninstalling Pandoc', 'darwin', '/tmp/m.done'))
      .toBe("brew uninstall pandoc; echo $? > '/tmp/m.done'");
    expect(parseExitCode('0 \r\n')).toBe(0);
    expect(parseExitCode('3')).toBe(3);
    expect(parseExitCode('')).toBeNull();
  });

  it('reads the readers markitdown-mdz says it is missing', async () => {
    const helper = HELPER_PROGRAMS.find((h) => h.id === 'markitdown-mdz');
    const stdout = 'markitdown-mdz 0.1.1\nMarkItDown 0.1.9\nMissing readers: docx, pptx, xlsx, xls (pip install "markitdown-mdzip[all]" adds them)\n';
    expect(await helperStatus(helper, async () => ({ code: 0, stdout, stderr: '' })))
      .toEqual({ id: 'markitdown-mdz', installed: true, version: '0.1.1', missingReaders: ['docx', 'pptx', 'xlsx', 'xls'] });
    // All there, or 0.1.0, which doesn't say.
    expect(parseMissingReaders('markitdown-mdz 0.1.1\nMarkItDown 0.1.9\n')).toEqual([]);
    expect(parseMissingReaders('markitdown-mdz 0.1.0')).toEqual([]);
  });

  it('builds a fresh PATH so programs installed since Studio started are found', async () => {
    const reg = fakeRegistry({
      'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment': { Path: '%SystemRoot%\\system32;C:\\Program Files\\Pandoc' },
      'HKCU\\Environment': { Path: '%LOCALAPPDATA%\\Microsoft\\WinGet\\Links' },
    });
    const env = { Path: 'C:\\Windows\\system32;C:\\old', SystemRoot: 'C:\\Windows', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' };
    expect(await freshPath({ platform: 'win32', reg, env })).toBe(
      'C:\\Windows\\system32;C:\\Program Files\\Pandoc;C:\\Users\\me\\AppData\\Local\\Microsoft\\WinGet\\Links;C:\\old'
    );
    expect(await freshPath({ platform: 'darwin', reg, env: { PATH: '/usr/bin', HOME: '/Users/me' }, listDir: () => [] }))
      .toBe(['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/Users/me/.local/bin'].join(path.posix.delimiter));
  });

  it("adds the folders pip install --user puts programs in, which aren't on PATH", async () => {
    const reg = fakeRegistry({});
    const folders = {
      'C:\\Users\\me\\AppData\\Roaming\\Python': ['Python39', 'Python314', 'Python313', 'site-packages'],
      '/Users/me/Library/Python': ['3.9', '3.14', '3.13', '.DS_Store'],
    };
    const listDir = (folder) => folders[folder] ?? [];
    expect(await freshPath({ platform: 'win32', reg, env: { Path: 'C:\\old', APPDATA: 'C:\\Users\\me\\AppData\\Roaming' }, listDir })).toBe([
      'C:\\old',
      'C:\\Users\\me\\AppData\\Roaming\\Python\\Python314\\Scripts',
      'C:\\Users\\me\\AppData\\Roaming\\Python\\Python313\\Scripts',
      'C:\\Users\\me\\AppData\\Roaming\\Python\\Python39\\Scripts',
    ].join(';'));
    expect(await freshPath({ platform: 'darwin', reg, env: { PATH: '/usr/bin', HOME: '/Users/me' }, listDir }))
      .toBe(['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/Users/me/.local/bin',
        '/Users/me/Library/Python/3.14/bin', '/Users/me/Library/Python/3.13/bin', '/Users/me/Library/Python/3.9/bin'].join(':'));
    expect(await freshPath({ platform: 'linux', reg, env: { PATH: '/usr/bin', HOME: '/home/me' }, listDir }))
      .toBe('/usr/bin:/home/me/.local/bin');
  });
});

describe('installing Studio from the portable version', () => {
  const places = { programFiles: 'C:/Program Files', localAppData: 'C:/Users/me/AppData/Local' };
  const paths = studioInstallPaths(places);
  const runWith = (present) => vi.fn(async (command) => {
    if (!present.includes(command)) throw new Error('not found');
    return { code: 0, stdout: '1.0', stderr: '' };
  });

  it('finds an installed Studio for all users or for one, without asking package managers', async () => {
    expect(paths.machine).toBe(path.join('C:/Program Files', 'MDZip Studio', 'MDZip Studio.exe'));
    expect(paths.user).toBe(path.join('C:/Users/me/AppData/Local', 'Programs', 'MDZip Studio', 'MDZip Studio.exe'));
    const run = runWith(['winget']);
    expect(await studioInstallStatus({ ...places, run, fileExists: (file) => file === paths.machine }))
      .toEqual({ installed: 'machine', via: null, command: null });
    expect(await studioInstallStatus({ ...places, run, fileExists: (file) => file === paths.user }))
      .toEqual({ installed: 'user', via: null, command: null });
    expect(run).not.toHaveBeenCalled();
  });

  it('installs with winget first, then Chocolatey, else neither', async () => {
    const none = () => false;
    expect(await studioInstallStatus({ ...places, run: runWith(['winget', 'choco']), fileExists: none }))
      .toEqual({ installed: null, via: 'winget', command: STUDIO_PACKAGES.winget.shown });
    expect(await studioInstallStatus({ ...places, run: runWith(['choco']), fileExists: none }))
      .toEqual({ installed: null, via: 'choco', command: 'choco install mdzip-studio -y' });
    expect(await studioInstallStatus({ ...places, run: runWith([]), fileExists: none }))
      .toEqual({ installed: null, via: null, command: null });
  });

  it('installs for all users: winget with machine scope, Chocolatey as administrator', () => {
    expect(STUDIO_PACKAGES.winget.run).toBe('winget install --id MDZip.Studio --exact --source winget --scope machine');
    expect(STUDIO_PACKAGES.choco.run).toMatch(/Start-Process choco -ArgumentList 'install mdzip-studio -y' -Verb RunAs -Wait -PassThru/);
  });
});

describe('installing helpers without winget (Windows)', () => {
  const byId = Object.fromEntries(HELPER_PROGRAMS.map((helper) => [helper.id, helper]));
  const env = {
    LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local',
    ProgramData: 'C:\\ProgramData',
    SCOOP: 'D:\\tools\\scoop',
  };
  const usableOnly = (kinds) => vi.fn(async (kind) => kinds.includes(kind));

  it('builds Scoop, Chocolatey and install-script commands', () => {
    const pandoc = byId['pandoc'];
    expect(installCommandFor(pandoc, 'win32', { via: 'scoop' })).toBe('scoop install pandoc');
    expect(upgradeCommandFor(pandoc, 'win32', { via: 'scoop' })).toBe('scoop update pandoc');
    expect(uninstallCommandFor(pandoc, 'win32', { via: 'scoop' })).toBe('scoop uninstall pandoc');
    expect(installCommandFor(byId['typst'], 'win32', { via: 'choco' })).toBe('choco install typst -y');
    expect(upgradeCommandFor(byId['typst'], 'win32', { via: 'choco' })).toBe('choco upgrade typst -y');
    expect(uninstallCommandFor(byId['typst'], 'win32', { via: 'choco' })).toBe('choco uninstall typst -y');
    const mdz = byId['mdz'];
    expect(installCommandFor(mdz, 'win32', { via: 'script' })).toBe(INSTALL_SCRIPTS['mdz-cli'].install);
    expect(upgradeCommandFor(mdz, 'win32', { via: 'script' })).toBe(INSTALL_SCRIPTS['mdz-cli'].install);
    expect(uninstallCommandFor(mdz, 'win32', { via: 'script' })).toBe(INSTALL_SCRIPTS['mdz-cli'].uninstall);
    // A batch file would expand a %: the scripts use $env: instead.
    expect(Object.values(INSTALL_SCRIPTS).flatMap((script) => Object.values(script)).join('')).not.toContain('%');
    // Without `via`, the first: winget, as before.
    expect(installCommandFor(pandoc, 'win32')).toBe('winget install --id JohnMacFarlane.Pandoc --exact --source winget');
  });

  it('runs Chocolatey as administrator, everything else as it is', () => {
    expect(terminalCommand('choco install pandoc -y'))
      .toBe(`powershell -NoProfile -Command "exit (Start-Process choco -ArgumentList 'install pandoc -y' -Verb RunAs -Wait -PassThru).ExitCode"`);
    expect(terminalCommand('scoop install pandoc')).toBe('scoop install pandoc');
  });

  it('names the package managers a card could use', () => {
    expect(requirementNames(['winget', 'scoop', 'choco'])).toBe('winget, Scoop or Chocolatey');
    expect(requirementNames(['winget', 'script'])).toBe('winget');
  });

  it('installs with the first package manager that works: winget, Scoop, then Chocolatey', async () => {
    const pandoc = byId['pandoc'];
    const plan = (kinds) => chooseInstall(pandoc, 'win32', { usable: usableOnly(kinds), locate: async () => null, env });
    expect(await plan(['winget', 'scoop', 'choco'])).toEqual({ via: 'winget', options: ['winget', 'scoop', 'choco'] });
    expect((await plan(['scoop', 'choco'])).via).toBe('scoop');
    expect((await plan(['choco'])).via).toBe('choco');
    expect((await plan([])).via).toBeNull();
    // mdz falls back to its install script, which needs nothing.
    expect((await chooseInstall(byId['mdz'], 'win32', { usable: usableOnly(['script']), locate: async () => null, env })).via).toBe('script');
    // One way to install: that one, without asking (the card says what it needs).
    const usable = vi.fn();
    expect(await chooseInstall(byId['mmdc'], 'win32', { usable, locate: async () => null, env })).toEqual({ via: 'npm', options: ['npm'] });
    expect(usable).not.toHaveBeenCalled();
  });

  it('tries the package manager last picked from an Install menu first', async () => {
    const pandoc = byId['pandoc'];
    const plan = (preferred, kinds = ['winget', 'scoop', 'choco']) => chooseInstall(pandoc, 'win32', { usable: usableOnly(kinds), locate: async () => null, env, preferred });
    expect((await plan('choco')).via).toBe('choco');
    // Not usable here, or not a way this program installs: the usual order.
    expect((await plan('choco', ['winget', 'scoop'])).via).toBe('winget');
    expect((await chooseInstall(byId['mdz'], 'win32', { usable: usableOnly(['winget', 'script']), locate: async () => null, env, preferred: 'scoop' })).via).toBe('winget');
    // Installed: still what installed it.
    expect((await chooseInstall(pandoc, 'win32', {
      installed: true, usable: usableOnly(['winget', 'scoop', 'choco']), locate: async () => 'C:\\Users\\me\\scoop\\shims\\pandoc.exe', env, preferred: 'choco',
    })).via).toBe('scoop');
  });

  it('lists every way to install for the Install menu', async () => {
    const present = async (kind) => kind !== 'choco';
    const usable = async (kind) => kind === 'scoop';
    expect(await installChoices(byId['pandoc'], 'win32', { present, usable })).toEqual([
      { kind: 'winget', name: 'winget', present: true, usable: false },
      { kind: 'scoop', name: 'Scoop', present: true, usable: true },
      { kind: 'choco', name: 'Chocolatey', present: false, usable: false },
    ]);
    expect((await installChoices(byId['mdz'], 'win32', { present, usable })).map((choice) => choice.name)).toEqual(['winget', 'the install script']);
    // One way: nothing to choose.
    expect(await installChoices(byId['mmdc'], 'win32', { present, usable })).toEqual([]);
  });

  it('installs Scoop first, then the program with it, for a program Scoop has', () => {
    expect(scoopBootstrapCommandFor(byId['pandoc'], 'win32')).toBe(
      'powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://get.scoop.sh | iex; '
      + "& (Join-Path $(if ($env:SCOOP) { $env:SCOOP } else { Join-Path $env:USERPROFILE 'scoop' }) 'shims\\scoop.cmd') install pandoc\"",
    );
    // No % for the batch file to expand.
    expect(scoopBootstrapCommandFor(byId['typst'], 'win32')).not.toContain('%');
    expect(scoopBootstrapCommandFor(byId['mdz'], 'win32')).toBeNull();
    expect(scoopBootstrapCommandFor(byId['pandoc'], 'darwin')).toBeNull();
  });

  it('counts winget as present when it runs, even if its source does not answer', async () => {
    const run = vi.fn(async (file, args) => (args[0] === '--version' ? { code: 0, stdout: 'v1.29' } : { code: 0, stdout: '' }));
    expect(await packageManagerPresent('winget', { run })).toBe(true);
    expect(await packageManagerUsable('winget', { run, reg: fakeRegistry() })).toBe(false);
    expect(await packageManagerPresent('scoop', { run: async () => { throw new Error('not found'); } })).toBe(false);
    expect(await packageManagerPresent('script', { run })).toBe(true);
  });

  it('updates and removes a program with what installed it, and never installs it twice', async () => {
    const pandoc = byId['pandoc'];
    const plan = (file, kinds = ['winget', 'scoop', 'choco']) => chooseInstall(pandoc, 'win32', {
      installed: true, usable: usableOnly(kinds), locate: async () => file, env,
    });
    expect((await plan('D:\\tools\\scoop\\shims\\pandoc.exe')).via).toBe('scoop');
    expect((await plan('C:\\ProgramData\\chocolatey\\bin\\pandoc.exe')).via).toBe('choco');
    // winget's, or an installer's: winget when it works, else nothing (not a second copy from Scoop).
    expect((await plan('C:\\Users\\me\\AppData\\Local\\Pandoc\\pandoc.exe')).via).toBe('winget');
    expect((await plan('C:\\Users\\me\\AppData\\Local\\Pandoc\\pandoc.exe', ['scoop'])).via).toBeNull();
    expect((await chooseInstall(byId['mdz'], 'win32', {
      installed: true, usable: usableOnly([]), locate: async () => 'C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps\\mdz.cmd', env,
    })).via).toBe('script');
  });

  it('credits winget only with what winget lists as its own', async () => {
    const pandoc = byId['pandoc'];
    const plan = (listed) => chooseInstall(pandoc, 'win32', {
      installed: true, usable: usableOnly(['winget', 'scoop']), locate: async () => 'C:\\Program Files\\Pandoc\\pandoc.exe', env, listed,
    });
    expect((await plan(async () => true)).via).toBe('winget');
    expect((await plan(async () => false)).via).toBeNull();
  });

  it('asks winget whether it lists a program', async () => {
    const run = vi.fn(async () => ({ code: 0, stdout: 'Name    Id                     Version\nPandoc  JohnMacFarlane.Pandoc  3.14\n' }));
    expect(await wingetListed(run, 'JohnMacFarlane.Pandoc')).toBe(true);
    expect(run.mock.calls[0][1]).toEqual(expect.arrayContaining(['list', '--id', 'JohnMacFarlane.Pandoc', '--exact']));
    expect(await wingetListed(async () => ({ code: -1978335212, stdout: 'No installed package found' }), 'JohnMacFarlane.Pandoc')).toBe(false);
    expect(await wingetListed(async () => { throw new Error('no winget'); }, 'JohnMacFarlane.Pandoc')).toBe(false);
  });

  it('tells where a program came from by its folder', () => {
    expect(installSourceFromPath('C:\\Users\\me\\scoop\\shims\\typst.exe', {})).toBe('scoop');
    expect(installSourceFromPath('C:\\ProgramData\\chocolatey\\bin\\typst.exe', env)).toBe('choco');
    expect(installSourceFromPath('E:\\choco\\bin\\typst.exe', { ChocolateyInstall: 'E:\\choco' })).toBe('choco');
    expect(installSourceFromPath('C:\\Users\\me\\AppData\\Local\\Microsoft\\WinGet\\Links\\typst.exe', env)).toBeNull();
    expect(installSourceFromPath(null, env)).toBeNull();
  });

  it('finds a program with where, or null', async () => {
    const run = vi.fn(async () => ({ code: 0, stdout: 'C:\\a\\pandoc.exe\r\nC:\\b\\pandoc.exe\r\n' }));
    expect(await whereIs(run, 'pandoc')).toBe('C:\\a\\pandoc.exe');
    expect(run).toHaveBeenCalledWith('where', ['pandoc']);
    expect(await whereIs(async () => ({ code: 1, stdout: '' }), 'pandoc')).toBeNull();
  });

  it('does not count winget when its source does not answer', async () => {
    const working = 'Name        winget\r\nType        Microsoft.PreIndexed.Package\r\nArgument    https://cdn.winget.microsoft.com/cache\r\n';
    const wingetRun = (sourceList) => vi.fn(async (file, args) => (args[0] === '--version' ? { code: 0, stdout: 'v1.29.380' } : sourceList));
    const ok = wingetRun({ code: 0, stdout: working });
    expect(await packageManagerUsable('winget', { run: ok, reg: fakeRegistry() })).toBe(true);
    expect(ok).toHaveBeenCalledWith('winget', ['source', 'list', '--name', 'winget']);
    // Removed or blocked source: an error code.
    expect(await packageManagerUsable('winget', { run: wingetRun({ code: -1978335214, stdout: 'Did not find a source named: winget' }), reg: fakeRegistry() })).toBe(false);
    // Answers with nothing (seen on a managed PC whose installs did nothing).
    expect(await packageManagerUsable('winget', { run: wingetRun({ code: 0, stdout: '' }), reg: fakeRegistry() })).toBe(false);
  });

  it('does not count winget when Group Policy turns it off', async () => {
    const key = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\AppInstaller';
    const run = vi.fn(async () => ({ code: 0, stdout: 'v1.12\r\nType        Microsoft.PreIndexed.Package\r\n', stderr: '' }));
    expect(await wingetOffByPolicy(fakeRegistry())).toBe(false);
    expect(await packageManagerUsable('winget', { run, reg: fakeRegistry() })).toBe(true);
    for (const name of ['EnableAppInstaller', 'EnableWindowsPackageManagerCommandLineInterfaces', 'EnableDefaultSource']) {
      const reg = fakeRegistry({ [key]: { [name]: '0x0' } });
      expect(await packageManagerUsable('winget', { run, reg })).toBe(false);
    }
    expect(await packageManagerUsable('winget', { run, reg: fakeRegistry({ [key]: { EnableAppInstaller: '0x1' } }) })).toBe(true);
    // Not there, or not answering.
    expect(await packageManagerUsable('scoop', { run: async () => { throw new Error('not found'); }, reg: fakeRegistry() })).toBe(false);
    expect(await packageManagerUsable('choco', { run: async () => ({ code: 1 }), reg: fakeRegistry() })).toBe(false);
    expect(await packageManagerUsable('script', { run, reg: fakeRegistry() })).toBe(true);
  });
});

describe('linuxPreviewStatus', () => {
  const ubuntu = 'NAME="Ubuntu"\nID=ubuntu\nID_LIKE=debian\n';
  const fedora = 'NAME="Fedora Linux"\nID=fedora\n';
  const mint = 'NAME="Linux Mint"\nID=linuxmint\nID_LIKE="ubuntu debian"\n';
  const plugin = '/usr/lib/sushi/plugins-1/mdzip-preview.js';
  const sushi = '/usr/libexec/org.gnome.NautilusPreviewer';
  const viewer = '/usr/share/nemo-preview/js/viewers/mdzip.js';
  const nemoPreview = '/usr/bin/nemo-preview';
  const sushi50 = ['/usr/lib/sushi/plugins-1/mdzip-preview/sushi50.js', '/usr/lib/sushi/plugins-1/mdzip-preview/sushi50-loader.js'];
  const userViewer = path.join('/home/k/.local/share', 'sushi', 'viewers', 'mdzip.js');
  const status = ({ desktop = 'ubuntu:GNOME', osRelease = ubuntu, files = [], versions = {} } = {}) => linuxPreviewStatus({
    desktop,
    osRelease,
    userDataDir: '/home/k/.local/share',
    fileExists: (file) => files.includes(file),
    run: async (file) => (versions[file] ? { code: 0, stdout: versions[file] } : { code: 1, stdout: '' }),
  });

  it('tells the desktops apart', () => {
    expect(linuxDesktop('ubuntu:GNOME')).toBe('gnome');
    expect(linuxDesktop('GNOME')).toBe('gnome');
    expect(linuxDesktop('X-Cinnamon')).toBe('cinnamon');
    expect(linuxDesktop('KDE')).toBe('kde');
    expect(linuxDesktop('XFCE')).toBe('other');
    expect(linuxDesktop(undefined)).toBe('other');
  });

  it('is on with the plugin and Sushi 51 or later', async () => {
    expect(await status({ osRelease: fedora, files: [plugin, sushi], versions: { rpm: '51.1' } }))
      .toEqual({ state: 'on', desktop: 'gnome', previewer: 'sushi', version: '51.1' });
  });

  it('gives the install command when Sushi is missing', async () => {
    expect(await status({ files: [plugin] })).toMatchObject({ state: 'previewer-missing', command: 'sudo apt install gnome-sushi' });
    expect(await status({ osRelease: fedora, files: [plugin] })).toMatchObject({ state: 'previewer-missing', command: 'sudo dnf install sushi' });
    expect(await status({ osRelease: 'ID=arch\n', files: [plugin] })).toMatchObject({ state: 'previewer-missing', command: null });
  });

  it('says when Sushi is too old, from the package version', async () => {
    expect(await status({ files: [plugin, sushi], versions: { 'dpkg-query': '46.0-3' } }))
      .toEqual({ state: 'previewer-old', desktop: 'gnome', previewer: 'sushi', version: '46.0', needs: '51' });
    expect(await status({ files: [plugin, sushi], versions: { 'dpkg-query': '1:52.0-1' } })).toMatchObject({ state: 'on', version: '52.0' });
  });

  it('offers the update when the package manager has Sushi 51 or later', async () => {
    const aptPolicy = (candidate) => `gnome-sushi:\n  Installed: 50.0-0ubuntu0.1\n  Candidate: ${candidate}\n  Version table:\n`;
    expect(await status({ files: [plugin, sushi], versions: { 'dpkg-query': '50.0-0ubuntu0.1', 'apt-cache': aptPolicy('51.1-1ubuntu1') } }))
      .toEqual({ state: 'previewer-old', desktop: 'gnome', previewer: 'sushi', version: '50.0', needs: '51', available: '51.1', command: 'sudo apt install --only-upgrade gnome-sushi' });
    expect(await status({ files: [plugin, sushi], versions: { 'dpkg-query': '50.0-0ubuntu0.1', 'apt-cache': aptPolicy('50.0-0ubuntu0.1') } }))
      .not.toHaveProperty('command');
    expect(await status({ osRelease: fedora, files: [plugin, sushi], versions: { rpm: '50.1', dnf: '51.2\n' } }))
      .toMatchObject({ state: 'previewer-old', available: '51.2', command: 'sudo dnf upgrade sushi' });
  });

  it('with Sushi 50 and the packages\' viewer, is off until turned on for this user', async () => {
    const old = { 'dpkg-query': '50.0-0ubuntu0.1', 'apt-cache': 'gnome-sushi:\n  Candidate: 50.0-0ubuntu0.1\n' };
    expect(await status({ files: [plugin, sushi, ...sushi50], versions: old }))
      .toEqual({ state: 'off', desktop: 'gnome', previewer: 'sushi', version: '50.0' });
    expect(await status({ files: [plugin, sushi, ...sushi50, userViewer], versions: old }))
      .toEqual({ state: 'on', desktop: 'gnome', previewer: 'sushi', version: '50.0', perUser: true });
    expect(await status({ files: [plugin, sushi, ...sushi50], versions: { ...old, 'apt-cache': 'Candidate: 51.1-1\n' } }))
      .toMatchObject({ state: 'off', available: '51.1', command: 'sudo apt install --only-upgrade gnome-sushi' });
  });

  it('turns the Sushi 50 preview on and off by copying the loader', async () => {
    const fsp = { mkdir: vi.fn().mockResolvedValue(), copyFile: vi.fn().mockResolvedValue(), rm: vi.fn().mockResolvedValue() };
    await setSushi50Preview({ userDataDir: '/home/k/.local/share', fsp }, true);
    expect(fsp.mkdir).toHaveBeenCalledWith(path.dirname(userViewer), { recursive: true });
    expect(fsp.copyFile).toHaveBeenCalledWith(sushi50[1], userViewer);
    await setSushi50Preview({ userDataDir: '/home/k/.local/share', fsp }, false);
    expect(fsp.rm).toHaveBeenCalledWith(userViewer, { force: true });
  });

  it('is on when Sushi\'s version can\'t be found', async () => {
    expect(await status({ files: [plugin, sushi] })).toMatchObject({ state: 'on', version: null });
  });

  it('is off without the plugin (the AppImage)', async () => {
    expect(await status({ files: [sushi] })).toEqual({ state: 'not-installed', desktop: 'gnome' });
  });

  it('handles Nemo on Linux Mint', async () => {
    expect(await status({ desktop: 'X-Cinnamon', osRelease: mint, files: [viewer, nemoPreview] }))
      .toEqual({ state: 'on', desktop: 'cinnamon', previewer: 'nemo-preview' });
    expect(await status({ desktop: 'X-Cinnamon', osRelease: mint, files: [viewer] }))
      .toMatchObject({ state: 'previewer-missing', command: 'sudo apt install nemo-preview' });
    expect(await status({ desktop: 'X-Cinnamon', osRelease: 'ID=debian\n', files: [viewer] }))
      .toEqual({ state: 'unsupported', desktop: 'cinnamon' });
    expect(await status({ desktop: 'X-Cinnamon', osRelease: mint })).toEqual({ state: 'not-installed', desktop: 'cinnamon' });
  });

  it('has no preview on other desktops', async () => {
    expect(await status({ desktop: 'KDE', files: [plugin, sushi] })).toEqual({ state: 'unsupported', desktop: 'kde', name: 'KDE' });
  });
});

