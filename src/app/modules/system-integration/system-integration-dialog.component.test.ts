import { SimpleChange } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SystemIntegrationDialogComponent, SystemIntegrationStatus, helperFacts, installMenuItems, readerNames } from './system-integration-dialog.component';

const helpers: SystemIntegrationStatus['helpers'] = [
  { id: 'pandoc', name: 'Pandoc', purpose: 'Converts.', url: 'https://pandoc.org', installCommand: 'winget install --id JohnMacFarlane.Pandoc --exact --source winget', installed: true, version: '3.14' },
  { id: 'typst', name: 'Typst', purpose: 'Typesets.', url: 'https://typst.app', installCommand: 'winget install --id Typst.Typst --exact --source winget', installed: false, version: null },
];

function windowsStatus(overrides: Partial<SystemIntegrationStatus> = {}): SystemIntegrationStatus {
  return {
    platform: 'win32',
    portable: false,
    markdownDefault: { state: 'not-default' },
    previewHandler: { state: 'installed' },
    search: { state: 'installed' },
    outlook: { state: 'blocked', version: '16.0', managed: false },
    helpers,
    ...overrides,
  };
}

// The main process's side, answering from a status that a test can change:
// the cards at once, then each card's check.
function fakeBridge(initial: SystemIntegrationStatus) {
  let status = initial;
  const getCards = vi.fn(async () => ({
    platform: status.platform,
    portable: status.portable,
    windows: status.platform === 'win32' ? [...(status.portable ? ['studio'] : []), 'markdown', 'preview', 'search', 'outlook'] : [],
    helpers: status.helpers.map(({ installed: _installed, version: _version, missingReaders: _missing, requirementMissing: _requirement, ...card }) => card),
  }));
  const check = vi.fn(async (id: string) => {
    if (id === 'markdown') return status.markdownDefault;
    if (id === 'preview') return status.previewHandler;
    if (id === 'search') return status.search;
    if (id === 'outlook') return status.outlook;
    if (id === 'studio') return status.studio;
    const helper = status.helpers.find((candidate) => candidate.id === id)!;
    return {
      installed: helper.installed,
      version: helper.version,
      missingReaders: helper.missingReaders,
      requirementMissing: helper.requirementMissing,
      // With several ways to install (Windows), the check says which applies here.
      ...(helper.requiresOneOf !== undefined
        ? { requires: helper.requires, requiresOneOf: helper.requiresOneOf, installCommand: helper.installCommand }
        : {}),
      ...(helper.installChoices ? { installVia: helper.installVia, installChoices: helper.installChoices } : {}),
      ...(helper.installedWith !== undefined ? { installedWith: helper.installedWith } : {}),
    };
  });
  return { getCards, check, setStatus: (next: SystemIntegrationStatus) => { status = next; } };
}

async function open(status: SystemIntegrationStatus, action = vi.fn().mockResolvedValue({ ok: true })) {
  const bridge = fakeBridge(status);
  vi.stubGlobal('mdzipStudio', {
    getSystemIntegrationCards: bridge.getCards,
    checkSystemIntegration: bridge.check,
    runSystemIntegrationAction: action,
  });
  const dialog = new SystemIntegrationDialogComponent();
  dialog.visible = true;
  dialog.ngOnChanges({ visible: new SimpleChange(false, true, true) });
  await vi.waitFor(() => expect(dialog.loading()).toBe(false));
  return { dialog, getCards: bridge.getCards, setStatus: bridge.setStatus, action };
}

describe('SystemIntegrationDialogComponent', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('checks again when the window gets the focus back, but not after opening a web page', async () => {
    const { dialog, getCards } = await open(windowsStatus());
    window.dispatchEvent(new Event('focus'));
    await vi.waitFor(() => expect(getCards).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(dialog.loading()).toBe(false));
    await dialog.openPage('pandoc');
    window.dispatchEvent(new Event('focus'));
    expect(getCards).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event('focus'));
    await vi.waitFor(() => expect(getCards).toHaveBeenCalledTimes(3));
    dialog.ngOnDestroy();
  });

  it('checks the computer when opened and lists the Windows rows', async () => {
    const { dialog, getCards } = await open(windowsStatus());
    expect(getCards).toHaveBeenCalledOnce();
    expect(dialog.windowsRows().map((row) => [row.id, row.status])).toEqual([
      ['markdown', 'Another app opens .md files'],
      ['preview', 'On'],
      ['search', 'On'],
      ['outlook', 'Blocked'],
    ]);
  });

  it("on Windows 11, sends the .md choice to Studio's page in Settings and re-checks on return", async () => {
    const { dialog, setStatus } = await open(windowsStatus({ markdownDefault: { state: 'not-default', via: 'settings' } }));
    const row = dialog.windowsRows().find((entry) => entry.id === 'markdown')!;
    expect(row.action?.label).toBe('Open Settings…');
    expect(row.detail).toMatch(/click \.md, then choose MDZip Studio/);

    setStatus(windowsStatus({ markdownDefault: { state: 'default', via: 'settings' } }));
    window.dispatchEvent(new Event('focus'));
    await vi.waitFor(() => expect(dialog.windowsRows()[0].status).toBe('MDZip Studio opens .md files'));
    dialog.ngOnDestroy();
  });

  it('names the app that opens .md files, and says who opens .mdz', async () => {
    const row = async (markdownDefault: SystemIntegrationStatus['markdownDefault']) => {
      const { dialog } = await open(windowsStatus({ markdownDefault }));
      const { status, tone, detail } = dialog.windowsRows()[0];
      dialog.ngOnDestroy();
      return { status, tone, detail };
    };
    const studio = { name: 'MDZip Studio' };
    const other = await row({ state: 'not-default', via: 'settings', opener: { name: 'Notepad' }, mdzOpener: studio });
    expect(other.status).toBe('Notepad opens .md files');
    expect(other.detail).toMatch(/\.mdz files already open in MDZip Studio\.$/);

    const none = await row({ state: 'not-default', via: 'settings', opener: { name: null }, mdzOpener: { name: 'SoloMD' } });
    expect(none.status).toBe('No app chosen for .md files');
    expect(none.detail).toMatch(/\.mdz files open in SoloMD\.$/);

    // Windows didn't say.
    const unknown = await row({ state: 'not-default', via: 'dialog', opener: null, mdzOpener: null });
    expect(unknown).toMatchObject({ status: 'Another app opens .md files', detail: 'Windows asks you to confirm the choice.' });

    // Studio opens them, though nobody chose it.
    expect(await row({ state: 'not-default', opener: studio })).toMatchObject({ status: 'MDZip Studio opens .md files', tone: 'good' });
  });

  it('points a current-user install to the installer instead of Settings for .md', async () => {
    const { dialog, action } = await open(windowsStatus({ markdownDefault: { state: 'unregistered', via: 'settings' } }));
    const row = dialog.windowsRows().find((entry) => entry.id === 'markdown')!;
    expect(row.status).toBe('Needs an all-users install');
    expect(row.action?.label).toBe('Get the Installer');
    row.action!.run();
    await vi.waitFor(() => expect(action).toHaveBeenCalledWith({ action: 'open-page', id: 'studio' }));
  });

  it("asks for each card's section of the help page", async () => {
    const { dialog } = await open(windowsStatus());
    const asked: (string | null)[] = [];
    dialog.learnMore.subscribe((anchor) => asked.push(anchor));
    for (const id of ['markdown', 'preview', 'outlook', 'helpers', 'pandoc', 'mmdc', 'mdz']) dialog.showHelp(id);
    expect(asked).toEqual([
      'opening-md-files', 'explorer-previews', 'outlook-attachments', 'helper-programs', 'pandoc', 'mermaid-cli', 'mdz-command-line',
    ]);
  });

  it('offers to install Studio first in the portable version, and not otherwise', async () => {
    const portable = (studio: SystemIntegrationStatus['studio']) => windowsStatus({
      portable: true, markdownDefault: { state: 'unsupported' }, previewHandler: { state: 'portable' }, studio,
    });
    const winget = 'winget install --id MDZip.Studio --exact --source winget --scope machine';
    const { dialog, action } = await open(portable({ installed: null, via: 'winget', command: winget }));
    const rows = dialog.windowsRows();
    expect(rows.map((row) => row.id)).toEqual(['studio', 'markdown', 'preview', 'search', 'outlook']);
    expect(rows[0]).toMatchObject({ title: 'Install MDZip Studio', status: 'This is the portable version', command: winget });
    expect(rows[0].detail).toMatch(/install a new version when you choose to.*with winget/);
    expect(rows[0].action?.label).toBe('Install');
    expect(rows[0].more?.label).toBe('Get the Installer');
    rows[0].action!.run();
    await vi.waitFor(() => expect(action).toHaveBeenCalledWith({ action: 'install-studio', id: undefined }));
    await vi.waitFor(() => expect(dialog.installStarted()).toBe(true));
    rows[0].more!.run();
    await vi.waitFor(() => expect(action).toHaveBeenCalledWith({ action: 'open-page', id: 'studio' }));

    dialog.onFinished({ action: 'install-studio', id: 'studio', code: 0 });
    expect(dialog.finished()).toEqual({ ok: true, text: 'MDZip Studio was installed.' });

    const asked: (string | null)[] = [];
    dialog.learnMore.subscribe((anchor) => asked.push(anchor));
    dialog.showHelp('studio');
    expect(asked).toEqual(['installing-mdzip-studio']);

    const choco = await open(portable({ installed: null, via: 'choco', command: 'choco install mdzip-studio -y' }));
    expect(choco.dialog.windowsRows()[0].detail).toMatch(/with Chocolatey/);

    const neither = await open(portable({ installed: null, via: null, command: null }));
    const row = neither.dialog.windowsRows()[0];
    expect(row.action?.label).toBe('Get the Installer');
    expect(row.more).toBeUndefined();
    expect(row.command).toBeUndefined();

    const both = await open(portable({ installed: 'machine', via: null, command: null }));
    const installedRow = both.dialog.windowsRows()[0];
    expect(installedRow).toMatchObject({ title: 'Installed version', tone: 'good', status: 'Installed for all users' });
    expect(installedRow.action?.label).toBe('Open Installed Version');
    installedRow.action!.run();
    await vi.waitFor(() => expect(both.action).toHaveBeenCalledWith({ action: 'open-studio', id: undefined }));

    const installed = await open(windowsStatus());
    expect(installed.dialog.windowsRows().some((row) => row.id === 'studio')).toBe(false);
  });

  it('has no Windows rows elsewhere, only helper programs', async () => {
    const { dialog } = await open(windowsStatus({ platform: 'darwin', markdownDefault: null, previewHandler: null, outlook: null }));
    expect(dialog.windowsRows()).toEqual([]);
    expect(dialog.status()?.helpers).toHaveLength(2);
  });

  it('allows .mdz in Outlook, re-checks, and asks for an Outlook restart', async () => {
    const { dialog, setStatus, action } = await open(windowsStatus());
    setStatus(windowsStatus({ outlook: { state: 'allowed', version: '16.0', managed: false } }));
    dialog.windowsRows().find((row) => row.id === 'outlook')!.action!.run();
    await vi.waitFor(() => expect(dialog.windowsRows().find((row) => row.id === 'outlook')?.status).toBe('Allowed'));
    expect(action).toHaveBeenCalledWith({ action: 'outlook-allow', id: undefined });
    expect(dialog.outlookChanged()).toBe(true);
    expect(dialog.windowsRows().find((row) => row.id === 'outlook')?.action?.label).toBe('Block Again');
  });

  it('turns Explorer previews off for everyone, says what shows instead, and back on', async () => {
    const { dialog, setStatus, action } = await open(windowsStatus());
    const preview = () => dialog.windowsRows().find((row) => row.id === 'preview')!;
    expect(preview().action?.label).toBe('Turn Off…');
    expect(preview().detail).toMatch(/shows a thumbnail\. Turning it off turns off both, applies to everyone who uses this computer/);

    setStatus(windowsStatus({
      previewHandler: { state: 'off', other: { clsid: '{6F3A5A7E-9B2C-4D1E-8F0A-2B3C4D5E6F7A}', name: 'MarkdownZip Preview Handler' } },
    }));
    preview().action!.run();
    await vi.waitFor(() => expect(preview().status).toBe('Off'));
    expect(action).toHaveBeenCalledWith({ action: 'preview-off', id: undefined });
    expect(preview().detail).toMatch(/^File Explorer shows “MarkdownZip Preview Handler” for \.mdz files instead\. Turning it on or off applies to everyone who uses this computer/);
    expect(dialog.previewChanged()).toBe(true);

    setStatus(windowsStatus());
    expect(preview().action?.label).toBe('Turn On…');
    preview().action!.run();
    await vi.waitFor(() => expect(preview().status).toBe('On'));
    expect(action).toHaveBeenCalledWith({ action: 'preview-on', id: undefined });
  });

  it('turns Windows Search off and on, and leaves another program’s filter alone', async () => {
    const { dialog, setStatus, action } = await open(windowsStatus());
    const search = () => dialog.windowsRows().find((row) => row.id === 'search')!;
    expect(search().detail).toMatch(/keeps those words in its index on this computer/);
    setStatus(windowsStatus({ search: { state: 'off' } }));
    search().action!.run();
    await vi.waitFor(() => expect(search().status).toBe('Off'));
    expect(action).toHaveBeenCalledWith({ action: 'search-off', id: undefined });
    setStatus(windowsStatus({ search: { state: 'other' } }));
    search().action!.run();
    await vi.waitFor(() => expect(search().status).toBe('Set up by another program'));
    expect(action).toHaveBeenCalledWith({ action: 'search-on', id: undefined });
    expect(search().action).toBeUndefined();
  });

  it('offers no Outlook button when the organization manages it', async () => {
    const { dialog } = await open(windowsStatus({ outlook: { state: 'managed', version: '16.0', managed: true } }));
    const row = dialog.windowsRows().find((entry) => entry.id === 'outlook')!;
    expect(row.status).toBe('Blocked by your organization');
    expect(row.action).toBeUndefined();
  });

  it('points to the installer when Explorer previews are missing or broken', async () => {
    for (const previewHandler of [
      { state: 'not-installed' as const },
      { state: 'portable' as const },
      { state: 'broken' as const, reason: 'files' as const },
    ]) {
      const { dialog, action } = await open(windowsStatus({ previewHandler }));
      const row = dialog.windowsRows().find((entry) => entry.id === 'preview')!;
      expect(row.action?.label).toBe('Get the Installer');
      row.action!.run();
      await vi.waitFor(() => expect(action).toHaveBeenCalledWith({ action: 'open-page', id: 'studio' }));
    }
  });

  it('installs a helper in a terminal, or asks to run the command where it cannot', async () => {
    const { dialog, action } = await open(windowsStatus());
    await dialog.install(helpers[1]);
    expect(action).toHaveBeenCalledWith({ action: 'install-helper', id: 'typst' });
    expect(dialog.installStarted()).toBe(true);

    action.mockResolvedValue({ ok: false, error: 'no-terminal', command: helpers[1].installCommand });
    await dialog.install(helpers[1]);
    expect(dialog.copyHint()).toBe('typst');
    expect(dialog.error()).toBeNull();
  });

  it('compares installed helpers with their newest versions, and offers Update', async () => {
    const getLatest = vi.fn().mockResolvedValue({
      pandoc: { latest: '3.14', upgradeCommand: 'winget upgrade --id JohnMacFarlane.Pandoc --exact --source winget' },
      typst: { latest: '0.15.1', upgradeCommand: 'winget upgrade --id Typst.Typst --exact --source winget' },
    });
    const mdz = { id: 'mdz', name: 'mdz command line', purpose: 'CLI.', url: 'https://example.org', installCommand: 'winget install --id MDZip.Cli --exact --source winget', installed: true, version: '2.0.0' };
    const bridge = fakeBridge(windowsStatus({ helpers: [...helpers, mdz] }));
    const action = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('mdzipStudio', {
      getSystemIntegrationCards: bridge.getCards,
      checkSystemIntegration: bridge.check,
      getHelperLatestVersions: getLatest,
      runSystemIntegrationAction: action,
    });
    const dialog = new SystemIntegrationDialogComponent();
    await dialog.refresh();
    await vi.waitFor(() => expect(dialog.helperRows()[0].status).toBe('Installed, version 3.14 (the latest)'));

    expect(dialog.helperRows().map((row) => [row.helper.id, row.tone, row.action])).toEqual([
      ['pandoc', 'good', null],
      ['typst', 'off', 'install'],
      // No answer for mdz: it just doesn't say whether it's the latest.
      ['mdz', 'good', null],
    ]);

    getLatest.mockResolvedValue({ mdz: { latest: '2.1.0', upgradeCommand: 'winget upgrade --id MDZip.Cli --exact --source winget' } });
    await dialog.refresh();
    await vi.waitFor(() => expect(dialog.helperRows()[2].tone).toBe('update'));
    const row = dialog.helperRows()[2];
    expect(row.status).toBe('Version 2.0.0 installed; 2.1.0 is available');
    expect(row.command).toBe('winget upgrade --id MDZip.Cli --exact --source winget');
    expect(dialog.toneIcon(row.tone)).toBe('lucideCircleArrowUp');
    await dialog.update(mdz);
    expect(action).toHaveBeenCalledWith({ action: 'upgrade-helper', id: 'mdz' });
    expect(dialog.installStarted()).toBe(true);
  });

  it("says which files markitdown-mdz can't read, and offers to add the readers", async () => {
    const markitdown = {
      id: 'markitdown-mdz', name: 'markitdown-mdz', purpose: 'Imports.', url: 'https://example.org',
      installCommand: 'py -m pip install --user "markitdown-mdzip[all]"', installed: true, version: '0.1.1',
      missingReaders: ['docx', 'pptx', 'xlsx', 'xls'],
    };
    const { dialog, action } = await open(windowsStatus({ helpers: [markitdown] }));
    const row = dialog.helperRows()[0];
    expect(row.status).toBe("Installed, version 0.1.1, but can't read Word, PowerPoint and Excel files");
    expect([row.tone, row.action, row.command]).toEqual(['warn', 'readers', 'py -m pip install --user "markitdown-mdzip[all]"']);
    await dialog.install(row.helper);
    expect(action).toHaveBeenCalledWith({ action: 'install-helper', id: 'markitdown-mdz' });
    expect(readerNames(['pdf'])).toBe('PDF');
    expect(readerNames(['docx', 'rtf'])).toBe('Word and .rtf');
  });

  it('says what a program needs and costs, and offers to get what installs it when that is missing', async () => {
    const markitdown = {
      id: 'markitdown-mdz', name: 'markitdown-mdz', purpose: 'Imports.', url: 'https://example.org',
      installCommand: 'py -m pip install --user "markitdown-mdzip[all]"', size: 'About 115 MB to download.',
      requires: 'Python', requiresAlways: true, installed: false, version: null, requirementMissing: true,
    };
    const pandoc = {
      id: 'pandoc', name: 'Pandoc', purpose: 'Converts.', url: 'https://example.org',
      installCommand: 'winget install --id JohnMacFarlane.Pandoc --exact --source winget', size: 'About 45 MB to download.',
      requires: 'winget', requiresAlways: false, installed: false, version: null, requirementMissing: false,
    };
    const { dialog, action } = await open(windowsStatus({ helpers: [markitdown, pandoc] }));
    const [python, winget] = dialog.helperRows();
    expect([python.status, python.action, python.facts]).toEqual(['Not installed. Needs Python first', 'requires', 'Needs Python. About 115 MB to download.']);
    // winget is there, so it isn't mentioned; the size is.
    expect([winget.status, winget.action, winget.facts]).toEqual(['Not installed', 'install', 'About 45 MB to download.']);
    await dialog.openPage('requires:markitdown-mdz');
    expect(action).toHaveBeenCalledWith({ action: 'open-page', id: 'requires:markitdown-mdz' });

    // Installed: what it needs stays (Python), what it cost goes.
    expect(helperFacts({ ...markitdown, installed: true, version: '0.1.1', requirementMissing: false })).toBe('Needs Python.');
    expect(helperFacts({ ...pandoc, installed: true, version: '3.14' })).toBe('');
    expect(helperFacts({ ...pandoc, requirementMissing: true })).toBe('Needs winget. About 45 MB to download.');
  });

  it('links to the download page when no package manager that could install it is here', async () => {
    const pandoc = {
      id: 'pandoc', name: 'Pandoc', purpose: 'Converts.', url: 'https://example.org', size: 'About 45 MB to download.',
      installCommand: null, requires: 'winget, Scoop or Chocolatey', requiresOneOf: true, requiresAlways: false,
      installed: false, version: null, requirementMissing: true,
    };
    const typst = {
      id: 'typst', name: 'Typst', purpose: 'Typesets.', url: 'https://example.org', size: 'About 20 MB to download.',
      installCommand: 'scoop install typst', requires: 'Scoop', requiresOneOf: false, requiresAlways: false,
      installed: false, version: null, requirementMissing: false,
    };
    const { dialog } = await open(windowsStatus({ helpers: [pandoc, typst] }));
    const [none, scoop] = dialog.helperRows();
    // No "Get winget, Scoop or Chocolatey" button: its card's Download Page is the way.
    expect([none.status, none.action, none.command, none.facts])
      .toEqual(['Not installed', null, null, 'Needs winget, Scoop or Chocolatey. About 45 MB to download.']);
    expect([scoop.status, scoop.action, scoop.command]).toEqual(['Not installed', 'install', 'scoop install typst']);
  });

  it('offers every way to install in a menu, and installs with the one picked', async () => {
    const choices = [
      { kind: 'winget', name: 'winget', present: true, usable: false, command: 'winget install --id JohnMacFarlane.Pandoc --exact --source winget' },
      { kind: 'scoop', name: 'Scoop', present: true, usable: true, command: 'scoop install pandoc' },
      { kind: 'choco', name: 'Chocolatey', present: false, usable: false, command: null },
    ];
    const pandoc = {
      id: 'pandoc', name: 'Pandoc', purpose: 'Converts.', url: 'https://example.org',
      installCommand: 'scoop install pandoc', requires: 'Scoop', requiresOneOf: false, requiresAlways: false,
      installed: false, version: null, requirementMissing: false, installVia: 'scoop', installChoices: choices,
    };
    const { dialog, action } = await open(windowsStatus({ helpers: [pandoc] }));
    await vi.waitFor(() => expect(dialog.helperRows()[0].installMenu).toBeDefined());
    const row = dialog.helperRows()[0];
    expect([row.action, row.installLabel, row.command]).toEqual(['install', 'Install with Scoop', 'scoop install pandoc']);
    expect(row.installMenu!.map((item) => [item.label, item.disabled])).toEqual([
      ['Install with winget (may not work here)', false],
      ['Install with Scoop', false],
      ['Install with Chocolatey (not installed)', true],
      [undefined, undefined],
      ['Go to the website', undefined],
    ]);
    expect(row.installMenu![3].separator).toBe(true);
    row.installMenu![4].command!({ item: row.installMenu![4] });
    await vi.waitFor(() => expect(action).toHaveBeenLastCalledWith({ action: 'open-page', id: 'pandoc' }));

    // The button: Studio's pick. The menu: the one picked there.
    await dialog.install(pandoc);
    expect(action).toHaveBeenLastCalledWith({ action: 'install-helper', id: 'pandoc' });
    row.installMenu![0].command!({ item: row.installMenu![0] });
    await vi.waitFor(() => expect(action).toHaveBeenLastCalledWith({ action: 'install-helper', id: 'pandoc', via: 'winget' }));
  });

  it('says what installed a program, and holds the buttons while it checks again', async () => {
    const pandoc = {
      id: 'pandoc', name: 'Pandoc', purpose: 'Converts.', url: 'https://example.org',
      installCommand: 'scoop install pandoc', requires: 'Scoop', requiresOneOf: false, requiresAlways: false,
      installed: true, version: '3.14', requirementMissing: false, installVia: 'scoop', installChoices: [], installedWith: 'Scoop',
    };
    let release: () => void = () => {};
    const { dialog, getCards } = await open(windowsStatus({ helpers: [pandoc] }));
    await vi.waitFor(() => expect(dialog.helperRows()[0].status).toBe('Installed with Scoop, version 3.14'));
    expect(dialog.locked()).toBe(false);

    // After an uninstall the card checks again; nothing can be clicked until it answers.
    getCards.mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve({
      platform: 'win32', portable: false, windows: ['markdown', 'preview', 'outlook'], helpers: [pandoc],
    } as never); }));
    dialog.onFinished({ action: 'uninstall-helper', id: 'pandoc', code: 0 });
    expect(dialog.helperRows()[0].status).toBe('Checking…');
    expect(dialog.locked()).toBe(true);
    release();
    await vi.waitFor(() => expect(dialog.locked()).toBe(false));
  });

  it('lists the ways that can be picked first, offers to install Scoop, and puts the rest last', () => {
    const pick = vi.fn();
    const items = installMenuItems([
      { kind: 'winget', name: 'winget', present: true, usable: true, command: 'winget install --id JohnMacFarlane.Pandoc --exact --source winget' },
      { kind: 'scoop', name: 'Scoop', present: false, usable: false, command: 'powershell … scoop.cmd install pandoc', bootstrap: true },
      { kind: 'choco', name: 'Chocolatey', present: false, usable: false, command: null },
    ], 'Pandoc', pick);
    expect(items.map((item) => [item.label, item.disabled, item.title])).toEqual([
      ['Install with winget', false, 'winget install --id JohnMacFarlane.Pandoc --exact --source winget'],
      ['Install Scoop, then Pandoc', false, 'powershell … scoop.cmd install pandoc'],
      ['Install with Chocolatey (not installed)', true, undefined],
    ]);
    items[1].command!({ item: items[1] });
    expect(pick).toHaveBeenCalledWith('scoop');
    // Picked in Studio's order even when a missing one comes earlier.
    expect(installMenuItems([
      { kind: 'scoop', name: 'Scoop', present: false, usable: false, command: null },
      { kind: 'choco', name: 'Chocolatey', present: true, usable: true, command: 'choco install pandoc -y' },
    ], 'Pandoc', pick).map((item) => item.label)).toEqual(['Install with Chocolatey', 'Install with Scoop (not installed)']);
  });

  it('asks how to install when no way it trusts is here but some are', async () => {
    const pandoc = {
      id: 'pandoc', name: 'Pandoc', purpose: 'Converts.', url: 'https://example.org',
      installCommand: null, requires: 'winget, Scoop or Chocolatey', requiresOneOf: true, requiresAlways: false,
      installed: false, version: null, requirementMissing: true, installVia: null,
      installChoices: [
        { kind: 'winget', name: 'winget', present: true, usable: false, command: 'winget install --id JohnMacFarlane.Pandoc --exact --source winget' },
        { kind: 'scoop', name: 'Scoop', present: false, usable: false, command: null },
      ],
    };
    const { dialog } = await open(windowsStatus({ helpers: [pandoc] }));
    await vi.waitFor(() => expect(dialog.helperRows()[0].action).toBe('install-choose'));
    expect(dialog.helperRows()[0].installMenu!.map((item) => item.disabled)).toEqual([false, true, undefined, undefined]);
  });

  it('uninstalls a program only after its card asks, and says what stays behind', async () => {
    const mmdc = {
      id: 'mmdc', name: 'Mermaid CLI', purpose: 'Draws.', url: 'https://example.org',
      installCommand: 'npm install -g @mermaid-js/mermaid-cli', uninstallCommand: 'npm uninstall -g @mermaid-js/mermaid-cli',
      uninstallNote: 'Its copies of Chrome stay.', installed: true, version: '12.2.0',
    };
    const typst = { ...mmdc, id: 'typst', name: 'Typst', uninstallCommand: 'winget uninstall --id Typst.Typst --exact --source winget', uninstallNote: null, installed: false, version: null };
    const { dialog, action } = await open(windowsStatus({ helpers: [mmdc, typst] }));
    expect(dialog.confirmUninstall()).toBeNull();
    dialog.confirmUninstall.set('mmdc'); // Uninstall… asks first; nothing has run yet
    expect(action).not.toHaveBeenCalled();
    await dialog.uninstall(dialog.helperRows()[0].helper);
    expect(action).toHaveBeenCalledWith({ action: 'uninstall-helper', id: 'mmdc' });
    expect(dialog.confirmUninstall()).toBeNull();
    expect(dialog.installStarted()).toBe(true);

    // Where Studio can't open a terminal, the question stays open: it shows the command.
    action.mockResolvedValue({ ok: false, error: 'no-terminal', command: mmdc.uninstallCommand });
    dialog.confirmUninstall.set('mmdc');
    await dialog.uninstall(dialog.helperRows()[0].helper);
    expect(dialog.confirmUninstall()).toBe('mmdc');
    expect(dialog.copyHint()).toBe('mmdc');
  });

  it('checks again and says so when an install, update or uninstall finishes in its window', async () => {
    let finish: ((data: { action: string; id: string; code: number | null }) => void) | null = null;
    const stop = vi.fn();
    const bridge = fakeBridge(windowsStatus());
    const action = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('mdzipStudio', {
      getSystemIntegrationCards: bridge.getCards,
      checkSystemIntegration: bridge.check,
      runSystemIntegrationAction: action,
      onSystemIntegrationFinished: (callback: typeof finish) => { finish = callback; return stop; },
    });
    const dialog = new SystemIntegrationDialogComponent();
    dialog.visible = true;
    dialog.ngOnChanges({ visible: new SimpleChange(false, true, true) });
    await vi.waitFor(() => expect(dialog.loading()).toBe(false));
    expect(dialog.helperRows()[1].status).toBe('Not installed');

    await dialog.install(helpers[1]);
    expect(dialog.installStarted()).toBe(true);
    // Typst's window finishes; Studio never lost the focus.
    bridge.setStatus(windowsStatus({ helpers: [helpers[0], { ...helpers[1], installed: true, version: '0.15.1' }] }));
    finish!({ action: 'install-helper', id: 'typst', code: 0 });
    expect(dialog.installStarted()).toBe(false);
    expect(dialog.finished()).toEqual({ ok: true, text: 'Typst was installed.' });
    await vi.waitFor(() => expect(dialog.helperRows()[1].status).toBe('Installed, version 0.15.1'));

    finish!({ action: 'uninstall-helper', id: 'typst', code: 1 });
    expect(dialog.finished()).toEqual({ ok: false, text: "The Typst uninstall didn't finish: its window says why." });
    dialog.ngOnDestroy();
    expect(stop).toHaveBeenCalled();
  });

  it('shows every card at once, each checking until its own check answers', async () => {
    const bridge = fakeBridge(windowsStatus());
    const answers = new Map<string, (value: unknown) => void>();
    const slow = vi.fn((id: string) => new Promise((resolve) => answers.set(id, resolve)));
    vi.stubGlobal('mdzipStudio', { getSystemIntegrationCards: bridge.getCards, checkSystemIntegration: slow });
    const dialog = new SystemIntegrationDialogComponent();
    void dialog.refresh();
    await vi.waitFor(() => expect(slow).toHaveBeenCalledTimes(6));
    expect(dialog.windowsRows().map((row) => [row.title, row.tone])).toEqual([
      ['Open .md files with MDZip Studio', 'checking'],
      ['Previews in File Explorer', 'checking'],
      ['Search inside .mdz files', 'checking'],
      ['.mdz attachments in Outlook', 'checking'],
    ]);
    expect(dialog.helperRows().map((row) => [row.helper.name, row.status])).toEqual([['Pandoc', 'Checking…'], ['Typst', 'Checking…']]);

    // Typst answers first; Pandoc (slow) still checks.
    answers.get('typst')!({ installed: false, version: null });
    answers.get('outlook')!({ state: 'blocked', version: '16.0', managed: false });
    await vi.waitFor(() => expect(dialog.helperRows()[1].status).toBe('Not installed'));
    expect(dialog.helperRows()[0].tone).toBe('checking');
    expect(dialog.windowsRows().map((row) => row.tone)).toEqual(['checking', 'checking', 'checking', 'warn']);
    expect(dialog.loading()).toBe(true);

    for (const [id, resolve] of answers) {
      if (id === 'pandoc') resolve({ installed: true, version: '3.14' });
      else if (id === 'markdown') resolve({ state: 'default' });
      else if (id === 'preview' || id === 'search') resolve({ state: 'installed' });
    }
    await vi.waitFor(() => expect(dialog.loading()).toBe(false));
    expect(dialog.helperRows()[0].status).toBe('Installed, version 3.14');
  });

  it("keeps a card's last answer while it's checked again, and a failed check doesn't stop the rest", async () => {
    const { dialog } = await open(windowsStatus());
    const check = vi.fn((id: string) => (id === 'pandoc' ? new Promise(() => {}) : id === 'typst' ? Promise.reject(new Error('no')) : Promise.resolve({ state: 'installed' })));
    (window.mdzipStudio as { checkSystemIntegration: unknown }).checkSystemIntegration = check;
    void dialog.refresh();
    await vi.waitFor(() => expect(check).toHaveBeenCalledTimes(6));
    expect(dialog.helperRows()[0].status).toBe('Installed, version 3.14');
    await vi.waitFor(() => expect(dialog.helperRows()[1].status).toBe('Not installed'));
    expect(dialog.error()).toBeNull();
  });

  it('says so outside the desktop app', async () => {
    vi.stubGlobal('mdzipStudio', undefined);
    const dialog = new SystemIntegrationDialogComponent();
    await dialog.refresh();
    expect(dialog.error()).toMatch(/desktop app/);
  });
});

describe('SystemIntegrationDialogComponent: AI tools', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const aiTools = [
    { id: 'ai:claude-desktop', name: 'Claude Desktop', kind: 'json' as const, restart: 'Quit and reopen Claude Desktop.' },
    { id: 'ai:cursor', name: 'Cursor', kind: 'json' as const, restart: 'Restart Cursor.' },
    { id: 'ai:claude-code', name: 'Claude Code', kind: 'cli' as const, restart: 'New sessions can use it.' },
  ];
  const node = { ok: true, version: '26.3.0' };

  async function openAi(states: Record<string, unknown>, action = vi.fn().mockResolvedValue({ ok: true })) {
    let current = states;
    vi.stubGlobal('mdzipStudio', {
      getSystemIntegrationCards: vi.fn(async () => ({ platform: 'darwin', portable: false, windows: [], helpers: [], aiTools })),
      checkSystemIntegration: vi.fn(async (id: string) => current[id] ?? { state: 'not-found' }),
      runSystemIntegrationAction: action,
    });
    const dialog = new SystemIntegrationDialogComponent();
    dialog.visible = true;
    dialog.ngOnChanges({ visible: new SimpleChange(false, true, true) });
    await vi.waitFor(() => expect(dialog.loading()).toBe(false));
    return { dialog, action, setStates: (next: Record<string, unknown>) => { current = next; } };
  }

  it('shows only the apps that are here, and says so when none is', async () => {
    const { dialog } = await openAi({});
    await vi.waitFor(() => expect(dialog.aiRows()).toEqual([]));
    // Each missing app is a link to where to get it.
    expect(dialog.aiMissing().map((tool) => tool.name)).toEqual(['Claude Desktop', 'Cursor', 'Claude Code']);
  });

  it('links each app’s title to its site, and lists the missing ones to get', async () => {
    const withUrls = aiTools.map((tool) => ({ ...tool, url: `https://example.org/${tool.id.slice(3)}` }));
    const action = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('mdzipStudio', {
      getSystemIntegrationCards: vi.fn(async () => ({ platform: 'darwin', portable: false, windows: [], helpers: [], aiTools: withUrls })),
      checkSystemIntegration: vi.fn(async (id: string) => (id === 'ai:cursor'
        ? { state: 'not-connected', file: '/u/.cursor/mcp.json', server: null, node }
        : { state: 'not-found' })),
      runSystemIntegrationAction: action,
    });
    const dialog = new SystemIntegrationDialogComponent();
    dialog.visible = true;
    dialog.ngOnChanges({ visible: new SimpleChange(false, true, true) });
    await vi.waitFor(() => expect(dialog.aiMissing().length).toBe(2));
    expect(dialog.aiRows().map((row) => [row.title, row.url])).toEqual([['Cursor', 'https://example.org/cursor']]);
    expect(dialog.aiMissing().map((tool) => tool.name)).toEqual(['Claude Desktop', 'Claude Code']);
    await dialog.openPage('ai:cursor');
    expect(action).toHaveBeenCalledWith({ action: 'open-page', id: 'ai:cursor' });
  });

  it('connects an app by its settings file, then says to restart it', async () => {
    const file = '/Users/me/.cursor/mcp.json';
    const { dialog, action, setStates } = await openAi({ 'ai:cursor': { state: 'not-connected', file, node } });
    const [row] = dialog.aiRows();
    expect([row.title, row.status, row.action?.label]).toEqual(['Cursor', 'Not connected', 'Connect']);
    // The file it changes, in its own box, where a long path can wrap.
    expect(row.command).toBe(file);

    setStates({ 'ai:cursor': { state: 'connected', file, node, server: { name: 'MDZip', standalone: true } } });
    row.action!.run();
    await vi.waitFor(() => expect(dialog.aiRows()[0].status).toBe('Connected'));
    expect(action).toHaveBeenCalledWith({ action: 'ai-connect', id: 'ai:cursor' });
    expect([dialog.aiRows()[0].action?.label, dialog.aiRows()[0].note]).toEqual(['Disconnect', 'Restart Cursor.']);
  });

  it("leaves another MDZip server alone, and asks for Node.js when it's missing", async () => {
    const { dialog } = await openAi({
      'ai:claude-code': { state: 'connected', node, server: { name: 'mdzip', standalone: false }, command: null },
      'ai:claude-desktop': { state: 'not-connected', file: 'x.json', node: { ok: false, version: '18.19.1' } },
    });
    const [desktop, code] = dialog.aiRows();
    expect([desktop.status, desktop.action?.label]).toEqual(['Not connected. Needs Node.js 20 or later (this is 18.19.1)', 'Get Node.js']);
    expect([code.status, code.action]).toEqual(['Connected', undefined]);
    expect(code.detail).toContain('“mdzip”');
  });

  it('runs Claude Code’s own command in a terminal window, showing it first', async () => {
    const command = 'claude mcp add --scope user MDZip -- npx -y @mdzip/mcp-server';
    const action = vi.fn().mockResolvedValue({ ok: true, started: true });
    const { dialog } = await openAi({ 'ai:claude-code': { state: 'not-connected', node, command } }, action);
    const [row] = dialog.aiRows();
    expect(row.command).toBe(command);
    row.action!.run();
    await vi.waitFor(() => expect(dialog.installStarted()).toBe(true));
    dialog.onFinished({ action: 'ai-connect', id: 'ai:claude-code', code: 0 });
    expect(dialog.finished()).toEqual({ ok: true, text: 'Claude Code was connected.' });
    dialog.ngOnDestroy();
  });

  it('says when an app’s settings are broken, without a button', async () => {
    const { dialog } = await openAi({ 'ai:cursor': { state: 'unreadable', file: '/x/mcp.json', node } });
    const [row] = dialog.aiRows();
    expect([row.tone, row.status, row.action]).toEqual(['warn', 'Can’t read its settings', undefined]);
  });
});

describe('SystemIntegrationDialogComponent: tabs', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  const tabsOf = (dialog: SystemIntegrationDialogComponent) => dialog.tabs().map((tab) => [tab.id, tab.label, tab.attention]);

  it('has Windows and Import & export tabs on Windows, with a dot where a card needs fixing', async () => {
    // Outlook blocks .mdz (a red X), and nothing has an update.
    const { dialog } = await open(windowsStatus());
    expect(tabsOf(dialog)).toEqual([
      ['windows', 'Windows', 'warn'],
      ['helpers', 'Import & export', null],
    ]);
    expect(dialog.currentTab()).toBe('windows');
  });

  it('has no Windows tab elsewhere, and opens on the first tab it has', async () => {
    const { dialog } = await open(windowsStatus({ platform: 'darwin', markdownDefault: null, previewHandler: null, outlook: null }));
    expect(tabsOf(dialog).map(([id]) => id)).toEqual(['helpers']);
    expect(dialog.currentTab()).toBe('helpers');
  });

  it('opens on the tab asked for, else the one last looked at', async () => {
    const first = await open(windowsStatus());
    first.dialog.selectTab('helpers');
    expect(first.dialog.currentTab()).toBe('helpers');
    vi.unstubAllGlobals();

    // Opened again from the Help menu: the tab last looked at.
    const again = await open(windowsStatus());
    expect(again.dialog.currentTab()).toBe('helpers');
    vi.unstubAllGlobals();

    // Asked for a tab this computer doesn't have (Windows on a Mac): the first it has.
    const bridge = fakeBridge(windowsStatus({ platform: 'darwin', markdownDefault: null, previewHandler: null, outlook: null }));
    vi.stubGlobal('mdzipStudio', { getSystemIntegrationCards: bridge.getCards, checkSystemIntegration: bridge.check, runSystemIntegrationAction: vi.fn() });
    const dialog = new SystemIntegrationDialogComponent();
    dialog.initialTab = 'windows';
    dialog.visible = true;
    dialog.ngOnChanges({ visible: new SimpleChange(false, true, true) });
    await vi.waitFor(() => expect(dialog.loading()).toBe(false));
    expect(dialog.currentTab()).toBe('helpers');
  });

  it('marks Import & export when a newer version of a program is out', async () => {
    const { dialog } = await open(windowsStatus({ platform: 'darwin', markdownDefault: null, previewHandler: null, outlook: null }));
    dialog.latestVersions.set({ pandoc: { latest: '3.15', upgradeCommand: 'brew upgrade pandoc' } });
    expect(tabsOf(dialog)).toEqual([['helpers', 'Import & export', 'update']]);
  });
});

describe('SystemIntegrationDialogComponent: Linux', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function openLinux(preview: unknown) {
    vi.stubGlobal('mdzipStudio', {
      getSystemIntegrationCards: vi.fn(async () => ({ platform: 'linux', portable: false, windows: [], linux: ['linux-preview'], helpers: [] })),
      checkSystemIntegration: vi.fn(async () => preview),
      runSystemIntegrationAction: vi.fn().mockResolvedValue({ ok: true }),
    });
    const dialog = new SystemIntegrationDialogComponent();
    dialog.visible = true;
    dialog.ngOnChanges({ visible: new SimpleChange(false, true, true) });
    await vi.waitFor(() => expect(dialog.loading()).toBe(false));
    return dialog;
  }

  it('has a Linux tab first, marked when the previewer is missing, with the command to copy', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const dialog = await openLinux({ state: 'previewer-missing', desktop: 'gnome', previewer: 'sushi', command: 'sudo apt install gnome-sushi' });
    expect(dialog.tabs().map((tab) => [tab.id, tab.attention])).toEqual([['linux', 'warn'], ['helpers', null]]);
    expect(dialog.currentTab()).toBe('linux');
    const [row] = dialog.linuxRows();
    expect(row).toMatchObject({ title: 'Previews in Files', status: 'Needs the previewer', command: 'sudo apt install gnome-sushi' });
    row!.action!.run();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('sudo apt install gnome-sushi'));
    await vi.waitFor(() => expect(dialog.linuxRows()[0]!.note).toContain('Paste it in a terminal'));
  });

  it('says when Sushi is too old, and names Nemo on Linux Mint', async () => {
    const old = await openLinux({ state: 'previewer-old', desktop: 'gnome', previewer: 'sushi', version: '46.0', needs: '51' });
    expect(old.linuxRows()[0]).toMatchObject({ tone: 'off', status: 'Needs a newer Sushi' });
    expect(old.linuxRows()[0]!.detail).toContain('Sushi 46.0');
    expect(old.linuxRows()[0]!.detail).toContain('doesn’t offer Sushi 51 yet');
    expect(old.linuxRows()[0]!.action).toBeUndefined();
    vi.unstubAllGlobals();
    const update = await openLinux({ state: 'previewer-old', desktop: 'gnome', previewer: 'sushi', version: '50.0', needs: '51', available: '51.1', command: 'sudo apt install --only-upgrade gnome-sushi' });
    expect(update.linuxRows()[0]).toMatchObject({ tone: 'warn', command: 'sudo apt install --only-upgrade gnome-sushi', action: { label: 'Copy Command' } });
    expect(update.linuxRows()[0]!.detail).toContain('has Sushi 51.1');
    vi.unstubAllGlobals();
    const nemo = await openLinux({ state: 'on', desktop: 'cinnamon', previewer: 'nemo-preview' });
    expect(nemo.linuxRows()[0]).toMatchObject({ title: 'Previews in Nemo', tone: 'good', status: 'On' });
  });

  it('turns the Sushi 50 preview on for this account, and off again', async () => {
    const off = await openLinux({ state: 'off', desktop: 'gnome', previewer: 'sushi', version: '50.0' });
    expect(off.linuxRows()[0]).toMatchObject({ tone: 'warn', status: 'Off', action: { label: 'Turn On' } });
    expect(off.tabs()[0]).toMatchObject({ id: 'linux', attention: 'warn' });
    off.linuxRows()[0]!.action!.run();
    await vi.waitFor(() => expect(window.mdzipStudio!.runSystemIntegrationAction).toHaveBeenCalledWith({ action: 'linux-preview-on', id: undefined }));
    vi.unstubAllGlobals();
    const on = await openLinux({ state: 'on', desktop: 'gnome', previewer: 'sushi', version: '50.0', perUser: true });
    expect(on.linuxRows()[0]).toMatchObject({ tone: 'good', status: 'On', action: { label: 'Turn Off' } });
    expect(on.linuxRows()[0]!.detail).toContain('your account only');
  });

  async function openSearch(platform: 'darwin' | 'linux', search: unknown) {
    const ids = { linux: platform === 'linux' ? ['file-search'] : [], mac: platform === 'darwin' ? ['file-search'] : [] };
    vi.stubGlobal('mdzipStudio', {
      getSystemIntegrationCards: vi.fn(async () => ({ platform, portable: false, windows: [], ...ids, helpers: [] })),
      checkSystemIntegration: vi.fn(async () => search),
      runSystemIntegrationAction: vi.fn().mockResolvedValue({ ok: true }),
    });
    const dialog = new SystemIntegrationDialogComponent();
    dialog.visible = true;
    dialog.ngOnChanges({ visible: new SimpleChange(false, true, true) });
    await vi.waitFor(() => expect(dialog.loading()).toBe(false));
    return dialog;
  }

  it('turns Spotlight’s search inside .mdz files off and on, on a Mac tab', async () => {
    const on = await openSearch('darwin', { state: 'on', search: 'spotlight' });
    expect(on.tabs().map((tab) => tab.id)).toEqual(['mac', 'helpers']);
    expect(on.macRows()[0]).toMatchObject({ tone: 'good', status: 'On', action: { label: 'Turn Off' } });
    on.macRows()[0]!.action!.run();
    await vi.waitFor(() => expect(window.mdzipStudio!.runSystemIntegrationAction).toHaveBeenCalledWith({ action: 'file-search-off', id: undefined }));
    vi.unstubAllGlobals();
    const off = await openSearch('darwin', { state: 'off', search: 'spotlight' });
    expect(off.macRows()[0]).toMatchObject({ tone: 'off', status: 'Off', action: { label: 'Turn On' } });
    expect(off.macRows()[0]!.detail).toContain('by name only');
  });

  it('says what each Linux search keeps, and where there is none', async () => {
    const detail = async (status: unknown) => {
      const dialog = await openSearch('linux', status);
      const [row] = dialog.linuxRows();
      vi.unstubAllGlobals();
      return row!;
    };
    expect((await detail({ state: 'on', search: 'gnome' })).detail).toContain('GNOME keeps those words in its index');
    expect((await detail({ state: 'on', search: 'kde' })).detail).toContain('KDE keeps those words in its index');
    expect((await detail({ state: 'on', search: 'nemo' })).detail).toContain('keeps nothing');
    expect(await detail({ state: 'not-installed', search: 'nemo' })).toMatchObject({ action: { label: 'Get the Packages' } });
    expect(await detail({ state: 'unsupported', search: null })).toMatchObject({ tone: 'off', status: 'Not available here' });
  });

  it('points the AppImage to the packages', async () => {
    const dialog = await openLinux({ state: 'not-installed', desktop: 'gnome' });
    expect(dialog.linuxRows()[0]).toMatchObject({ status: 'Off', action: { label: 'Get the Packages' } });
  });
});
