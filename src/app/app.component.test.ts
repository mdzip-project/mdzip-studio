import { Injector, NgZone, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MdzArchiveCore, MdzPackagerCore } from '@mdzip/core-js';
import { MdzipRenderingService } from '@mdzip/editor';
import type { MdzipConversionContext } from '@mdzip/editor';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppComponent } from './app.component';
import { APP_VERSION } from './app-version';
import { helpReaderSource } from './modules/help/help-documents';
import { HELP_PAGES } from './modules/help/help-pages';
import { ArchiveService } from './core/services/archive.service';
import { PrintService } from './core/services/print.service';
import { StorageService } from './core/services/storage.service';
import { ValidationService } from './core/services/validation.service';

const mockMermaidInitialize = vi.hoisted(() => vi.fn());
const mockMermaidRender = vi.hoisted(() => vi.fn());

vi.mock('mermaid', () => ({
  default: {
    initialize: mockMermaidInitialize,
    render: mockMermaidRender,
  },
}));

// AppComponent is tested by directly constructing the class inside an injection
// context rather than via TestBed.createComponent, which requires the Angular
// compiler to be present (only available with @analogjs/vitest-angular).

describe('AppComponent', () => {
  let component: AppComponent;

  beforeEach(() => {
    mockMermaidInitialize.mockClear();
    mockMermaidRender.mockReset();
    TestBed.configureTestingModule({});
    const injector = TestBed.inject(Injector);

    runInInjectionContext(injector, () => {
      component = new AppComponent(
        TestBed.inject(ArchiveService),
        TestBed.inject(PrintService),
        TestBed.inject(StorageService),
        TestBed.inject(ValidationService),
        TestBed.inject(NgZone),
      );
    });
  });

  afterEach(() => {
    component.ngOnDestroy();
    vi.unstubAllGlobals();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('says in About whether this is the portable or installed version, on Windows only', () => {
    const build = () => runInInjectionContext(TestBed.inject(Injector), () => new AppComponent(
      TestBed.inject(ArchiveService),
      TestBed.inject(PrintService),
      TestBed.inject(StorageService),
      TestBed.inject(ValidationService),
      TestBed.inject(NgZone),
    ));
    const kindOn = (bridge: object) => {
      vi.stubGlobal('mdzipStudio', bridge);
      const app = build();
      const kind = app.installKind;
      const debug = app.debugInfo().find((entry) => entry.label === 'Installation')?.value ?? null;
      app.ngOnDestroy();
      return [kind, debug];
    };
    expect(kindOn({ isElectron: true, platform: 'win32', portable: true })).toEqual(['Portable version', 'Portable version']);
    expect(kindOn({ isElectron: true, platform: 'win32', portable: false })).toEqual(['Installed', 'Installed']);
    expect(kindOn({ isElectron: true, platform: 'darwin', portable: false })).toEqual([null, null]);
    expect(component.installKind).toBeNull();
  });

  it('starts on the welcome screen with no document open', () => {
    expect(component.currentArchive()).toBeNull();
  });

  it('clears the recent files and closes the question', () => {
    localStorage.setItem('mdzip-studio:recentFiles', JSON.stringify(['C:/docs/a.md']));
    component.recentFiles.set(['C:/docs/a.md']);
    component.clearRecentDialogOpen.set(true);
    component.clearRecentFiles();
    expect(component.clearRecentDialogOpen()).toBe(false);
    expect(component.recentFiles()).toEqual([]);
    expect(localStorage.getItem('mdzip-studio:recentFiles')).toBeNull();
  });

  it('pins a recent file, and keeps it when it is missing or the list is cleared', async () => {
    const setRecentFiles = vi.fn();
    const openDocumentByPath = vi.fn().mockResolvedValue({ canceled: true, error: 'not-found' });
    vi.stubGlobal('mdzipStudio', { isElectron: true, platform: 'win32', setRecentFiles, openDocumentByPath });
    localStorage.setItem('mdzip-studio:recentFiles', JSON.stringify(['C:/docs/a.md', 'C:/docs/b.md']));
    component.recentFiles.set(['C:/docs/a.md', 'C:/docs/b.md']);
    component.hoveredRecent.set('C:/docs/b.md');
    component.togglePinned('C:/docs/b.md');
    expect(component.startFiles()).toEqual(['C:/docs/b.md', 'C:/docs/a.md']);
    expect(component.hoveredRecent()).toBeNull();
    expect(setRecentFiles).toHaveBeenLastCalledWith(['C:/docs/b.md', 'C:/docs/a.md'], 1);

    component.openRecent('C:/docs/b.md');
    await vi.waitFor(() => expect(component.statusMessage()).toBe('File not found: b.md'));
    component.clearRecentFiles();
    expect(component.startFiles()).toEqual(['C:/docs/b.md']);

    component.togglePinned('C:/docs/b.md');
    expect(component.pinnedFiles()).toEqual([]);
    expect(component.recentFiles()).toEqual(['C:/docs/b.md']);
    localStorage.clear();
  });

  it('shows a recent file in the file manager, and keeps one that is missing', async () => {
    const showInFolder = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('mdzipStudio', { isElectron: true, platform: 'win32', showInFolder });
    component.recentFiles.set(['C:/docs/a.md']);
    const before = component.statusMessage();
    await component.showRecentInFolder('C:/docs/a.md');
    expect(showInFolder).toHaveBeenCalledWith('C:/docs/a.md');
    expect(component.statusMessage()).toBe(before);
    expect(component.showInFolderLabel()).toBe('Show in File Manager');

    showInFolder.mockResolvedValue({ error: 'not-found' });
    await component.showRecentInFolder('C:/docs/a.md');
    expect(component.statusMessage()).toBe('File not found: a.md');
    expect(component.recentFiles()).toEqual(['C:/docs/a.md']);

    vi.stubGlobal('mdzipStudio', { isElectron: true, platform: 'darwin', showInFolder });
    expect(component.showInFolderLabel()).toBe('Reveal in Finder');
  });

  it('opens the sample as a copy, with nothing to save until it is changed', async () => {
    component.isDesktopShell.set(true);
    const built = await MdzPackagerCore.buildArchive([{ path: 'index.md', text: '# Welcome\n' }], 'Welcome', { createIndex: false, mapFiles: false, filters: ['**/*'], title: 'Welcome', mode: 'document', entryPoint: 'index.md' });
    const bytes = await built.blob.arrayBuffer();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => bytes }));
    await component.openSampleDocument();
    expect(component.currentArchive()?.path).toBeFalsy();
    expect(component.needsSave()).toBe(false);
    expect(component.recentFiles()).toEqual([]);
    component.isDirty.set(true);
    expect(component.needsSave()).toBe(true);
    component.isDirty.set(false);
    await component.createNewDocument('mdz');
    expect(component.needsSave()).toBe(true);
  });

  it('creates an untitled document immediately, no name prompt', async () => {
    await component.createNewDocument('markdown');
    expect(component.currentArchive()?.name).toBe('Untitled');
    expect(component.documents().length).toBe(1);
  });

  it('creates an .mdz document with the default name', async () => {
    await component.createNewDocument('mdz');
    expect(component.currentArchive()?.name).toBe('My Document');
    expect(component.currentArchive()?.mode).toBe('document');
    expect(component.documents().length).toBe(1);
  });

  it('suppresses Mermaid library error DOM while preserving Studio preview errors', async () => {
    mockMermaidRender.mockRejectedValueOnce(new Error('bad diagram'));
    const staleError = document.createElement('div');
    staleError.id = 'dmdzip-mermaid-stale';
    staleError.innerHTML = '<svg id="mdzip-mermaid-stale"><path class="error-icon"></path></svg>';
    document.body.append(staleError);

    const renderer = new MdzipRenderingService(undefined, component.markdownExtensions);
    const html = await renderer.renderMarkdown('```mermaid\nflowchart TD\n  A --\n```', {
      currentPath: 'index.md',
      sourceFormat: 'markdown',
      colorScheme: 'light',
      mode: 'editable',
      manifest: null,
      signal: new AbortController().signal,
    });

    expect(mockMermaidInitialize).toHaveBeenCalledWith(expect.objectContaining({
      suppressErrorRendering: true,
    }));
    expect(html).toContain('mdzip-mermaid-error');
    expect(html).toContain('Mermaid diagram error: bad diagram');
    expect(document.getElementById('dmdzip-mermaid-stale')).toBeNull();
  });

  it('should open About dialog when mdzip-studio:show-about is dispatched', () => {
    expect(component.aboutOpen()).toBe(false);

    window.dispatchEvent(new CustomEvent('mdzip-studio:show-about'));

    expect(component.aboutOpen()).toBe(true);
  });

  it('should close About dialog via aboutOpen signal', () => {
    component.aboutOpen.set(true);
    expect(component.aboutOpen()).toBe(true);

    component.aboutOpen.set(false);
    expect(component.aboutOpen()).toBe(false);
  });

  it('opens Known Issues and the Change Log in a help window, or the dialog outside the desktop app', async () => {
    const openHelpInNewWindow = vi.fn();
    vi.stubGlobal('mdzipStudio', { ...(window.mdzipStudio ?? {}), openHelpInNewWindow });
    const open = vi.fn().mockResolvedValue(undefined);
    component.helpDialog = { open } as never;
    await component.openHelpDocument('known-issues');
    await component.openHelpDocument('changelog');
    expect(openHelpInNewWindow.mock.calls).toEqual([['known-issues', null, null], ['changelog', null, null]]);
    expect(open).not.toHaveBeenCalled();

    vi.stubGlobal('mdzipStudio', undefined);
    await component.openHelpDocument('changelog');
    expect(open).toHaveBeenCalledWith('changelog', null, null);
  });

  it("sends a (?) and Help > MDZip Studio Help to the help window, or the dialog outside the desktop app", async () => {
    const openHelpInNewWindow = vi.fn();
    vi.stubGlobal('mdzipStudio', { ...(window.mdzipStudio ?? {}), openHelpInNewWindow });
    component.showSystemIntegrationHelp('outlook-attachments');
    expect(openHelpInNewWindow).toHaveBeenCalledWith('studio-help', 'system-integration.md', 'outlook-attachments');
    component.showPrivacyPolicy();
    expect(openHelpInNewWindow).toHaveBeenLastCalledWith('studio-help', 'privacy.md', null);
    const open = vi.fn().mockResolvedValue(undefined);
    component.helpDialog = { open } as never;
    component.showStudioHelp();
    expect(openHelpInNewWindow).toHaveBeenLastCalledWith('studio-help', null, null);
    expect(open).not.toHaveBeenCalled();

    vi.stubGlobal('mdzipStudio', undefined);
    component.showSystemIntegrationHelp('outlook-attachments');
    expect(open).toHaveBeenCalledWith('studio-help', 'outlook-attachments', 'system-integration.md');
  });

  // Studio's help, as a help window shows it (contents read from the help archive in the real thing).
  const showHelpWindow = (page: string | null, anchor: string | null = null) => {
    const contents = HELP_PAGES.map((helpPage) => ({ file: helpPage.file, title: helpPage.title, sections: [] }));
    component.reader.show(helpReaderSource('studio-help', 'For MDZip Studio 1.7.0'), contents, page, anchor);
    component.readerView.set(true);
  };

  it("names a help window after its page, and links to that page online as you move between pages", () => {
    showHelpWindow('system-integration.md', 'outlook-attachments');
    expect(component.documentTitleDisplay()).toBe('MDZip Studio Help: System Integration');
    expect(component.reader.strip()).toMatchObject({ label: 'Help', title: 'System Integration', status: 'For MDZip Studio 1.7.0' });
    expect(component.reader.strip()?.onlineUrl).toBe('https://mdzip.org/docs/studio-system-integration.html#outlook-attachments');

    // Clicking Getting Started in the page list.
    component.onWorkspaceSelectionChanged({ currentPath: 'getting-started.md' } as never);
    expect(component.documentTitleDisplay()).toBe('MDZip Studio Help: Getting Started');
    expect(component.reader.strip()?.onlineUrl).toBe('https://mdzip.org/docs/studio-getting-started.html');

    // A page outside the site's docs.
    component.onWorkspaceSelectionChanged({ currentPath: 'privacy.md' } as never);
    expect(component.reader.strip()?.onlineUrl).toBe('https://mdzip.org/privacy.html');

    // The contents page is just "MDZip Studio Help".
    component.onWorkspaceSelectionChanged({ currentPath: 'index.md' } as never);
    expect(component.documentTitleDisplay()).toBe('MDZip Studio Help');

    // Asked again for a page and section (another (?)).
    window.dispatchEvent(new CustomEvent('mdzip-studio:help-anchor', { detail: { page: 'system-integration.md', anchor: 'helper-programs' } }));
    expect(component.reader.strip()?.onlineUrl).toBe('https://mdzip.org/docs/studio-system-integration.html#helper-programs');

    // Back to normal (Save As): the usual title.
    component.readerView.set(false);
    expect(component.documentTitleDisplay()).not.toContain('Help');
  });

  it('goes to a page or section from the contents dropdown, and shows the files only when asked', () => {
    showHelpWindow(null);
    expect(component.reader.page()).toBe('index.md');
    expect(component.reader.controls()).toBe('preview');

    component.reader.goTo('system-integration.md', 'outlook-attachments');
    expect(component.reader.page()).toBe('system-integration.md');
    expect(component.reader.strip()?.onlineUrl).toBe('https://mdzip.org/docs/studio-system-integration.html#outlook-attachments');

    component.reader.toggleFiles();
    expect(component.reader.controls()).toEqual({ preset: 'preview', navigation: true });
    component.reader.toggleFiles();
    expect(component.reader.controls()).toBe('preview');
  });

  it('shows where an outside link goes at the bottom of the window, as a browser does, and nothing for links within the document', () => {
    vi.stubGlobal('mdzipStudio', { ...(window.mdzipStudio ?? {}), isElectron: true });
    component.isDesktopShell.set(true);
    showHelpWindow('index.md');
    const hover = (href: string) => {
      const link = document.createElement('a');
      link.setAttribute('href', href);
      document.body.append(link);
      link.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      const said = component.reader.linkStatus();
      link.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
      link.remove();
      return said;
    };
    expect(hover('https://mdzip.org/studio.html')).toBe('mdzip.org/studio.html');
    expect(hover('mailto:info@example.com')).toBe('info@example.com');
    expect(hover('system-integration.md#opening-md-files')).toBeNull();
    expect(hover('#images')).toBeNull();
    // The outline's links carry the app's own address (http://localhost:4200/#…).
    const appPage = new URL(document.URL);
    appPage.hash = 'images';
    expect(hover(appPage.href)).toBeNull();
    expect(component.reader.linkStatus()).toBeNull();
  });

  it('sends the document, unsaved edits included, to a reader window (View > Reading View)', async () => {
    const openReaderWindow = vi.fn();
    vi.stubGlobal('mdzipStudio', { ...(window.mdzipStudio ?? {}), openReaderWindow });
    await component.openReadingView();
    expect(openReaderWindow).not.toHaveBeenCalled(); // nothing open

    await component.createNewDocument('markdown');
    await component.openReadingView();
    expect(openReaderWindow).toHaveBeenCalledOnce();
    const snapshot = openReaderWindow.mock.calls[0][0];
    expect(snapshot).toMatchObject({ fileName: 'untitled.md', title: 'Untitled' });
    expect(ArrayBuffer.isView(snapshot.bytes)).toBe(true);
  });

  it('shows a document in a reader window: its title, contents, and nothing to save', async () => {
    const app = component as unknown as { showReaderInThisWindow(snapshot: { bytes: Uint8Array; fileName: string; title: string }): Promise<void> };
    await app.showReaderInThisWindow({
      bytes: new TextEncoder().encode('# Field Notes\n\n## Monday\n\n## Tuesday\n'),
      fileName: 'notes.md',
      title: 'Notes',
    });

    expect(component.readerView()).toBe(true);
    expect(component.documentTitleDisplay()).toBe('Notes (Reading View)');
    expect(component.reader.strip()).toMatchObject({ label: 'Notes', title: 'Field Notes', status: '', onlineUrl: null });
    expect(component.reader.contents()[0].sections.map((section) => section.text)).toEqual(['Monday', 'Tuesday']);
    expect(component.needsSave()).toBe(false);

    // Save a Copy fails: the strip says so (there's no status bar).
    const saveCopy = vi.fn().mockRejectedValue(new Error('disk full'));
    vi.stubGlobal('mdzipStudio', { ...(window.mdzipStudio ?? {}), saveCopy });
    await component.saveReaderCopy();
    expect(saveCopy.mock.calls[0][0].fileName).toBe('notes.md');
    expect(component.reader.strip()?.status).toBe('Could not save a copy: disk full');
  });

  it('lists the sections of Known Issues in its contents, under the name the help gives it', async () => {
    const text = new TextEncoder().encode('# MDZip Studio Known Issues\n\n## Current Notes\n\n## Reporting Issues\n');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => text.slice().buffer }));
    const app = component as unknown as { showHelpInThisWindow(kind: 'known-issues', page: string | null, anchor: string | null): Promise<void> };
    await app.showHelpInThisWindow('known-issues', null, null);

    expect(component.reader.contents()).toEqual([{
      file: 'KNOWN_ISSUES.md',
      title: 'Known Issues',
      sections: [{ id: 'current-notes', text: 'Current Notes' }, { id: 'reporting-issues', text: 'Reporting Issues' }],
    }]);
    expect(component.documentTitleDisplay()).toBe('MDZip Studio Help: Known Issues');
    // A .md file: there are no other files to show.
    expect(component.sourceFormat()).toBe('markdown');
  });

  it('saves a copy of the help as it came, named for the version it describes', async () => {
    const built = await MdzPackagerCore.buildArchive([{ path: 'index.md', text: '# MDZip Studio Help\n' }], 'Help', {
      createIndex: false, mapFiles: false, filters: ['**/*'], title: 'MDZip Studio Help', mode: 'project', entryPoint: 'index.md',
    });
    const bytes = new Uint8Array(await built.blob.arrayBuffer());
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => bytes.slice().buffer });
    vi.stubGlobal('fetch', fetchMock);
    const saveCopy = vi.fn().mockResolvedValue({ canceled: false, filePath: 'C:/docs/help.mdz' });
    vi.stubGlobal('mdzipStudio', { ...(window.mdzipStudio ?? {}), saveCopy });
    const app = component as unknown as { showHelpInThisWindow(kind: 'studio-help', page: string | null, anchor: string | null): Promise<void> };
    await app.showHelpInThisWindow('studio-help', null, null);
    expect(fetchMock).toHaveBeenCalledWith('assets/help/mdzip-studio-help.mdz', { cache: 'no-store' });

    expect(component.canSaveReaderCopy()).toBe(true);
    await component.saveReaderCopy();
    const copy = saveCopy.mock.calls[0][0];
    expect(copy.fileName).toBe(`mdzip-studio-help-${APP_VERSION}.mdz`);
    expect(Array.from(copy.bytes)).toEqual(Array.from(bytes));
    // Still a help window.
    expect(component.readerView()).toBe(true);
  });

  it('gives a reading window the outline on the left without touching your setting, and no New/Open shortcuts', () => {
    const setViewSetting = vi.fn();
    vi.stubGlobal('mdzipStudio', { ...(window.mdzipStudio ?? {}), setViewSetting });
    component.readerView.set(true);

    expect(component.helpOutlineOptions()).toMatchObject({ visible: true, position: 'left' });
    // The page has no file on disk, but closing the window shouldn't offer to save it.
    expect(component.needsSave()).toBe(false);
    component.onOutlineVisibilityChanged(false);
    component.onOutlineWidthChanged(300);
    expect(setViewSetting).not.toHaveBeenCalled();

    const newArchive = vi.spyOn(component, 'newArchive');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, metaKey: true }));
    expect(newArchive).not.toHaveBeenCalled();
  });

  it('routes manifest editor changes into Studio archive state', async () => {
    await component.createNewDocument('markdown');
    component.onManifestEditorChange({ field: 'title', value: 'Updated title' });
    component.onManifestEditorChange({ field: 'mode', value: 'project' });
    component.onManifestEditorChange({ field: 'author', value: 'Ada Lovelace' });

    expect(component.currentArchive()?.name).toBe('Updated title');
    expect(component.currentArchive()?.mode).toBe('project');
    expect(component.currentArchive()?.manifest.mode).toBe('project');
    expect(component.metadataField('author')).toBe('Ada Lovelace');
  });

  it('uses the archive name as the centered document title', async () => {
    await component.createNewDocument('markdown');
    expect(component.documentTitle()).toBe('Untitled');

    component.onManifestEditorChange({ field: 'title', value: 'Manifest title' });

    expect(component.documentTitle()).toBe('Manifest title');
  });

  // ── Status-bar document stats (issue #16) ────────────────────────────────

  it('computes live document stats from a markdown snapshot', () => {
    component.onWorkspaceSnapshotChanged({
      currentPathType: 'markdown',
      currentText: 'Hello world\n\nThree more words',
    } as never);

    expect(component.documentStats()).toMatchObject({ words: 5, lines: 3 });
  });

  it('clears document stats when a non-markdown entry is in view', () => {
    component.onWorkspaceSnapshotChanged({ currentPathType: 'markdown', currentText: 'x' } as never);
    expect(component.documentStats()).not.toBeNull();

    component.onWorkspaceSnapshotChanged({ currentPathType: 'manifest', currentText: '{}' } as never);
    expect(component.documentStats()).toBeNull();
  });

  it('does not show a stats label with no document open', () => {
    component.documentStats.set({
      words: 3, characters: 10, charactersNoSpaces: 8, lines: 1, readingTimeMinutes: 0,
    });
    expect(component.currentArchive()).toBeNull();
    expect(component.documentStatsLabel()).toBeNull();
  });

  it('formats the stats label and adds reading time past a minute', async () => {
    await component.createNewDocument('markdown');
    component.documentStats.set({
      words: 1200, characters: 6000, charactersNoSpaces: 5000, lines: 40, readingTimeMinutes: 6,
    });
    expect(component.documentStatsLabel()).toBe('1,200 words · 6,000 chars · 40 lines · 6 min read');
  });

  // ── Auto heading from file name (issue #18) ──────────────────────────────

  it('seeds a heading from the file name when opening an empty, named .md', async () => {
    const app = component as unknown as {
      openDocumentBytes(bytes: Uint8Array, name: string, filePath?: string, readOnly?: boolean, recordRecent?: boolean): Promise<void>;
    };
    await app.openDocumentBytes(new TextEncoder().encode(''), 'my-trip-notes.md', 'C:/docs/my-trip-notes.md', false, false);

    expect(component.documents()[0]?.content).toBe('# My Trip Notes\n');
    expect(component.headingAutoInserted()).toBe(true);
    expect(component.needsSave()).toBe(true);
  });

  it('leaves an empty file blank for default and repo-meta names', async () => {
    const app = component as unknown as {
      openDocumentBytes(bytes: Uint8Array, name: string, filePath?: string, readOnly?: boolean, recordRecent?: boolean): Promise<void>;
    };
    for (const fileName of ['Untitled.md', 'README.md', 'index.md']) {
      await app.openDocumentBytes(new TextEncoder().encode(''), fileName, `C:/docs/${fileName}`, false, false);
      expect(component.documents()[0]?.content).toBe('');
      expect(component.headingAutoInserted()).toBe(false);
    }
  });

  it('does not seed a heading when the opened file already has content', async () => {
    const app = component as unknown as {
      openDocumentBytes(bytes: Uint8Array, name: string, filePath?: string, readOnly?: boolean, recordRecent?: boolean): Promise<void>;
    };
    await app.openDocumentBytes(new TextEncoder().encode('already here'), 'my-notes.md', 'C:/docs/my-notes.md', false, false);

    expect(component.documents()[0]?.content).toBe('already here');
    expect(component.headingAutoInserted()).toBe(false);
  });

  it('opens every Markdown extension as Markdown, named without its extension', async () => {
    const app = component as unknown as {
      openDocumentBytes(bytes: Uint8Array, name: string, filePath?: string, readOnly?: boolean, recordRecent?: boolean): Promise<void>;
    };
    for (const fileName of ['plan.markdown', 'plan.mdown', 'plan.mkdn', 'Plan.MKD', 'plan.mdwn', 'plan.mdtxt', 'plan.mdtext']) {
      await app.openDocumentBytes(new TextEncoder().encode('# Plan\n'), fileName, `C:/docs/${fileName}`, false, false);
      expect(component.sourceFormat()).toBe('markdown');
      expect(component.documents()[0]?.content).toBe('# Plan\n');
      expect(component.currentArchive()?.name.toLowerCase()).toBe('plan');
    }
  });

  // ── Auto heading from file name for .mdz (issue #19) ─────────────────────

  const buildMdz = async (entryText: string, title = 'Draft', mode: 'document' | 'project' = 'document') => {
    const built = await MdzPackagerCore.buildArchive(
      [{ path: 'index.md', text: entryText }],
      title,
      { createIndex: false, mapFiles: false, filters: ['**/*'], title, mode, entryPoint: 'index.md' },
    );
    return new Uint8Array(await built.blob.arrayBuffer());
  };

  const openMdzEntryText = async () =>
    (await MdzArchiveCore.open(component.workspaceBytes() ?? new Uint8Array())).readText('index.md');

  it('seeds a heading from the file name when a .mdz entry-point document is empty', async () => {
    const app = component as unknown as {
      openDocumentBytes(bytes: Uint8Array, name: string, filePath?: string, readOnly?: boolean, recordRecent?: boolean): Promise<void>;
    };
    await app.openDocumentBytes(await buildMdz(''), 'quarterly-plan.mdz', 'C:/docs/quarterly-plan.mdz', false, false);

    expect(await openMdzEntryText()).toBe('# Quarterly Plan\n');
    expect(component.headingAutoInserted()).toBe(true);
    expect(component.needsSave()).toBe(true);
  });

  it('leaves an empty .mdz entry-point blank for default and repo-meta names', async () => {
    const app = component as unknown as {
      openDocumentBytes(bytes: Uint8Array, name: string, filePath?: string, readOnly?: boolean, recordRecent?: boolean): Promise<void>;
    };
    for (const fileName of ['My Document.mdz', 'CHANGELOG.mdz']) {
      await app.openDocumentBytes(await buildMdz(''), fileName, `C:/docs/${fileName}`, false, false);
      expect(await openMdzEntryText()).toBe('');
      expect(component.headingAutoInserted()).toBe(false);
    }
  });

  it('does not seed a heading when the .mdz entry-point already has content', async () => {
    const app = component as unknown as {
      openDocumentBytes(bytes: Uint8Array, name: string, filePath?: string, readOnly?: boolean, recordRecent?: boolean): Promise<void>;
    };
    await app.openDocumentBytes(await buildMdz('# Existing\n'), 'quarterly-plan.mdz', 'C:/docs/quarterly-plan.mdz', false, false);

    expect(await openMdzEntryText()).toBe('# Existing\n');
    expect(component.headingAutoInserted()).toBe(false);
  });

  it('does not seed a heading into a project-mode .mdz', async () => {
    const app = component as unknown as {
      openDocumentBytes(bytes: Uint8Array, name: string, filePath?: string, readOnly?: boolean, recordRecent?: boolean): Promise<void>;
    };
    await app.openDocumentBytes(await buildMdz('', 'Handbook', 'project'), 'team-handbook.mdz', 'C:/docs/team-handbook.mdz', false, false);

    expect(await openMdzEntryText()).toBe('');
    expect(component.headingAutoInserted()).toBe(false);
  });

  it('saves manifest edits made in the editor, custom fields included (#43)', async () => {
    // The editor's manifest view (form + JSON editor) is where the manifest is
    // edited. Save patches Studio's copy into the flushed bytes, so that copy
    // must follow the editor's or it would put the old values back.
    const withManifest = async (bytes: Uint8Array, change: (m: Record<string, unknown>) => void) => {
      const manifest = await (await MdzArchiveCore.open(bytes)).readManifest() as unknown as Record<string, unknown>;
      change(manifest);
      const result = await MdzArchiveCore.updateFiles(bytes, [], [], { manifest: manifest as never });
      return { bytes: new Uint8Array(await result.blob.arrayBuffer()), manifest };
    };
    const app = component as unknown as {
      openDocumentBytes(bytes: Uint8Array, name: string, filePath?: string, readOnly?: boolean, recordRecent?: boolean): Promise<void>;
      flushWorkspaceEdits(): Promise<unknown>;
      buildDocumentBytes(archive: unknown): Promise<Uint8Array>;
      workspaceEditor?: unknown;
    };
    const before = await withManifest(await buildMdz('# Hi\n', 'Before'), (m) => { m['reviewer'] = 'Ada'; });
    await app.openDocumentBytes(before.bytes, 'notes.mdz', 'C:/docs/notes.mdz', false, false);
    expect((component.currentArchive()?.manifest.metadata as Record<string, unknown>)['reviewer']).toBe('Ada');

    const edited = await withManifest(before.bytes, (m) => {
      m['title'] = 'After';
      m['ticket'] = 'MDZ-43';
      delete m['reviewer'];
    });
    app.workspaceEditor = {
      flush: vi.fn().mockResolvedValue({ bytes: new Blob([edited.bytes as BlobPart]), workspace: { manifest: edited.manifest }, state: {} }),
    };
    await app.flushWorkspaceEdits();
    const saved = await (await MdzArchiveCore.open(await app.buildDocumentBytes(component.currentArchive()))).readManifest() as unknown as Record<string, unknown>;

    expect(saved['title']).toBe('After');
    expect(saved['ticket']).toBe('MDZ-43');
    expect(saved).not.toHaveProperty('reviewer');
  });

  it('stores the library conversion context for an intercepted image action', () => {
    const context = {
      insertMarkdown: vi.fn(),
      convertToMdz: vi.fn(),
    } as unknown as MdzipConversionContext;
    const file = new File(['image'], 'photo.png', { type: 'image/png' });
    expect(component.handleConversionRequested({ kind: 'image-file', file }, context)).toBe(true);
    expect(component.imageDestinationDialogOpen()).toBe(true);

    component.cancelImageDestination();
  });

  it('renders relative images for a Markdown file opened from disk', async () => {
    // Regression guard for two bugs that fought each other:
    //
    // - Rendering the preview with data: image srcs makes relative .md images
    //   appear, but reserializing/redecoding large data URIs on every keystroke
    //   makes typing slow.
    // - Moving image resolution to mount keeps typing fast with cached blob:
    //   URLs, but the editor's progressive image path may remove the relative
    //   src before mount runs. The mdzip-studio-src marker must survive
    //   sanitization so mount can still resolve the loose sibling file.
    const originalBridge = window.mdzipStudio;
    const originalCreateObjectUrl = URL.createObjectURL;
    const originalRevokeObjectUrl = URL.revokeObjectURL;
    const createObjectUrl = vi.fn().mockReturnValue('blob:studio/patio');
    const readMarkdownAsset = vi.fn().mockResolvedValue({
      dataUri: 'data:image/png;base64,aW1hZ2U=',
    });
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: createObjectUrl,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });
    window.mdzipStudio = {
      ...originalBridge,
      readMarkdownAsset,
    };

    const app = component as unknown as {
      openDocumentBytes(
        bytes: Uint8Array,
        name: string,
        filePath?: string,
        readOnly?: boolean,
        recordRecent?: boolean
      ): Promise<void>;
    };

    try {
      await app.openDocumentBytes(
        new TextEncoder().encode('![patio](./images/patio.png)'),
        'patio.md',
        'C:/docs/patio.md',
        false,
        false
      );

      const relativeImages = component.markdownExtensions.find((extension) =>
        extension.name === 'studio-relative-images-mounted'
      );
      expect(relativeImages).toBeTruthy();

      const renderer = new MdzipRenderingService(undefined, relativeImages ? [relativeImages] : []);
      const html = await renderer.renderMarkdown('![patio](./images/patio.png)', {
        currentPath: 'index.md',
        sourceFormat: 'markdown',
        colorScheme: 'light',
        mode: 'editable',
        manifest: null,
        signal: new AbortController().signal,
      });
      const container = document.createElement('div');
      container.innerHTML = html;
      // Simulate MdzipWorkspaceView.mountProgressivePreview(), which removes
      // relative src before extension mounts. Without the marker attribute, this
      // is the live-app path that leaves images broken.
      container.querySelector('img')?.removeAttribute('src');
      await relativeImages?.mount?.(container, {
        currentPath: 'index.md',
        sourceFormat: 'markdown',
        colorScheme: 'light',
        mode: 'editable',
        manifest: null,
        signal: new AbortController().signal,
      });

      expect(readMarkdownAsset).toHaveBeenCalledWith({
        documentPath: 'C:/docs/patio.md',
        relativePath: 'images/patio.png',
      });
      expect(createObjectUrl).toHaveBeenCalledOnce();
      expect(html).toContain('src="./images/patio.png"');
      expect(html).toContain('mdzip-studio-src="./images/patio.png"');
      expect(html).toContain('alt="patio"');
      expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:studio/patio');

      const rerenderedHtml = await renderer.renderMarkdown('![patio](./images/patio.png)\n\nTyping...', {
        currentPath: 'index.md',
        sourceFormat: 'markdown',
        colorScheme: 'light',
        mode: 'editable',
        manifest: null,
        signal: new AbortController().signal,
      });

      expect(readMarkdownAsset).toHaveBeenCalledOnce();
      expect(createObjectUrl).toHaveBeenCalledOnce();
      expect(rerenderedHtml).toContain('mdzip-studio-src="./images/patio.png"');

      const rerenderedContainer = document.createElement('div');
      rerenderedContainer.innerHTML = rerenderedHtml;
      expect(rerenderedContainer.querySelector('img')?.getAttribute('src')).toBeNull();
      await relativeImages?.mount?.(rerenderedContainer, {
        currentPath: 'index.md',
        sourceFormat: 'markdown',
        colorScheme: 'light',
        mode: 'editable',
        manifest: null,
        signal: new AbortController().signal,
      });

      expect(readMarkdownAsset).toHaveBeenCalledOnce();
      expect(createObjectUrl).toHaveBeenCalledOnce();
      expect(rerenderedContainer.querySelector('img')?.getAttribute('src')).toBe('blob:studio/patio');
    } finally {
      window.mdzipStudio = originalBridge;
      Object.defineProperty(URL, 'createObjectURL', {
        configurable: true,
        value: originalCreateObjectUrl,
      });
      Object.defineProperty(URL, 'revokeObjectURL', {
        configurable: true,
        value: originalRevokeObjectUrl,
      });
    }
  });

  it('renders a percent-encoded relative image after reopening a Markdown file', async () => {
    // Inserting `pasted 2.png` writes `images/pasted%202.png`. Reopening the
    // saved file must still read the sibling at its decoded on-disk name.
    const originalBridge = window.mdzipStudio;
    const originalCreateObjectUrl = URL.createObjectURL;
    const readMarkdownAsset = vi.fn().mockResolvedValue({
      dataUri: 'data:image/png;base64,aW1hZ2U=',
    });
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn().mockReturnValue('blob:studio/pasted-2'),
    });
    window.mdzipStudio = { ...originalBridge, readMarkdownAsset };

    const app = component as unknown as {
      openDocumentBytes(
        bytes: Uint8Array,
        name: string,
        filePath?: string,
        readOnly?: boolean,
        recordRecent?: boolean
      ): Promise<void>;
    };
    const markdown = '![pasted 2](images/pasted%202.png)';
    const context = {
      currentPath: 'index.md',
      sourceFormat: 'markdown' as const,
      colorScheme: 'light' as const,
      mode: 'editable' as const,
      manifest: null,
      signal: new AbortController().signal,
    };

    try {
      await app.openDocumentBytes(new TextEncoder().encode(markdown), 'index.md', 'C:/docs/index.md', false, false);
      const relativeImages = component.markdownExtensions.find((extension) =>
        extension.name === 'studio-relative-images-mounted'
      );
      const renderer = new MdzipRenderingService(undefined, relativeImages ? [relativeImages] : []);
      const html = await renderer.renderMarkdown(markdown, context);
      const container = document.createElement('div');
      container.innerHTML = html;
      container.querySelector('img')?.removeAttribute('src');
      await relativeImages?.mount?.(container, context);

      expect(readMarkdownAsset).toHaveBeenCalledWith({
        documentPath: 'C:/docs/index.md',
        relativePath: 'images/pasted 2.png',
      });
      expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:studio/pasted-2');
    } finally {
      window.mdzipStudio = originalBridge;
      Object.defineProperty(URL, 'createObjectURL', {
        configurable: true,
        value: originalCreateObjectUrl,
      });
    }
  });

  it('keeps the preview in place on a theme change: every extension can take one', () => {
    // The editor draws the whole preview again, from the top, if one can't.
    const extensions = [...component.markdownExtensions, ...component.documentExtensions(), ...component.recentPreviewExtensions];
    const redraws = extensions.filter((extension) => !extension.updateColorScheme
      && (extension.transformMarkdown || extension.transformHtml || extension.finishHtml || extension.mount));
    expect(redraws.map((extension) => extension.name)).toEqual([]);
  });

  it('honors raw HTML image height and alignment attributes in preview', async () => {
    const imageLayout = component.markdownExtensions.find((extension) =>
      extension.name === 'studio-html-image-layout'
    );
    expect(imageLayout).toBeTruthy();

    const container = document.createElement('div');
    container.innerHTML = '<img src="images/a.png" alt="A" height="300" align="right">';

    await imageLayout?.mount?.(container, {
      currentPath: 'index.md',
      sourceFormat: 'mdz',
      colorScheme: 'light',
      mode: 'editable',
      manifest: null,
      signal: new AbortController().signal,
    });

    const img = container.querySelector('img');
    expect(img?.style.height).toBe('300px');
    expect(img?.style.width).toBe('auto');
    expect(img?.style.cssFloat).toBe('right');
  });

  it('unpacks an MDZip archive into folder entries with relative paths intact', async () => {
    const built = await MdzPackagerCore.buildArchive(
      [
        { path: 'index.md', text: '# Demo\n\n![Photo](images/photo.png)\n' },
        { path: 'images/photo.png', data: new Uint8Array([1, 2, 3]) },
      ],
      'demo',
      {
        createIndex: false,
        mapFiles: false,
        filters: ['**/*'],
        title: 'Demo',
        mode: 'document',
        entryPoint: 'index.md',
      }
    );
    const archiveBytes = new Uint8Array(await built.blob.arrayBuffer());
    interface UnpackWritePayload {
      defaultFolderName: string;
      entries: { path: string; bytes: number[] }[];
    }
    // Captured via a holder object: a plain `let` assigned only inside the mock
    // callback stays narrowed to its `null` initializer at the assertions below.
    const captured: { writePayload: UnpackWritePayload | null } = { writePayload: null };
    const originalBridge = (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio;
    (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio = {
      pickMdzForUnpack: vi.fn().mockResolvedValue({
        canceled: false,
        name: 'demo.mdz',
        bytes: Array.from(archiveBytes),
      }),
      writeUnpackedFolder: vi.fn().mockImplementation(async (payload: UnpackWritePayload) => {
        captured.writePayload = payload;
        return { canceled: false, folderPath: 'C:/docs/demo', fileCount: payload.entries.length };
      }),
      showInFolder: vi.fn().mockResolvedValue({ ok: true }),
    };

    try {
      await component.unpackMdzToFolder();

      const writePayload = captured.writePayload;
      expect(writePayload?.defaultFolderName).toBe('demo');
      expect(writePayload?.entries.map((entry) => entry.path).sort()).toEqual([
        'images/photo.png',
        'index.md',
        'manifest.json',
      ]);
      const markdown = new TextDecoder().decode(new Uint8Array(
        writePayload?.entries.find((entry) => entry.path === 'index.md')?.bytes ?? []
      ));
      expect(markdown).toContain('![Photo](images/photo.png)');
      expect(component.statusMessage()).toContain('Unpacked 3 files');
    } finally {
      window.mdzipStudio = originalBridge;
    }
  });

  it('canInsertTemplateFile is true for any open document, .md included', async () => {
    const app = component as unknown as {
      openDocumentBytes(
        bytes: Uint8Array,
        name: string,
        filePath?: string,
        readOnly?: boolean,
        recordRecent?: boolean
      ): Promise<void>;
    };

    expect(component.canInsertTemplateFile()).toBe(false);

    // A plain .md counts too — insertTemplateFile() routes it through the
    // Convert-to-MDZip prompt rather than treating the item as unavailable
    // (Electron's native Windows menu can't render a disabled item at all).
    await app.openDocumentBytes(new TextEncoder().encode('# Patio\n'), 'Patio.md', 'C:/docs/Patio.md', false, false);
    expect(component.canInsertTemplateFile()).toBe(true);
  });

  it('routes Insert AGENTS.md on a .md document through Convert to MDZip, then inserts', async () => {
    const app = component as unknown as {
      openDocumentBytes(
        bytes: Uint8Array,
        name: string,
        filePath?: string,
        readOnly?: boolean,
        recordRecent?: boolean
      ): Promise<void>;
      insertTemplateFile(kind: 'agents' | 'readme'): Promise<void>;
      convertThenInsertTemplate(kind: 'agents' | 'readme'): Promise<void>;
    };
    await app.openDocumentBytes(new TextEncoder().encode('# Patio\n'), 'Patio.md', 'C:/docs/Patio.md', false, false);
    expect(component.sourceFormat()).toBe('markdown');

    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: async () => '# AGENTS\n\nGuidance.' });
    vi.stubGlobal('fetch', fetchMock);

    await app.insertTemplateFile('agents');

    // Not converted yet — the prompt is shown first, nothing fetched.
    expect(component.convertDialogOpen()).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();

    // confirmConvertToMdz() itself fires this off without awaiting it (matches
    // the pre-existing convertPendingMarkdownToMdz path it mirrors); drive the
    // same underlying work directly here so the assertions below are deterministic.
    await app.convertThenInsertTemplate('agents');

    expect(component.sourceFormat()).toBe('mdz');
    expect(component.currentArchive()?.path).toBeUndefined();
    expect(component.statusMessage()).toContain('Converted to MDZip and added AGENTS.md');
    const opened = await MdzArchiveCore.open(component.workspaceBytes() ?? new Uint8Array());
    expect(opened.listPaths()).toContain('AGENTS.md');
  });

  it('cancels the pending template insert when Convert to MDZip is dismissed', async () => {
    const app = component as unknown as {
      openDocumentBytes(
        bytes: Uint8Array,
        name: string,
        filePath?: string,
        readOnly?: boolean,
        recordRecent?: boolean
      ): Promise<void>;
      insertTemplateFile(kind: 'agents' | 'readme'): Promise<void>;
    };
    await app.openDocumentBytes(new TextEncoder().encode('# Patio\n'), 'Patio.md', 'C:/docs/Patio.md', false, false);

    await app.insertTemplateFile('readme');
    expect(component.convertDialogOpen()).toBe(true);

    component.cancelConvertToMdz();

    expect(component.convertDialogOpen()).toBe(false);
    expect(component.sourceFormat()).toBe('markdown');

    // Confirming a later, unrelated convert prompt must not still try to
    // insert a template — the canceled request should not linger.
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    component.convertDialogOpen.set(true);
    component.confirmConvertToMdz();
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('inserts AGENTS.md into the open archive without a prompt when none exists', async () => {
    const built = await MdzPackagerCore.buildArchive(
      [{ path: 'index.md', text: '# Demo\n' }],
      'demo',
      { createIndex: false, mapFiles: false, filters: ['**/*'], title: 'Demo', mode: 'document', entryPoint: 'index.md' }
    );
    const app = component as unknown as {
      openDocumentBytes(
        bytes: Uint8Array,
        name: string,
        filePath?: string,
        readOnly?: boolean,
        recordRecent?: boolean
      ): Promise<void>;
      insertTemplateFile(kind: 'agents' | 'readme'): Promise<void>;
    };
    await app.openDocumentBytes(
      new Uint8Array(await built.blob.arrayBuffer()),
      'demo.mdz',
      'C:/docs/demo.mdz',
      false,
      false
    );

    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: async () => '# AGENTS\n\nGuidance.' });
    vi.stubGlobal('fetch', fetchMock);

    await app.insertTemplateFile('agents');

    expect(fetchMock).toHaveBeenCalledWith('assets/templates/embedded-agents-guide.md', { cache: 'no-store' });
    expect(component.insertTemplateDialogOpen()).toBe(false);
    expect(component.isDirty()).toBe(true);
    expect(component.statusMessage()).toContain('Added AGENTS.md');
    const opened = await MdzArchiveCore.open(component.workspaceBytes() ?? new Uint8Array());
    expect(opened.listPaths()).toContain('AGENTS.md');
  });

  it('keeps an inserted AGENTS.md unsaved through the editor reload, an undo and a new open (#28)', async () => {
    const built = await MdzPackagerCore.buildArchive(
      [{ path: 'index.md', text: '# Demo\n' }],
      'demo',
      { createIndex: false, mapFiles: false, filters: ['**/*'], title: 'Demo', mode: 'document', entryPoint: 'index.md' }
    );
    const bytes = new Uint8Array(await built.blob.arrayBuffer());
    const app = component as unknown as {
      openDocumentBytes(bytes: Uint8Array, name: string, filePath?: string, readOnly?: boolean, recordRecent?: boolean): Promise<void>;
      insertTemplateFile(kind: 'agents' | 'readme'): Promise<void>;
    };
    await app.openDocumentBytes(bytes, 'demo.mdz', 'C:/docs/demo.mdz', false, false);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, text: async () => '# AGENTS\n' }));

    await app.insertTemplateFile('agents');
    // The editor loads the new bytes and reports them as clean.
    component.onWorkspaceChanged({
      bytes: component.workspaceBytes() ?? new Uint8Array(),
      snapshot: { dirty: false, currentPath: 'index.md' },
    } as never);
    expect(component.isDirty()).toBe(true);

    // Typing and then undoing brings the editor back to "clean".
    component.onWorkspaceDirtyChanged({ dirty: true } as never);
    component.onWorkspaceDirtyChanged({ dirty: false } as never);
    expect(component.isDirty()).toBe(true);

    // Opening another document starts clean again.
    await app.openDocumentBytes(bytes, 'other.mdz', 'C:/docs/other.mdz', false, false);
    component.onWorkspaceChanged({
      bytes,
      snapshot: { dirty: false, currentPath: 'index.md' },
    } as never);
    expect(component.isDirty()).toBe(false);
  });

  it('prompts instead of silently overwriting an existing AGENTS.md, and replaces it on confirm', async () => {
    const built = await MdzPackagerCore.buildArchive(
      [
        { path: 'index.md', text: '# Demo\n' },
        { path: 'AGENTS.md', text: 'old guidance' },
      ],
      'demo',
      { createIndex: false, mapFiles: false, filters: ['**/*'], title: 'Demo', mode: 'document', entryPoint: 'index.md' }
    );
    const app = component as unknown as {
      openDocumentBytes(
        bytes: Uint8Array,
        name: string,
        filePath?: string,
        readOnly?: boolean,
        recordRecent?: boolean
      ): Promise<void>;
      insertTemplateFile(kind: 'agents' | 'readme'): Promise<void>;
      performInsertTemplate(kind: 'agents' | 'readme', bytes: Uint8Array, replacing: boolean): Promise<void>;
    };
    const archiveBytes = new Uint8Array(await built.blob.arrayBuffer());
    await app.openDocumentBytes(archiveBytes, 'demo.mdz', 'C:/docs/demo.mdz', false, false);

    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: async () => '# AGENTS\n\nNew guidance.' });
    vi.stubGlobal('fetch', fetchMock);

    await app.insertTemplateFile('agents');

    // Existing file found: prompts instead of writing.
    expect(component.insertTemplateDialogOpen()).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();

    await app.performInsertTemplate('agents', archiveBytes, true);

    expect(component.statusMessage()).toContain('Replaced AGENTS.md');
    const opened = await MdzArchiveCore.open(component.workspaceBytes() ?? new Uint8Array());
    expect(opened.listPaths().filter((entry) => entry.toLowerCase() === 'agents.md')).toHaveLength(1);
    expect(await opened.readText('AGENTS.md')).toContain('New guidance.');
  });

  describe('Extract… then Open / Show in Folder', () => {
    let originalBridge: typeof window.mdzipStudio;
    beforeEach(() => {
      originalBridge = window.mdzipStudio;
    });
    afterEach(() => {
      window.mdzipStudio = originalBridge;
    });

    function appWith(bridge: Record<string, unknown>): AppComponent {
      (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio = bridge;
      let app!: AppComponent;
      runInInjectionContext(TestBed.inject(Injector), () => {
        app = new AppComponent(
          TestBed.inject(ArchiveService),
          TestBed.inject(PrintService),
          TestBed.inject(StorageService),
          TestBed.inject(ValidationService),
          TestBed.inject(NgZone),
        );
      });
      return app;
    }
    const docx = { path: 'styles/reference.docx', bytes: new Uint8Array([1, 2]) };

    it('one file: remembers it for Open and Show in Folder while the status bar names it', async () => {
      const openExtracted = vi.fn().mockResolvedValue({ ok: true });
      const showInFolder = vi.fn().mockResolvedValue({ ok: true });
      const extractFiles = vi.fn().mockResolvedValue({ canceled: false, targetPath: 'C:/out/reference.docx', fileCount: 1 });
      const app = appWith({ extractFiles, openExtracted, showInFolder });
      try {
        await app.handleExtractFiles!({ files: [docx], selection: { files: [docx.path], folders: [] } } as never);
        expect(app.statusMessage()).toBe('Extracted to C:/out/reference.docx');
        expect(app.lastExtract()).toEqual({ path: 'C:/out/reference.docx', folder: false, message: 'Extracted to C:/out/reference.docx' });
        await app.openExtracted();
        expect(openExtracted).toHaveBeenCalledTimes(1);
        await app.showExtracted();
        expect(showInFolder).toHaveBeenCalledWith('C:/out/reference.docx');
      } finally {
        app.ngOnDestroy();
      }
    });

    it('a folder: Open Folder only; nothing remembered when canceled', async () => {
      const extractFiles = vi.fn()
        .mockResolvedValueOnce({ canceled: false, targetPath: 'C:/out', fileCount: 2 })
        .mockResolvedValueOnce({ canceled: true });
      const app = appWith({ extractFiles });
      try {
        await app.handleExtractFiles!({ files: [docx, docx], selection: { files: [], folders: ['styles'] } } as never);
        expect(app.lastExtract()).toEqual({ path: 'C:/out', folder: true, message: 'Extracted 2 files to C:/out' });
        await app.handleExtractFiles!({ files: [docx], selection: { files: [docx.path], folders: [] } } as never);
        expect(app.lastExtract()?.path).toBe('C:/out');
      } finally {
        app.ngOnDestroy();
      }
    });
  });

  describe('Open in <app> with the saves coming back (#29)', () => {
    let originalBridge: typeof window.mdzipStudio;
    beforeEach(() => {
      originalBridge = window.mdzipStudio;
    });
    afterEach(() => {
      window.mdzipStudio = originalBridge;
    });

    type ExternalApp = {
      workspaceEditor: unknown;
      applyExternalChange(change: { token: string; path: string; bytes: Uint8Array }): Promise<void>;
      externalEditToken: string;
    };
    const target = { path: 'styles/reference.docx', isMarkdown: false, isImage: false, isManifest: false, isEntryPoint: false };
    const v1 = new Uint8Array([1, 1]);
    const v2 = new Uint8Array([2, 2]);

    function setup(bridge: Record<string, unknown> = {}) {
      let inDocument: Uint8Array = v1;
      const editExternally = vi.fn().mockResolvedValue({ ok: true, filePath: 'C:/tmp/reference.docx' });
      const stopExternalEdits = vi.fn().mockResolvedValue({ ok: true });
      (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio = {
        platform: 'win32',
        appForFile: vi.fn().mockResolvedValue({ name: 'Word' }),
        editExternally,
        stopExternalEdits,
        onExternalFileChanged: () => () => {},
        ...bridge,
      };
      let app!: AppComponent;
      runInInjectionContext(TestBed.inject(Injector), () => {
        app = new AppComponent(
          TestBed.inject(ArchiveService),
          TestBed.inject(PrintService),
          TestBed.inject(StorageService),
          TestBed.inject(ValidationService),
          TestBed.inject(NgZone),
        );
      });
      const editor = {
        extractFiles: vi.fn(async (paths: string[]) => paths.map((path) => ({ path, bytes: inDocument }))),
        replaceAsset: vi.fn(async (_path: string, bytes: Uint8Array) => { inDocument = bytes; return true; }),
        refreshFileActions: vi.fn(),
      };
      (app as unknown as ExternalApp).workspaceEditor = editor;
      return {
        app, editor, editExternally, stopExternalEdits,
        external: app as unknown as ExternalApp,
        setInDocument: (bytes: Uint8Array) => { inDocument = bytes; },
      };
    }
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
    const label = (app: AppComponent, id: string) => {
      const action = app.hostFileActions.find((item) => item.id === id)!;
      return typeof action.label === 'function' ? action.label(target) : action.label;
    };

    it("names the app the system opens the file with, once Windows has said", async () => {
      const { app, editor } = setup();
      try {
        expect(label(app, 'open-in-app')).toBe('Open in Default App');
        await flush();
        expect(editor.refreshFileActions).toHaveBeenCalled();
        expect(label(app, 'open-in-app')).toBe('Open in Word');
        expect(app.hostFileActions.find((item) => item.primary)?.id).toBe('open-in-app');
        expect(app.hostFileActions.every((item) => !item.appliesTo?.({ ...target, path: 'index.md', isMarkdown: true }))).toBe(true);
      } finally {
        app.ngOnDestroy();
      }
    });

    it("sends the file's bytes out, and each save there replaces it in the document", async () => {
      const { app, editor, editExternally, external } = setup();
      try {
        label(app, 'open-in-app');
        await flush();
        await app.editExternally(target.path, 'open');
        expect(editExternally).toHaveBeenCalledWith(expect.objectContaining({
          path: target.path, bytes: v1, watchChanges: true, how: 'open', token: external.externalEditToken,
        }));
        expect(app.fileNote(target)).toBe('Open in Word. Each time you save there, the change comes back here.');

        await external.applyExternalChange({ token: external.externalEditToken, path: target.path, bytes: v2 });
        expect(editor.replaceAsset).toHaveBeenCalledWith(target.path, v2);
        expect(app.statusMessage()).toBe('Updated styles/reference.docx from Word. Save the document to keep it');
        expect(app.fileNote(target)).toMatch(/^Open in Word\. Brought back at .+; save the document to keep it\.$/);
      } finally {
        app.ngOnDestroy();
      }
    });

    it('asks before a save there replaces a file that also changed in the document', async () => {
      const confirmExternalReplace = vi.fn().mockResolvedValue({ replace: false });
      const { app, editor, external, setInDocument } = setup({ confirmExternalReplace });
      try {
        await app.editExternally(target.path, 'open');
        setInDocument(new Uint8Array([9])); // Replace… in Studio meanwhile
        await external.applyExternalChange({ token: external.externalEditToken, path: target.path, bytes: v2 });
        expect(confirmExternalReplace).toHaveBeenCalledWith({ path: target.path, app: 'Word' });
        expect(editor.replaceAsset).not.toHaveBeenCalled();
        expect(app.statusMessage()).toBe("Kept this document's styles/reference.docx");
      } finally {
        app.ngOnDestroy();
      }
    });

    it('another document in the window stops the saves coming back', async () => {
      const { app, editor, external, stopExternalEdits } = setup();
      try {
        await app.editExternally(target.path, 'open');
        const oldToken = external.externalEditToken;
        TestBed.inject(ArchiveService).closeArchive();
        TestBed.tick();
        expect(stopExternalEdits).toHaveBeenCalled();
        expect(external.externalEditToken).not.toBe(oldToken);
        expect(app.fileNote(target)).toBeNull();
        await external.applyExternalChange({ token: oldToken, path: target.path, bytes: v2 });
        expect(editor.replaceAsset).not.toHaveBeenCalled();
      } finally {
        app.ngOnDestroy();
      }
    });
  });

  describe('Insert Word Template', () => {
    type WordApp = {
      openDocumentBytes(bytes: Uint8Array, name: string, filePath?: string, readOnly?: boolean, recordRecent?: boolean): Promise<void>;
      insertTemplateFile(kind: 'agents' | 'readme' | 'word'): Promise<void>;
    };
    const docx = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
    let originalBridge: typeof window.mdzipStudio;

    beforeEach(() => {
      originalBridge = window.mdzipStudio;
    });
    afterEach(() => {
      window.mdzipStudio = originalBridge;
    });

    async function openDemo(extra: { path: string; text: string }[] = [], manifest: Record<string, unknown> = {}): Promise<WordApp> {
      const built = await MdzPackagerCore.buildArchive(
        [{ path: 'index.md', text: '# Demo\n' }, ...extra],
        'demo',
        { createIndex: false, mapFiles: false, filters: ['**/*'], title: 'Demo', mode: 'document', entryPoint: 'index.md' }
      );
      let bytes = new Uint8Array(await built.blob.arrayBuffer());
      if (Object.keys(manifest).length) {
        const current = (await (await MdzArchiveCore.open(bytes)).readManifest()) ?? {};
        const updated = await MdzArchiveCore.updateFiles(bytes, [], [], { manifest: { ...current, ...manifest } as never });
        bytes = new Uint8Array(await updated.blob.arrayBuffer());
      }
      const app = component as unknown as WordApp;
      await app.openDocumentBytes(bytes, 'demo.mdz', 'C:/docs/demo.mdz', false, false);
      return app;
    }

    it("adds Pandoc's Word styles and names them in the manifest, keeping its other fields", async () => {
      const wordTemplate = vi.fn().mockResolvedValue({ bytes: docx, command: 'pandoc -o reference.docx --print-default-data-file reference.docx' });
      (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio = { wordTemplate };
      const app = await openDemo([], { pandoc: { other: 'kept' }, custom: 1 });

      await app.insertTemplateFile('word');

      expect(wordTemplate).toHaveBeenCalledTimes(1);
      expect(component.insertTemplateDialogOpen()).toBe(false);
      expect(component.isDirty()).toBe(true);
      expect(component.statusMessage()).toContain('Added styles/reference.docx');
      expect(component.wordTemplateNotice()).toEqual({
        kind: 'added',
        path: 'styles/reference.docx',
        command: 'pandoc -o reference.docx --print-default-data-file reference.docx',
      });
      const opened = await MdzArchiveCore.open(component.workspaceBytes() ?? new Uint8Array());
      expect(await opened.readBytes('styles/reference.docx')).toEqual(docx);
      const manifest = (await opened.readManifest()) as unknown as { pandoc: Record<string, unknown>; custom: number; title: string };
      expect(manifest.pandoc).toEqual({ other: 'kept', referenceDoc: 'styles/reference.docx' });
      expect(manifest.custom).toBe(1);
      expect(manifest.title).toBe('Demo');
    });

    it('asks before replacing the Word styles the manifest already names', async () => {
      const wordTemplate = vi.fn().mockResolvedValue({ bytes: docx, command: null });
      (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio = { wordTemplate };
      const app = await openDemo([{ path: 'styles/company.dotx', text: 'x' }], { pandoc: { referenceDoc: 'styles/company.dotx' } });

      await app.insertTemplateFile('word');

      expect(component.insertTemplateDialogOpen()).toBe(true);
      expect(component.insertTemplateDialogTitle()).toBe('Insert Word Template');
      expect(component.insertTemplateDialogMessage()).toContain('styles/company.dotx');
      expect(component.insertTemplateDialogMessage()).toContain('stays in the document');
      expect(wordTemplate).not.toHaveBeenCalled();
    });

    it("says why when Pandoc can't make the template, and leaves the document alone", async () => {
      (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio = {
        wordTemplate: vi.fn().mockResolvedValue({ error: true, message: "Pandoc isn't ready on this computer." }),
      };
      const app = await openDemo();
      const before = component.workspaceBytes();

      await app.insertTemplateFile('word');

      expect(component.wordTemplateNotice()).toEqual({ kind: 'error', message: "Pandoc isn't ready on this computer.", fix: null });
      expect(component.workspaceBytes()).toBe(before);
      expect(component.isDirty()).toBe(false);
    });
  });

  it('inserts a relative image reference through the library conversion context', async () => {
    const insertMarkdown = vi.fn().mockResolvedValue(true);
    const context = {
      insertMarkdown,
      convertToMdz: vi.fn(),
    } as unknown as MdzipConversionContext;

    const file = new File(['image'], 'team-photo.png', { type: 'image/png' });
    component.handleConversionRequested({ kind: 'image-file', file }, context);
    const app = component as unknown as {
      insertPendingMarkdown(text: string): Promise<boolean>;
      markdownImageReference(fileName: string, relativePath: string): string;
    };
    const reference = app.markdownImageReference(
      'team-photo.png',
      'project images/team photo.png'
    );

    expect(await app.insertPendingMarkdown(reference)).toBe(true);
    expect(insertMarkdown).toHaveBeenCalledWith(
      '![team photo](project%20images/team%20photo.png)'
    );

    component.cancelImageDestination();
  });

  describe('linked Markdown images use the editor insert dialog', () => {
    type LinkedImageApp = {
      writeLinkedMarkdownImage(file: File, relativeDirectory: string): Promise<void>;
    };

    function setup(decision: unknown) {
      const promptImageInsert = vi.fn().mockResolvedValue(decision);
      const formatImageInsert = vi.fn().mockReturnValue('<FORMATTED>');
      const insertMarkdown = vi.fn().mockResolvedValue(true);
      const context = {
        insertMarkdown,
        convertToMdz: vi.fn(),
        promptImageInsert,
        formatImageInsert,
      } as unknown as MdzipConversionContext;
      const file = new File(['image'], 'team-photo.png', { type: 'image/png' });
      component.handleConversionRequested({ kind: 'image-file', file }, context);
      const writeMarkdownImage = vi.fn().mockResolvedValue({
        filePath: 'C:/docs/project images/team-photo.png',
        relativePath: 'project images/team-photo.png',
      });
      (window as any).mdzipStudio = { writeMarkdownImage };
      openTestArchive('C:/docs/notes.md');
      return { file, promptImageInsert, formatImageInsert, insertMarkdown, writeMarkdownImage };
    }

    afterEach(() => {
      delete (window as any).mdzipStudio;
      component.cancelImageDestination();
    });

    it('asks first, writes the file, then inserts the dialog\'s formatted text', async () => {
      const decision = { mode: 'html', altText: 'Team', position: 'center' };
      const t = setup(decision);

      await (component as unknown as LinkedImageApp).writeLinkedMarkdownImage(t.file, 'project images');

      expect(t.promptImageInsert).toHaveBeenCalledWith(
        expect.objectContaining({ fileName: 'team-photo.png', altText: 'team photo' })
      );
      expect(t.writeMarkdownImage).toHaveBeenCalledOnce();
      expect(t.formatImageInsert).toHaveBeenCalledWith('project%20images/team-photo.png', decision);
      expect(t.insertMarkdown).toHaveBeenCalledWith('<FORMATTED>');
    });

    it('writes nothing when the dialog is cancelled', async () => {
      const t = setup(null);

      await (component as unknown as LinkedImageApp).writeLinkedMarkdownImage(t.file, '');

      expect(t.writeMarkdownImage).not.toHaveBeenCalled();
      expect(t.insertMarkdown).not.toHaveBeenCalled();
    });
  });

  // ── Unsaved-state tracking (isDirty / needsSave) ──────────────────────────

  const setArchivePath = (path: string | undefined) =>
    TestBed.inject(ArchiveService).currentArchive.update((archive) =>
      archive ? { ...archive, path } : archive
    );

  // Seed an open document (the app starts on the welcome screen with none), then
  // optionally record an on-disk path to simulate a saved file. createNewDocument
  // sets currentArchive synchronously for the markdown format (the await only
  // hits the .mdz branch), so callers that only read sync state need not await.
  const openTestArchive = (path?: string) => {
    void component.createNewDocument('markdown');
    if (path !== undefined) setArchivePath(path);
  };

  it('tracks dirty state from the workspace dirtyChanged event', () => {
    component.onWorkspaceDirtyChanged({ dirty: true } as never);
    expect(component.isDirty()).toBe(true);

    component.onWorkspaceDirtyChanged({ dirty: false } as never);
    expect(component.isDirty()).toBe(false);
  });

  it('toggles line numbers through workspace controls', () => {
    component.isDesktopShell.set(true);

    expect(component.showLineNumbers()).toBe(true);
    expect(component.workspaceControls()).toMatchObject({
      lineNumbers: true,
      formatting: { lineBreak: true },
    });

    component.toggleLineNumbers();

    expect(component.showLineNumbers()).toBe(false);
    expect(component.workspaceControls()).toMatchObject({
      lineNumbers: false,
      formatting: { lineBreak: true },
    });
  });

  it('does not treat raw HTML image references as orphaned nav assets', async () => {
    const render = vi.fn();
    const workspace = {
      liveOrphanedPaths: ['images/logo.svg', 'images/unused.png'] as string[] | null,
    };
    Object.defineProperty(component, 'workspaceEditor', {
      configurable: true,
      value: { view: { workspace, render } },
    });

    await (component as unknown as {
      correctWorkspaceOrphansForHtmlImages(snapshot: unknown): Promise<void>;
    }).correctWorkspaceOrphansForHtmlImages({
      sourceFormat: 'mdz',
      currentPath: 'index.md',
      currentPathType: 'markdown',
      currentText: '<img src="images/logo.svg" align="right" width="180" alt="Logo image">',
      content: {
        orphanedAssetPaths: ['images/logo.svg', 'images/unused.png'],
        paths: [
          { path: 'index.md', isImage: false },
          { path: 'images/logo.svg', isImage: true },
          { path: 'images/unused.png', isImage: true },
        ],
      },
      workspace: { manifest: {} },
    });

    expect(workspace.liveOrphanedPaths).toEqual(['images/unused.png']);
    expect(render).toHaveBeenCalledOnce();
  });

  it('seeds orphan state at load so the lazy markdown-only analysis never overwrites it', async () => {
    const render = vi.fn();
    // Fresh load: the editor has not analyzed orphans yet (null state).
    const workspace = { liveOrphanedPaths: null as string[] | null };
    Object.defineProperty(component, 'workspaceEditor', {
      configurable: true,
      value: { view: { workspace, render } },
    });

    await (component as unknown as {
      correctWorkspaceOrphansForHtmlImages(snapshot: unknown): Promise<void>;
    }).correctWorkspaceOrphansForHtmlImages({
      sourceFormat: 'mdz',
      currentPath: 'index.md',
      currentPathType: 'markdown',
      currentText: '<img src="images/star-wars.png" alt="Pasted image" width="250" align="right">',
      content: {
        orphanedAssetPaths: [],
        paths: [
          { path: 'index.md', isImage: false },
          { path: 'images/poster.png', isImage: true },
          { path: 'images/star-wars.png', isImage: true },
        ],
      },
      workspace: { manifest: {} },
    });

    // Seeded (non-null) with the html-aware result: the editor's lazy
    // ensureOrphanedAssetsAnalyzed() only runs while the state is null.
    expect(workspace.liveOrphanedPaths).toEqual(['images/poster.png']);
    expect(render).toHaveBeenCalledOnce();
  });

  it('counts image references from non-open markdown documents when correcting orphans', async () => {
    const render = vi.fn();
    const readPathBytes = vi.fn(async (path: string) =>
      path === 'chapters/two.md'
        ? new TextEncoder().encode('<img src="../images/poster.png" alt="Poster">')
        : undefined
    );
    const workspace = { liveOrphanedPaths: null as string[] | null, readPathBytes };
    Object.defineProperty(component, 'workspaceEditor', {
      configurable: true,
      value: { view: { workspace, render } },
    });

    await (component as unknown as {
      correctWorkspaceOrphansForHtmlImages(snapshot: unknown): Promise<void>;
    }).correctWorkspaceOrphansForHtmlImages({
      sourceFormat: 'mdz',
      currentPath: 'index.md',
      currentPathType: 'markdown',
      currentText: '# No images here',
      content: {
        orphanedAssetPaths: [],
        paths: [
          { path: 'index.md', isImage: false },
          { path: 'chapters/two.md', isImage: false },
          { path: 'images/poster.png', isImage: true },
          { path: 'images/unused.png', isImage: true },
        ],
      },
      workspace: { manifest: {} },
    });

    expect(readPathBytes).toHaveBeenCalledWith('chapters/two.md');
    expect(workspace.liveOrphanedPaths).toEqual(['images/unused.png']);
  });

  it('adds Studio HTML tag highlighting to the mounted editor once', () => {
    const cmEditor = { dispatch: vi.fn() };
    Object.defineProperty(component, 'workspaceEditor', {
      configurable: true,
      value: { view: { cmEditor } },
    });

    (component as unknown as {
      applyStudioHtmlTagHighlightToEditor(): void;
    }).applyStudioHtmlTagHighlightToEditor();
    (component as unknown as {
      applyStudioHtmlTagHighlightToEditor(): void;
    }).applyStudioHtmlTagHighlightToEditor();

    expect(cmEditor.dispatch).toHaveBeenCalledOnce();
    expect(cmEditor.dispatch.mock.calls[0]?.[0]).toHaveProperty('effects');
  });

  it('clears a stale dirty flag when a document loads (onWorkspaceChanged)', () => {
    // Simulate dirty state left over from a previously open document.
    component.isDirty.set(true);

    component.onWorkspaceChanged({
      bytes: new Uint8Array(),
      snapshot: { dirty: false, currentPath: 'index.md' },
    } as never);

    expect(component.isDirty()).toBe(false);
  });

  it('needsSave is false for a saved on-disk document with no edits', () => {
    component.isDesktopShell.set(true);
    openTestArchive('C:/docs/sample.mdz');
    component.isDirty.set(false);

    expect(component.hasFileOnDisk()).toBe(true);
    expect(component.needsSave()).toBe(false);
  });

  it('runPathAction sends the open document path to the bridge and reports the copy', async () => {
    const pathAction = vi.fn().mockResolvedValue({ ok: true, text: 'C:/docs/sample.mdz' });
    (window as any).mdzipStudio = { pathAction };
    openTestArchive('C:/docs/sample.mdz');

    await component.runPathAction('copy-path');

    expect(pathAction).toHaveBeenCalledWith('C:/docs/sample.mdz', 'copy-path');
    expect(component.statusMessage()).toBe('Copied C:/docs/sample.mdz');
    delete (window as any).mdzipStudio;
  });

  it('runPathAction asks to save first when the document has no path', async () => {
    const pathAction = vi.fn();
    (window as any).mdzipStudio = { pathAction };
    openTestArchive();

    await component.runPathAction('copy-folder');

    expect(pathAction).not.toHaveBeenCalled();
    expect(component.statusMessage()).toContain('Save the document first');
    delete (window as any).mdzipStudio;
  });

  it('needsSave is true for an in-memory document not yet on disk (desktop)', () => {
    component.isDesktopShell.set(true);
    openTestArchive(); // new/converted/packed: in memory, no path
    component.isDirty.set(false);

    expect(component.hasFileOnDisk()).toBe(false);
    expect(component.needsSave()).toBe(true);
  });

  it('needsSave is true when there are unsaved edits even if on disk', () => {
    component.isDesktopShell.set(true);
    openTestArchive('C:/docs/sample.mdz');
    component.isDirty.set(true);

    expect(component.needsSave()).toBe(true);
  });

  // ── Unsaved-changes guard on close/new ────────────────────────────────────

  it('closes immediately when there is nothing to save', () => {
    component.isDesktopShell.set(true);
    openTestArchive('C:/docs/sample.mdz');
    component.isDirty.set(false);
    expect(component.needsSave()).toBe(false);

    component.closeDocument();

    expect(component.unsavedDialogOpen()).toBe(false);
    expect(component.currentArchive()).toBeNull();
  });

  it('prompts before closing a document that needs saving', () => {
    component.isDesktopShell.set(true);
    openTestArchive(); // in memory, no path → needsSave
    expect(component.needsSave()).toBe(true);

    component.closeDocument();

    expect(component.unsavedDialogOpen()).toBe(true);
    expect(component.currentArchive()).not.toBeNull();
  });

  it('prompts before starting a new document when there is unsaved work', () => {
    component.isDesktopShell.set(true);
    openTestArchive();
    const createNewDocument = vi.spyOn(component, 'createNewDocument');

    component.newArchive('markdown');

    expect(component.unsavedDialogOpen()).toBe(true);
    expect(createNewDocument).not.toHaveBeenCalled();
  });

  it('creates a new document with no name prompt when there is nothing to discard', () => {
    component.isDesktopShell.set(true);
    const createNewDocument = vi.spyOn(component, 'createNewDocument');

    component.newArchive('markdown');

    expect(component.unsavedDialogOpen()).toBe(false);
    expect(createNewDocument).toHaveBeenCalledWith('markdown');
    expect(component.currentArchive()?.name).toBe('Untitled');
  });

  it('discards and proceeds when the user chooses Don\'t Save', () => {
    component.isDesktopShell.set(true);
    openTestArchive();
    component.closeDocument();
    expect(component.unsavedDialogOpen()).toBe(true);

    component.discardUnsavedThenContinue();

    expect(component.unsavedDialogOpen()).toBe(false);
    expect(component.currentArchive()).toBeNull();
  });

  it('keeps the document when the unsaved-changes prompt is canceled', () => {
    component.isDesktopShell.set(true);
    openTestArchive();
    component.closeDocument();
    expect(component.unsavedDialogOpen()).toBe(true);

    component.cancelUnsavedDialog();

    expect(component.unsavedDialogOpen()).toBe(false);
    expect(component.currentArchive()).not.toBeNull();
  });

  // ── Window-close guard: confirmDiscardIfUnsaved's onCancel branch (issue #8) ──

  const confirmDiscardIfUnsaved = (proceed: () => void, onCancel?: () => void) =>
    (component as unknown as {
      confirmDiscardIfUnsaved(p: () => void, c?: () => void): void;
    }).confirmDiscardIfUnsaved(proceed, onCancel);

  it('window-close guard: a clean document approves the close with no prompt', () => {
    component.isDesktopShell.set(true);
    openTestArchive('C:/docs/saved.mdz');
    component.isDirty.set(false);

    let allow: boolean | undefined;
    confirmDiscardIfUnsaved(() => { allow = true; }, () => { allow = false; });

    expect(component.unsavedDialogOpen()).toBe(false);
    expect(allow).toBe(true);
  });

  it('window-close guard: canceling the prompt denies the close', () => {
    component.isDesktopShell.set(true);
    openTestArchive(); // in memory → needsSave

    let allow: boolean | undefined;
    confirmDiscardIfUnsaved(() => { allow = true; }, () => { allow = false; });
    expect(component.unsavedDialogOpen()).toBe(true);

    component.cancelUnsavedDialog();
    expect(allow).toBe(false);
  });

  it('window-close guard: Don\'t Save approves the close', () => {
    component.isDesktopShell.set(true);
    openTestArchive();

    let allow: boolean | undefined;
    confirmDiscardIfUnsaved(() => { allow = true; }, () => { allow = false; });
    component.discardUnsavedThenContinue();

    expect(allow).toBe(true);
  });

  it('window-close guard: a failed Save denies the close', async () => {
    component.isDesktopShell.set(true);
    openTestArchive();
    vi.spyOn(component, 'saveArchive').mockResolvedValue(undefined); // user canceled Save As

    let allow: boolean | undefined;
    confirmDiscardIfUnsaved(() => { allow = true; }, () => { allow = false; });
    await component.saveUnsavedThenContinue();

    expect(allow).toBe(false);
  });

  it('proceeds after a successful save from the unsaved-changes prompt', async () => {
    component.isDesktopShell.set(true);
    openTestArchive();
    component.closeDocument();

    // Simulate a successful save: a path is recorded and dirty clears.
    vi.spyOn(component, 'saveArchive').mockImplementation(async () => {
      setArchivePath('C:/docs/saved.mdz');
      component.isDirty.set(false);
    });

    await component.saveUnsavedThenContinue();

    expect(component.needsSave()).toBe(false);
    expect(component.currentArchive()).toBeNull(); // close proceeded
  });

  it('stays put when the save is canceled from the unsaved-changes prompt', async () => {
    component.isDesktopShell.set(true);
    openTestArchive();
    component.closeDocument();

    // Save that does nothing (e.g. user canceled the save dialog) leaves needsSave true.
    vi.spyOn(component, 'saveArchive').mockResolvedValue(undefined);

    await component.saveUnsavedThenContinue();

    expect(component.needsSave()).toBe(true);
    expect(component.currentArchive()).not.toBeNull(); // close did not proceed
  });

  it('prompts before opening an OS-requested document over dirty work', async () => {
    component.isDesktopShell.set(true);
    openTestArchive('C:/docs/current.mdz');
    component.isDirty.set(true);
    expect(component.needsSave()).toBe(true);

    const setCurrentDocumentPath = vi.fn();
    const originalBridge = (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio;
    (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio = {
      setCurrentDocumentPath,
      takePendingOpenDocument: vi.fn().mockResolvedValue({
        canceled: false,
        bytes: Array.from(new TextEncoder().encode('# Next\n')),
        name: 'Next.md',
        filePath: 'C:/docs/Next.md',
        readOnly: false,
      }),
    };

    try {
      const opened = await (component as unknown as {
        requestPendingElectronDocumentOpen(): Promise<boolean>;
      }).requestPendingElectronDocumentOpen();

      expect(opened).toBe(false);
      expect(component.unsavedDialogOpen()).toBe(true);
      expect(component.currentArchive()?.name).toBe('Untitled');
      expect(component.currentArchive()?.path).toBe('C:/docs/current.mdz');
      expect(setCurrentDocumentPath).not.toHaveBeenCalled();

      component.discardUnsavedThenContinue();
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );

      expect(component.unsavedDialogOpen()).toBe(false);
      expect(component.currentArchive()?.name).toBe('Next');
      expect(component.currentArchive()?.path).toBe('C:/docs/Next.md');
      expect(setCurrentDocumentPath).toHaveBeenCalledWith('C:/docs/Next.md');
    } finally {
      window.mdzipStudio = originalBridge;
    }
  });

  it('reloads the current file through Studio instead of closing the workspace', async () => {
    component.isDesktopShell.set(true);
    openTestArchive('C:/docs/current.md');
    component.isDirty.set(false);

    const originalBridge = (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio;
    const openDocumentByPath = vi.fn().mockResolvedValue({
      canceled: false,
      bytes: Array.from(new TextEncoder().encode('# Reloaded\n')),
      name: 'current.md',
      filePath: 'C:/docs/current.md',
      readOnly: false,
    });
    const setCurrentDocumentPath = vi.fn();
    (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio = {
      openDocumentByPath,
      setCurrentDocumentPath,
    };

    try {
      component.reloadDocumentFromDisk();

      expect(openDocumentByPath).toHaveBeenCalledWith('C:/docs/current.md');
      await vi.waitFor(() => {
        expect(component.currentArchive()?.name).toBe('current');
        expect(component.currentArchive()?.path).toBe('C:/docs/current.md');
        expect(setCurrentDocumentPath).toHaveBeenCalledWith('C:/docs/current.md');
      });
    } finally {
      window.mdzipStudio = originalBridge;
    }
  });

  it('opens a new window instead of prompting to discard when a document is already open (#23)', () => {
    component.isDesktopShell.set(true);
    openTestArchive('C:/docs/current.md');

    const originalBridge = (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio;
    const openDocumentInNewWindow = vi.fn();
    (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio = { openDocumentInNewWindow };

    try {
      component.openFilePicker();

      expect(openDocumentInNewWindow).toHaveBeenCalledTimes(1);
      expect(component.unsavedDialogOpen()).toBe(false);
      // Still the original document — nothing here was replaced.
      expect(component.currentArchive()?.path).toBe('C:/docs/current.md');
    } finally {
      window.mdzipStudio = originalBridge;
    }
  });

  it('opens a recent file in a new window instead of replacing an already-open document (#23)', () => {
    component.isDesktopShell.set(true);
    openTestArchive('C:/docs/current.md');

    const originalBridge = (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio;
    const openPathInNewWindow = vi.fn();
    const openDocumentByPath = vi.fn();
    (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio = {
      openPathInNewWindow,
      openDocumentByPath,
    };

    try {
      component.openRecent('C:/docs/other.mdz');

      expect(openPathInNewWindow).toHaveBeenCalledWith('C:/docs/other.mdz');
      expect(openDocumentByPath).not.toHaveBeenCalled();
      expect(component.currentArchive()?.path).toBe('C:/docs/current.md');
    } finally {
      window.mdzipStudio = originalBridge;
    }
  });

  it('suggests the original Markdown folder when saving a converted MDZip', async () => {
    let payload: unknown;
    const originalBridge = (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio;
    (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio = {
      saveDocument: vi.fn().mockImplementation(async (nextPayload: unknown) => {
        payload = nextPayload;
        return { canceled: true };
      }),
    };

    try {
      await (component as unknown as {
        openDocumentBytes(
          bytes: Uint8Array,
          name: string,
          filePath?: string,
          readOnly?: boolean,
          recordRecent?: boolean,
        ): Promise<void>;
      }).openDocumentBytes(
        new TextEncoder().encode('# Patio\n'),
        'Patio.md',
        'C:/jobs/patio/Patio.md',
        false,
        false,
      );

      TestBed.inject(ArchiveService).currentArchive.update((archive) =>
        archive ? { ...archive, path: undefined } : archive
      );
      component.sourceFormat.set('mdz');

      await component.saveArchive();

      expect(payload).toMatchObject({
        defaultDirectory: 'C:/jobs/patio',
        defaultName: 'patio.mdz',
        saveAs: false,
      });
    } finally {
      window.mdzipStudio = originalBridge;
    }
  });

  it('renames in place on Save As: the editor keeps the open document instead of reopening it', async () => {
    let savedBytes: number[] | undefined;
    const originalBridge = (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio;
    (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio = {
      saveDocument: vi.fn().mockImplementation(async (payload: { bytes: number[] }) => {
        savedBytes = payload.bytes;
        return { canceled: false, filePath: 'C:/jobs/patio/Renamed.mdz', name: 'Renamed.mdz', format: 'mdz' };
      }),
    };

    try {
      await (component as unknown as {
        openDocumentBytes(
          bytes: Uint8Array,
          name: string,
          filePath?: string,
          readOnly?: boolean,
          recordRecent?: boolean,
        ): Promise<void>;
      }).openDocumentBytes(
        new TextEncoder().encode('# Patio\n'),
        'Patio.md',
        'C:/jobs/patio/Patio.md',
        false,
        false,
      );
      component.sourceFormat.set('mdz');

      const before = component.workspaceBytes();

      await component.saveArchive(true);

      expect(savedBytes).toBeDefined();
      expect(component.currentArchive()?.name).toBe('Renamed');
      expect(component.workspaceFileName()).toBe('renamed.mdz');
      expect(component.workspaceBytes()).toBe(before);
    } finally {
      window.mdzipStudio = originalBridge;
    }
  });

  it('stays on the open file when the same document comes back, not when another one opens', async () => {
    const open = (path: string) => (component as unknown as {
      openDocumentBytes(bytes: Uint8Array, name: string, filePath?: string, readOnly?: boolean, recordRecent?: boolean): Promise<void>;
    }).openDocumentBytes(new TextEncoder().encode('# Patio\n'), path.split('/').pop()!, path, false, false);

    await open('C:/jobs/patio/Patio.md');
    expect(component.keepSelectionOnReopen()).toBe(false);
    await open('C:/jobs/patio/Patio.md');
    expect(component.keepSelectionOnReopen()).toBe(true);
    await open('C:/jobs/deck/Patio.md');
    expect(component.keepSelectionOnReopen()).toBe(false);
  });

  it('opens documents in View, and in Split when there is something to type', async () => {
    const open = (text: string, name: string) => (component as unknown as {
      openDocumentBytes(bytes: Uint8Array, name: string, filePath?: string, readOnly?: boolean, recordRecent?: boolean): Promise<void>;
    }).openDocumentBytes(new TextEncoder().encode(text), name, `C:/jobs/${name}`, false, false);

    await open('# Patio\n', 'Patio.md');
    expect(component.startLayout()).toBe('preview');
    await open('', 'Empty.md');
    expect(component.startLayout()).toBe('split');
    await open('# Deck\n', 'Deck.md');
    expect(component.startLayout()).toBe('preview');
    await open('flowchart LR\n  A --> B\n', 'orders.mmd');
    expect(component.startLayout()).toBe('split');
    await open('# Deck\n', 'Deck.md');
    await component.createNewDocument('markdown');
    expect(component.startLayout()).toBe('split');
  });

  describe('a Mermaid file (.mmd)', () => {
    const source = '---\ntitle: Orders\n---\nflowchart LR\n  A --> B\n';
    const text = (bytes: ArrayLike<number> | null | undefined) => new TextDecoder().decode(new Uint8Array(Array.from(bytes ?? [])));
    const open = (content = source) => (component as unknown as {
      openDocumentBytes(bytes: Uint8Array, name: string, filePath?: string, readOnly?: boolean, recordRecent?: boolean): Promise<void>;
    }).openDocumentBytes(new TextEncoder().encode(content), 'orders.mmd', 'C:/work/orders.mmd', false, false);
    const saveWith = (result: object) => {
      const saveDocument = vi.fn().mockResolvedValue({ canceled: false, ...result });
      vi.stubGlobal('mdzipStudio', { saveDocument });
      return saveDocument;
    };

    it('opens as a diagram, with its source unchanged and no Markdown formatting buttons', async () => {
      await open();
      expect(component.mermaidFile()).toBe('mmd');
      expect(component.sourceFormat()).toBe('markdown');
      expect(text(component.workspaceBytes())).toBe(source);
      expect(component.workspaceControls()).toMatchObject({ formatting: false });
      expect(component.frontMatterOptions()).toEqual({ enabled: false });
    });

    it('gets no heading when it is empty', async () => {
      await open('');
      expect(text(component.workspaceBytes())).toBe('');
      expect(component.headingAutoInserted()).toBe(false);
    });

    it('saves its plain source back', async () => {
      await open();
      const saveDocument = saveWith({ filePath: 'C:/work/orders.mmd', name: 'orders.mmd', format: 'markdown' });
      await component.saveArchive();
      expect(saveDocument.mock.calls[0][0]).toMatchObject({ filePath: 'C:/work/orders.mmd', defaultName: 'orders.mmd', markdownBytes: undefined });
      expect(text(saveDocument.mock.calls[0][0].bytes)).toBe(source);
      expect(component.mermaidFile()).toBe('mmd');
    });

    it('becomes a document with the diagram in a block when saved as .md', async () => {
      await open();
      const saveDocument = saveWith({ filePath: 'C:/work/orders.md', name: 'orders.md', format: 'markdown' });
      await component.saveArchive(true);
      const fenced = `\`\`\`mermaid\n${source}\`\`\`\n`;
      expect(text(saveDocument.mock.calls[0][0].markdownBytes)).toBe(fenced);
      expect(component.mermaidFile()).toBeNull();
      expect(text(component.workspaceBytes())).toBe(fenced);
    });

    it('becomes a document with the diagram in a block when saved as .mdz', async () => {
      await open();
      const saveDocument = saveWith({ filePath: 'C:/work/orders.mdz', name: 'orders.mdz', format: 'mdz' });
      await component.saveArchive(true);
      const opened = await MdzArchiveCore.open(new Uint8Array(saveDocument.mock.calls[0][0].mdzBytes));
      expect(await opened.readText('index.md')).toBe(`\`\`\`mermaid\n${source}\`\`\`\n`);
      expect(component.mermaidFile()).toBeNull();
    });
  });

  it('follows the color scheme set for all of Studio, without recreating an open editor', async () => {
    const setColorScheme = vi.fn();
    const setViewSetting = vi.fn();
    vi.stubGlobal('mdzipStudio', { setViewSetting });
    const announce = (detail: string) => window.dispatchEvent(new CustomEvent('mdzip-studio:color-scheme', { detail }));

    announce('dark');
    expect(component.initialColorScheme()).toBe('dark');
    await component.createNewDocument('markdown');
    (component as unknown as { workspaceEditor: object }).workspaceEditor = { setColorScheme };
    announce('light');
    expect(setColorScheme).toHaveBeenCalledWith('light');
    expect(component.initialColorScheme()).toBe('dark');
    announce('purple');
    expect(setColorScheme).toHaveBeenCalledTimes(1);

    component.onColorSchemePreferenceChanged('system');
    expect(setViewSetting).toHaveBeenCalledWith('colorScheme', 'system');
    (component as unknown as { discardAndCloseDocument(): void }).discardAndCloseDocument();
    expect(component.initialColorScheme()).toBe('system');
  });

  it('opens a document dropped on the window, unless the editor took the drop', () => {
    const openRecent = vi.spyOn(component, 'openRecent').mockImplementation(() => undefined);
    vi.stubGlobal('mdzipStudio', { pathForFile: (file: File) => `C:/work/${file.name}` });
    const drop = (name: string, handled = false) => {
      const event = new Event('drop', { cancelable: true });
      Object.assign(event, { dataTransfer: { types: ['Files'], files: [new File(['x'], name)] } });
      if (handled) event.preventDefault();
      window.dispatchEvent(event);
    };
    drop('orders.mmd');
    drop('guide.mdz');
    drop('photo.png');
    drop('notes.md', true);
    expect(openRecent.mock.calls).toEqual([['C:/work/orders.mmd'], ['C:/work/guide.mdz']]);
  });

  it('leaves the workspace bytes untouched on an in-place .mdz save, so the editor stays on the open document', async () => {
    const originalBridge = (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio;
    (window as typeof window & { mdzipStudio?: unknown }).mdzipStudio = {
      saveDocument: vi.fn().mockResolvedValue({
        canceled: false, filePath: 'C:/jobs/patio/Patio.mdz', name: 'Patio.mdz', format: 'mdz',
      }),
    };

    try {
      await (component as unknown as {
        openDocumentBytes(
          bytes: Uint8Array,
          name: string,
          filePath?: string,
          readOnly?: boolean,
          recordRecent?: boolean,
        ): Promise<void>;
      }).openDocumentBytes(
        new TextEncoder().encode('# Patio\n'),
        'Patio.md',
        'C:/jobs/patio/Patio.md',
        false,
        false,
      );
      component.sourceFormat.set('mdz');
      const before = component.workspaceBytes();

      // Any `[bytes]` change makes <mdzip-workspace> reopen the archive, which
      // resets the view to the entry point — so a save that keeps the same
      // file name must not push new bytes in.
      await component.saveArchive();

      expect(component.currentArchive()?.name).toBe('Patio');
      expect(component.workspaceBytes()).toBe(before);
    } finally {
      window.mdzipStudio = originalBridge;
    }
  });

  describe('shortcut labels and key modifier', () => {
    afterEach(() => {
      delete (window as any).mdzipStudio;
    });

    it('uses Ctrl+/Shift+ labels off macOS', () => {
      (window as any).mdzipStudio = { platform: 'win32' };
      expect(component.shortcut('N')).toBe('Ctrl+N');
      expect(component.shortcut('S', true)).toBe('Ctrl+Shift+S');
    });

    it('uses ⌘/⇧ labels on macOS', () => {
      (window as any).mdzipStudio = { platform: 'darwin' };
      expect(component.shortcut('N')).toBe('⌘N');
      expect(component.shortcut('S', true)).toBe('⇧⌘S');
    });

    it('handles Cmd+N on macOS but ignores Ctrl+N', () => {
      (window as any).mdzipStudio = { platform: 'darwin' };
      const newArchive = vi.spyOn(component, 'newArchive').mockImplementation(() => {});
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true }));
      expect(newArchive).not.toHaveBeenCalled();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', metaKey: true }));
      expect(newArchive).toHaveBeenCalledTimes(1);
    });

    it('handles Ctrl+N elsewhere but ignores Cmd+N', () => {
      (window as any).mdzipStudio = { platform: 'win32' };
      const newArchive = vi.spyOn(component, 'newArchive').mockImplementation(() => {});
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', metaKey: true }));
      expect(newArchive).not.toHaveBeenCalled();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true }));
      expect(newArchive).toHaveBeenCalledTimes(1);
    });
  });
});
