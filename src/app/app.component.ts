import { Component, computed, effect, ElementRef, NgZone, OnDestroy, signal, untracked, VERSION as NG_VERSION, ViewChild } from '@angular/core';
import { StateEffect } from '@codemirror/state';
import { Decoration, EditorView, MatchDecorator, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { APP_VERSION } from './app-version';
import { UpdatePanelComponent, type UpdatesBridge } from './modules/about/update-panel.component';
import { HelpDialogComponent } from './modules/help/help-dialog.component';
import { StartPanelComponent } from './modules/welcome/start-panel.component';
import { RecentPreviewComponent, type RecentPreviewBridge } from './modules/welcome/recent-preview.component';
import { readHelpContents } from './modules/help/help-contents';
import { HELP_DOCUMENTS, HelpDocumentKind, helpReaderSource, loadHelpDocument } from './modules/help/help-documents';
import { PRIVACY_PAGE } from './modules/help/help-pages';
import { readDocumentContents } from './modules/reader/document-contents';
import { ReaderStripComponent } from './modules/reader/reader-strip.component';
import { ReaderWindow } from './modules/reader/reader-window';
import { APP_LICENSE_NAME, APP_LICENSE_TEXT, FIRST_PARTY_LIBRARIES, LibraryInfo, OPEN_SOURCE_LIBRARIES } from './app-about-data';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { TabsModule } from 'primeng/tabs';
import { TreeModule } from 'primeng/tree';
import { TreeNode } from 'primeng/api';
import { MdzArchiveCore, MdzManifest, MdzPackagerCore, nfc } from '@mdzip/core-js';
import {
  computeDocumentStats,
  MDZIP_DEFAULT_READING_WORDS_PER_MINUTE,
  MdzipColorSchemePreference,
  MdzipPreviewWidthChoice,
  MdzipControlPolicy,
  MdzipConversionAction,
  MdzipConversionContext,
  MdzipDocumentChangeEvent,
  MdzipDocumentStats,
  MdzipEditorSnapshot,
  MdzipExtractRequest,
  MdzipFileAction,
  MdzipFileActionTarget,
  MdzipFileCardHelp,
  MdzipOutsideVideo,
  MdzipMarkdownRenderContext,
  MdzipMarkdownRenderExtension,
  MdzipOutlinePosition,
  MdzipOutlineViewOptions,
  MdzipWorkspaceChange,
  MdzipWorkspaceSave,
  MdzipWorkspaceSnapshot,
  findImageSources,
  scanArchiveWebImages,
  scanMarkdownWebImages,
  type MdzipWebImageDownloadResult,
} from '@mdzip/editor';
import {
  imageCount,
  shortImageUrl,
  startWebImageDownload,
  webImageFailureText,
  webImageResultSummary,
  type WebImageBridge,
  type WebImageRun,
} from './core/web-images';
import { webImagesOffExtension } from './core/web-image-box';
import { mdzipMathExtension } from '@mdzip/editor/math';
import { mdzipMermaidExtension, type MdzipMermaidApi } from '@mdzip/editor/mermaid';
import { drawMermaidPictures, type MermaidPicture } from './core/services/mermaid-pictures';
import { MdzipWorkspaceComponent } from '@mdzip/editor-ng';
import { NgIconComponent, provideIcons } from '@ng-icons/core';
import {
  lucideBookOpen,
  lucideBot,
  lucideCheck,
  lucideCircleCheck,
  lucideCircleMinus,
  lucideCircleX,
  lucideCopy,
  lucideFile,
  lucideFileArchive,
  lucideFilePen,
  lucideFileText,
  lucideFolder,
  lucideFolderOpen,
  lucideImage,
  lucideLayoutGrid,
  lucideList,
  lucidePalette,
  lucidePin,
  lucideDownload,
  lucideInfo,
  lucidePlus,
  lucideRefreshCw,
  lucideSave,
  lucideSaveAll,
  lucideTrash2,
  lucideTriangleAlert,
  lucideX,
} from '@ng-icons/lucide';
import { ArchiveService, Asset, Document, Manifest, MDZipArchive } from './core/services/archive.service';
import { PrintService } from './core/services/print.service';
import { StorageService } from './core/services/storage.service';
import { ValidationError, ValidationService } from './core/services/validation.service';
import { ManifestEditorChange } from './modules/manifest/manifest-editor.component';
import {
  SystemIntegrationAction,
  SystemIntegrationActionResult,
  HelperLatestVersions,
  SystemIntegrationDialogComponent,
  SystemIntegrationCards,
  SystemIntegrationTab,
} from './modules/system-integration/system-integration-dialog.component';
import { ImportDialogComponent, ImportedDocument } from './modules/convert/import-dialog.component';
import { ExportDialogComponent } from './modules/convert/export-dialog.component';
import { CommandBoxComponent } from './modules/convert/command-box.component';
import { markAsCurrentWord, stylesOnlyCopy } from './core/word-template';
import { documentStylePath, PREVIEW_SCOPE, scopeDocumentStyle } from './core/document-style';
import { addImportedWordFiles } from './modules/convert/imported-word';
import { addConversionNotes } from './modules/convert/conversion-notes';
import { ConvertTool, ExportChoice, ExportOptions, ExportResult, ImportPick, ImportResult } from './modules/convert/convert-types';
import { MARKDOWN_DOT_EXTENSIONS, MERMAID_DOT_EXTENSIONS, isDocumentFileName, isMarkdownFileName, markdownExtensionOf, mermaidExtensionOf, withoutDocumentExtension } from './markdown-extensions';
import { mermaidFileAsMarkdown, mermaidFileExtension } from './mermaid-document';

type AssetViewMode = 'tiles' | 'list';
// A document sent to a reader window: its bytes and name, the title its
// editing window shows, and (a .md file) its path, for relative images.
interface ReaderSnapshot {
  bytes: Uint8Array;
  fileName: string;
  title: string;
  filePath?: string | null;
}
type ArchiveTreeKind = 'folder' | 'document' | 'asset';
type SaveValidationState = 'unchecked' | 'valid' | 'invalid';
const MARKDOWN_IMAGE_SOURCE_ATTR = 'mdzip-studio-src';
// Print and Export as PDF give up when rendering makes no progress this long.
const PRINT_STALL_MS = 60000;
// Marks a preview container once its copy listener is bound, so a re-mount
// (same node reused across renders) doesn't stack duplicate listeners.
const COPY_IMAGES_BOUND_ATTR = 'data-mdzip-copy-bound';
// The start screen's sample document (edit it in Studio).
const SAMPLE_DOCUMENT = { url: 'assets/samples/welcome.mdz', name: 'Welcome to MDZip.mdz' };
type TemplateFileKind = 'agents' | 'readme' | 'word';
// Insert AGENTS.md / README.md (issue #12) — same fixed, bundled-asset templates
// as mdzip-vscode's `mdzip.addAgentsGuide` (mdzTemplates.ts), reused here for
// the same reasons: static, tool-agnostic guidance, no picker needed.
// Insert Word Template has no bundled asset: Pandoc makes it (see
// wordTemplateContent), and the manifest names it (pandoc.referenceDoc).
const TEMPLATE_FILES: Record<TemplateFileKind, { path: string; assetUrl: string | null }> = {
  agents: { path: 'AGENTS.md', assetUrl: 'assets/templates/embedded-agents-guide.md' },
  readme: { path: 'README.md', assetUrl: 'assets/templates/embedded-readme.md' },
  word: { path: 'styles/reference.docx', assetUrl: null },
};
// What Insert Word Template tells you afterwards: how to change the styles,
// and the Pandoc command that made them; or why it couldn't.
type WordTemplateNotice =
  | { kind: 'added'; path: string; command: string | null }
  | { kind: 'error'; message: string; fix: string | null };
// The Word reference document an .mdz's manifest names (mdzip-pandoc's
// pandoc.referenceDoc), if any.
function manifestReferenceDoc(manifest: unknown): string | null {
  const pandoc = (manifest as { pandoc?: { referenceDoc?: unknown } } | null)?.pandoc;
  return typeof pandoc?.referenceDoc === 'string' && pandoc.referenceDoc ? pandoc.referenceDoc : null;
}
const STUDIO_FORMATTING_CONTROLS: NonNullable<MdzipControlPolicy['formatting']> = {
  bold: true,
  italic: true,
  strikethrough: true,
  headings: true,
  bulletList: true,
  orderedList: true,
  inlineCode: true,
  codeBlock: true,
  blockquote: true,
  lineBreak: true,
  link: true,
  image: true,
};

let studioMermaidPromise: Promise<MdzipMermaidApi> | null = null;

function removeStrayMermaidErrorRenderings(): void {
  const doc = globalThis.document;
  if (!doc) return;

  for (const marker of Array.from(doc.querySelectorAll('svg[id^="mdzip-mermaid-"] .error-icon, svg[id^="mdzip-mermaid-"] .error-text'))) {
    const svg = marker.closest('svg');
    if (!svg) continue;
    const host = svg.parentElement?.id === `d${svg.id}` ? svg.parentElement : svg;
    host.remove();
  }
}

const studioHtmlTagMarkerMatcher = new MatchDecorator({
  regexp: /<\/?(?!br\b)[A-Za-z][A-Za-z0-9:-]*(?:\s+[^<>]*?)?\s*\/?>/gi,
  decoration: Decoration.mark({ class: 'mdzip-hard-break-marker' }),
});

const studioHtmlTagMarkerHighlight = ViewPlugin.fromClass(class {
  decorations: DecorationSet;

  constructor(view: EditorView) {
    this.decorations = studioHtmlTagMarkerMatcher.createDeco(view);
  }

  update(update: ViewUpdate): void {
    if (update.docChanged || update.viewportChanged) {
      this.decorations = studioHtmlTagMarkerMatcher.updateDeco(update, this.decorations);
    }
  }
});

function loadStudioMermaid(): Promise<MdzipMermaidApi> {
  studioMermaidPromise ??= import('mermaid').then((module) => {
    const mermaid = (module.default ?? module) as MdzipMermaidApi;
    return {
      ...mermaid,
      initialize: (config: Record<string, unknown>) => mermaid.initialize({
        ...config,
        suppressErrorRendering: true,
      }),
      render: async (id: string, text: string) => {
        removeStrayMermaidErrorRenderings();
        try {
          return await mermaid.render(id, text);
        } finally {
          removeStrayMermaidErrorRenderings();
        }
      },
    };
  });
  return studioMermaidPromise;
}

// Open in <app> (#29): a file's extension (".docx"), or null.
function extensionOf(path: string): string | null {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot).toLowerCase() : null;
}

// Files that run rather than open (electron/lib/external-edit.js has the same list).
const RUNNABLE_FILE = /\.(exe|com|scr|pif|msi|msp|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|cpl|lnk|url|reg|jar|appref-ms|sh|command|app|desktop)$/i;

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

// Names the window's current document to the main process, so a save that
// arrives after another document opened is dropped.
function newEditToken(): string {
  return globalThis.crypto?.randomUUID?.() ?? `t${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

interface ExternalFileChange {
  token: string;
  path: string;
  bytes: Uint8Array;
}

interface StatusbarDisplay {
  kind: 'document' | 'message' | 'url';
  text: string;
  action?: string;
  target?: string;
  context?: string;
}

interface ElectronDocumentOpenResult {
  canceled: boolean;
  filePath?: string;
  name?: string;
  bytes?: number[];
  readOnly?: boolean;
  // Opened from a file preview's link to save its web images: once it's open,
  // go to File > Download Web Images….
  saveWebImages?: boolean;
  error?: string;
}

interface ElectronDocumentSaveResult {
  canceled: boolean;
  filePath?: string;
  name?: string;
  format?: 'markdown' | 'mdz';
  // Set when canceled because the file changed on disk since Studio last
  // read/wrote it — distinguishes this from a plain user-canceled dialog.
  conflict?: boolean;
}

interface ElectronUnpackSourceResult {
  canceled: boolean;
  filePath?: string;
  name?: string;
  bytes?: number[];
}

interface ElectronUnpackWriteResult {
  canceled: boolean;
  folderPath?: string;
  fileCount?: number;
}

interface ElectronMarkdownImageResult {
  filePath: string;
  relativePath: string;
}

interface MarkdownDefaultStatus {
  supported: boolean;
  isDefault: boolean;
  // Windows 11: Settings was opened at MDZip Studio's Default apps page, where
  // the user finishes the choice.
  openedSettings?: boolean;
}

interface ElectronFolderFile {
  path: string;
  bytes: Uint8Array | number[];
}

// Path-only scan (no file contents) returned by the folder picker — like the
// browser's webkitdirectory listing. manifestText pre-fills the option fields.
interface ElectronPickFolderResult {
  canceled: boolean;
  folderPath?: string;
  folderName?: string;
  paths?: string[];
  manifestText?: string | null;
}

interface ElectronReadFolderResult {
  files?: ElectronFolderFile[];
}

interface PackFolderProgress {
  done: number;
  total: number;
  bytesDone: number;
  bytesTotal: number;
}

interface FolderFile {
  path: string;
  bytes: Uint8Array;
}

// Rough DEFLATE throughput used only to estimate the packing-step duration for
// the progress bar (buildArchive gives no real progress). ~25 MB/s; the bar
// caps at 95% so an under-estimate just holds near the end rather than lying.
const PACK_BYTES_PER_MS = (25 * 1024 * 1024) / 1000;

type PackMode = 'document' | 'project';

// Where the to-be-packed files come from. Both keep the full path list up front
// (no contents); only files matching the include-filters are read at build.
type PackSource =
  | { kind: 'electron' }
  | { kind: 'browser'; entries: { path: string; file: File }[] };

interface ElectronBridge {
  isElectron?: boolean;
  portable?: boolean;
  platform?: string;
  arch?: string;
  versions?: {
    electron?: string;
    chrome?: string;
    node?: string;
    v8?: string;
  };
  openDocument?: () => Promise<ElectronDocumentOpenResult>;
  pathForFile?: (file: File) => string;
  openDocumentByPath?: (filePath: string) => Promise<ElectronDocumentOpenResult>;
  openDocumentInNewWindow?: () => void;
  openPathInNewWindow?: (filePath: string) => void;
  setRecentFiles?: (paths: string[], pinnedCount: number) => void;
  recentPreview?: RecentPreviewBridge;
  setDocumentOpen?: (open: boolean) => void;
  setCurrentDocumentPath?: (filePath?: string) => void;
  pickFolder?: () => Promise<ElectronPickFolderResult>;
  readFolder?: (payload: { paths: string[] }) => Promise<ElectronReadFolderResult>;
  pickMdzForUnpack?: () => Promise<ElectronUnpackSourceResult>;
  writeUnpackedFolder?: (payload: {
    defaultFolderName: string;
    entries: { path: string; bytes: number[] }[];
  }) => Promise<ElectronUnpackWriteResult>;
  extractFiles?: (payload: {
    files: { path: string; bytes: Uint8Array }[];
    selection: { files: string[]; folders: string[] };
  }) => Promise<{ canceled: boolean; targetPath?: string; fileCount?: number }>;
  onPackFolderProgress?: (callback: (data: PackFolderProgress) => void) => () => void;
  fetchWebImage?: WebImageBridge['fetchWebImage'];
  cancelWebImageDownloads?: WebImageBridge['cancelWebImageDownloads'];
  // View > Load Remote Images, as it is now.
  remoteImagesOn?: () => boolean;
  takePendingOpenDocument?: () => Promise<ElectronDocumentOpenResult>;
  onOpenDocumentRequested?: (callback: () => void) => () => void;
  takeStartupAction?: () => Promise<
    | { kind: 'open-dialog' }
    | { kind: 'new-document'; format: 'markdown' | 'mdz' }
    | { kind: 'help'; doc: HelpDocumentKind; page: string | null; anchor: string | null }
    | ({ kind: 'reader' } & ReaderSnapshot)
    | ({ kind: 'imported' } & ImportedDocument)
    | null
  >;
  openHelpInNewWindow?: (doc: HelpDocumentKind, page: string | null, anchor: string | null) => void;
  // View > Reading View: this document, as it is now, in this window's reader window.
  openReaderWindow?: (snapshot: { bytes: Uint8Array; fileName: string; title: string }) => void;
  // A reader window: the document again, when Reading View is chosen again.
  // A reading window's Save a Copy: a save dialog, then the bytes written as they are.
  saveCopy?: (copy: { bytes: Uint8Array; fileName: string }) => Promise<{ canceled: boolean; filePath?: string }>;
  // A help or reader window: its document is drawn, so the window can show.
  readingWindowReady?: () => void;
  // File > Import... and File > Export... (see modules/convert).
  importPick?: () => Promise<ImportPick>;
  importRun?: (tool: ConvertTool) => Promise<ImportResult>;
  exportOptions?: (payload: { fileName: string; sourceFormat: 'mdz' | 'markdown'; document: string | null }) => Promise<ExportOptions>;
  exportRun?: (payload: { format: string; bytes: Uint8Array; fileName: string; sourceFormat: 'mdz' | 'markdown'; combine: boolean; document: string | null }) => Promise<ExportResult>;
  exportPdf?: (payload: { html: string; fileName: string }) => Promise<ExportResult>;
  // File > Insert Word Template: Pandoc's own Word styles, as .docx bytes.
  wordTemplate?: () => Promise<{ bytes?: Uint8Array; command?: string; error?: boolean; message?: string; fix?: string }>;
  openExport?: () => Promise<{ ok?: boolean; error?: string }>;
  openExtracted?: () => Promise<{ ok?: boolean; error?: string }>;
  // Open in <app> / Open With… on a file in the document, with its saves coming back (#29).
  appForFile?: (extension: string) => Promise<{ name: string | null }>;
  editExternally?: (payload: {
    token: string;
    path: string;
    bytes: Uint8Array;
    watchChanges: boolean;
    how: 'open' | 'open-with';
  }) => Promise<{ ok?: boolean; canceled?: boolean; error?: string; filePath?: string }>;
  stopExternalEdits?: () => Promise<unknown>;
  confirmExternalReplace?: (payload: { path: string; app: string }) => Promise<{ replace: boolean }>;
  onExternalFileChanged?: (callback: (change: ExternalFileChange) => void) => () => void;
  onReaderUpdate?: (callback: (snapshot: ReaderSnapshot) => void) => () => void;
  onDocumentChangedExternally?: (callback: (data: { filePath: string }) => void) => () => void;
  onWindowCloseRequested?: (callback: (requestId: number) => void) => () => void;
  // Export: draw these Mermaid diagrams as PNGs (see core/services/mermaid-pictures.ts).
  onDrawMermaid?: (callback: (sources: string[], done: (pictures: MermaidPicture[]) => void, fail: (error: string) => void) => void) => () => void;
  respondWindowClose?: (requestId: number, allow: boolean) => void;
  saveDocument?: (payload: {
    filePath?: string;
    defaultDirectory?: string;
    defaultName: string;
    bytes: number[];
    mdzBytes?: number[];
    // A .mmd document as Markdown, written if it is saved as a Markdown file.
    markdownBytes?: number[];
    saveAs: boolean;
    force?: boolean;
  }) => Promise<ElectronDocumentSaveResult>;
  writeMarkdownImage?: (payload: {
    documentPath: string;
    relativeDirectory: string;
    fileName: string;
    bytes: number[];
  }) => Promise<ElectronMarkdownImageResult>;
  readMarkdownAsset?: (payload: {
    documentPath: string;
    relativePath: string;
  }) => Promise<{ dataUri?: string; error?: string }>;
  findOutsideVideo?: (path: string) => Promise<{ location?: string; trusted?: boolean; error?: string }>;
  allowOutsideVideo?: (path: string) => Promise<{ url?: string; error?: string }>;
  showInFolder?: (filePath: string) => Promise<{ ok?: boolean; error?: string }>;
  pathAction?: (filePath: string, action: 'copy-path' | 'copy-folder') => Promise<{ ok?: boolean; text?: string; error?: string }>;
  printPreview?: (payload: { html: string; title: string }) => Promise<{ ok?: boolean; error?: string }>;
  getMarkdownDefaultStatus?: () => Promise<MarkdownDefaultStatus>;
  promptMarkdownDefault?: () => Promise<MarkdownDefaultStatus>;
  getSystemIntegrationCards?: () => Promise<SystemIntegrationCards>;
  checkSystemIntegration?: (id: string) => Promise<unknown>;
  getHelperLatestVersions?: () => Promise<HelperLatestVersions>;
  runSystemIntegrationAction?: (payload: { action: SystemIntegrationAction; id?: string; via?: string }) => Promise<SystemIntegrationActionResult>;
  onSystemIntegrationFinished?: (callback: (data: { action: SystemIntegrationAction; id: string; code: number | null }) => void) => () => void;
  updates?: UpdatesBridge;
  viewSettings?: {
    colorScheme?: MdzipColorSchemePreference;
    previewWidth?: MdzipPreviewWidthChoice;
    outlineVisible?: boolean;
    outlinePosition?: MdzipOutlinePosition;
    outlineWidth?: number | null;
    documentStyles?: boolean;
    recentPreviews?: boolean;
  };
  setViewSetting?: (
    key: 'colorScheme' | 'previewWidth' | 'outlineVisible' | 'outlinePosition' | 'outlineWidth',
    value: string | boolean | number,
  ) => void;
}

declare global {
  interface Window {
    mdzipStudio?: ElectronBridge;
  }
}
interface ArchiveTreeData {
  kind: ArchiveTreeKind;
  path: string;
  document?: Document;
  asset?: Asset;
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    FormsModule,
    ButtonModule,
    DialogModule,
    TabsModule,
    SystemIntegrationDialogComponent,
    ImportDialogComponent,
    ExportDialogComponent,
    CommandBoxComponent,
    ReaderStripComponent,
    HelpDialogComponent,
    RecentPreviewComponent,
    StartPanelComponent,
    UpdatePanelComponent,
    TreeModule,
    MdzipWorkspaceComponent,
    NgIconComponent,
  ],
  providers: [
    provideIcons({
      lucideBookOpen,
      lucideBot,
      lucideCheck,
      lucideCircleCheck,
      lucideCircleMinus,
      lucideCircleX,
      lucideCopy,
      lucideDownload,
      lucideFile,
      lucideFileArchive,
      lucideFilePen,
      lucideFileText,
      lucidePalette,
      lucidePin,
      lucideFolder,
      lucideFolderOpen,
      lucideImage,
      lucideInfo,
      lucideLayoutGrid,
      lucideList,
      lucidePlus,
      lucideRefreshCw,
      lucideSave,
      lucideSaveAll,
      lucideTrash2,
      lucideTriangleAlert,
      lucideX,
    }),
  ],
  template: `
    <main class="app-shell">
      @if (packProgress()) {
        <div class="loading-overlay" aria-live="polite" aria-label="Packing folder">
          <div class="loading-spinner"></div>
          <span>{{ packProgressLabel() }}</span>
          <div class="progress-track"><div class="progress-fill" [style.width.%]="packProgressPercent()"></div></div>
          <span class="progress-detail">{{ packProgressDetail() }}</span>
        </div>
      } @else if (isLoading()) {
        <div class="loading-overlay" aria-live="polite" aria-label="Opening document...">
          <div class="loading-spinner"></div>
          <span>Opening...</span>
        </div>
      }
      <header class="app-chrome">
        @if (!isDesktopShell()) {
        <div class="menubar">
          <div class="menubar-brand">
            <img class="brand-icon" src="assets/studio-icon.svg" alt="" />
            <span class="doc-title" [title]="currentArchive()?.path ?? ''">{{ documentTitleDisplay() || 'MDZip Studio' }}</span>
          </div>
          <nav class="menu-nav">
            <div class="menu-root" (click)="$event.stopPropagation(); toggleMenu('file')" (mouseenter)="hoverMenu('file')">
              <button class="menu-root-btn" type="button" [class.active]="openMenu() === 'file'">File</button>
              @if (openMenu() === 'file') {
                <ul class="menu-popup" role="menu" (click)="$event.stopPropagation()">
                  <li role="none"><button class="menu-item" type="button" role="menuitem" (click)="newArchive(); closeMenu()"><ng-icon name="lucidePlus" size="13" /><span>New</span><kbd>{{ shortcut('N') }}</kbd></button></li>
                  <li role="none"><button class="menu-item" type="button" role="menuitem" (click)="openFilePicker(); closeMenu()"><ng-icon name="lucideFolderOpen" size="13" /><span>Open...</span><kbd>{{ shortcut('O') }}</kbd></button></li>
                  <li role="none"><button class="menu-item" type="button" role="menuitem" (click)="packFolder(); closeMenu()"><ng-icon name="lucideFolder" size="13" /><span>Pack Folder to .mdz...</span></button></li>
                  <li class="menu-sep" role="separator"></li>
                  @if (isDesktopShell()) {
                    <li role="none"><button class="menu-item" type="button" role="menuitem" [disabled]="!currentArchive()" (click)="saveArchive(); closeMenu()"><ng-icon name="lucideSave" size="13" /><span>Save</span><kbd>{{ shortcut('S') }}</kbd></button></li>
                    <li role="none"><button class="menu-item" type="button" role="menuitem" [disabled]="!currentArchive()" (click)="saveArchive(true); closeMenu()"><ng-icon name="lucideSaveAll" size="13" /><span>Save As...</span><kbd>{{ shortcut('S', true) }}</kbd></button></li>
                  } @else {
                    <li role="none"><button class="menu-item" type="button" role="menuitem" [disabled]="!currentArchive()" (click)="saveArchive(); closeMenu()"><ng-icon name="lucideDownload" size="13" /><span>Download</span><kbd>{{ shortcut('S') }}</kbd></button></li>
                  }
                  @if (isDesktopShell()) {
                    <li class="menu-sep" role="separator"></li>
                    <li role="none"><button class="menu-item" type="button" role="menuitem" [disabled]="!hasFileOnDisk()" (click)="showInFileManager()"><ng-icon name="lucideFolderOpen" size="13" /><span>Show in File Manager</span></button></li>
                    <li role="none"><button class="menu-item" type="button" role="menuitem" [disabled]="!hasFileOnDisk()" (click)="runPathAction('copy-path')"><ng-icon name="lucideCopy" size="13" /><span>Copy File Path</span></button></li>
                    <li role="none"><button class="menu-item" type="button" role="menuitem" [disabled]="!hasFileOnDisk()" (click)="runPathAction('copy-folder')"><ng-icon name="lucideCopy" size="13" /><span>Copy Folder Path</span></button></li>
                  }
                  <li class="menu-sep" role="separator"></li>
                  <li role="none"><button class="menu-item" type="button" role="menuitem" [disabled]="!canInsertTemplateFile()" (click)="insertAgentsGuide(); closeMenu()"><ng-icon name="lucideBot" size="13" /><span>Insert AGENTS.md</span></button></li>
                  <li role="none"><button class="menu-item" type="button" role="menuitem" [disabled]="!canInsertTemplateFile()" (click)="insertReadme(); closeMenu()"><ng-icon name="lucideFileText" size="13" /><span>Insert README.md</span></button></li>
                  @if (isDesktopShell()) {
                    <li role="none"><button class="menu-item" type="button" role="menuitem" [disabled]="!canInsertTemplateFile()" (click)="insertWordTemplate(); closeMenu()"><ng-icon name="lucidePalette" size="13" /><span>Insert Word Template</span></button></li>
                    <li role="none"><button class="menu-item" type="button" role="menuitem" [disabled]="!currentArchive() || readOnly()" (click)="downloadWebImages(); closeMenu()"><ng-icon name="lucideImage" size="13" /><span>Download Web Images...</span></button></li>
                  }
                  <li class="menu-sep" role="separator"></li>
                  <li role="none"><button class="menu-item" type="button" role="menuitem" [disabled]="!currentArchive()" (click)="closeDocument(); closeMenu()"><ng-icon name="lucideX" size="13" /><span>Close Document</span><kbd>{{ shortcut('W') }}</kbd></button></li>
                  <li class="menu-sep" role="separator"></li>
                  <li role="none"><button class="menu-item" type="button" role="menuitem" [disabled]="!currentArchive()" (click)="exportDraft(); closeMenu()"><span></span><span>Export Draft...</span></button></li>
                </ul>
              }
            </div>
            <div class="menu-root" (click)="$event.stopPropagation(); toggleMenu('view')" (mouseenter)="hoverMenu('view')">
              <button class="menu-root-btn" type="button" [class.active]="openMenu() === 'view'">View</button>
              @if (openMenu() === 'view') {
                <ul class="menu-popup" role="menu" (click)="$event.stopPropagation()">
                  <li role="none">
                    <button class="menu-item" type="button" role="menuitemcheckbox" [attr.aria-checked]="showLineNumbers()" (click)="toggleLineNumbers(); closeMenu()">
                      @if (showLineNumbers()) {
                        <ng-icon name="lucideCheck" size="13" />
                      } @else {
                        <span></span>
                      }
                      <span>Line Numbers</span>
                    </button>
                  </li>
                </ul>
              }
            </div>
            <div class="menu-root" (click)="$event.stopPropagation(); toggleMenu('help')" (mouseenter)="hoverMenu('help')">
              <button class="menu-root-btn" type="button" [class.active]="openMenu() === 'help'">Help</button>
              @if (openMenu() === 'help') {
                <ul class="menu-popup" role="menu" (click)="$event.stopPropagation()">
                  <li role="none"><button class="menu-item" type="button" role="menuitem" (click)="showStudioHelp(); closeMenu()"><ng-icon name="lucideBookOpen" size="13" /><span>MDZip Studio Help</span></button></li>
                  <li role="none"><button class="menu-item" type="button" role="menuitem" (click)="openHelpDocument('known-issues'); closeMenu()"><ng-icon name="lucideFileText" size="13" /><span>Known Issues</span></button></li>
                  <li role="none"><button class="menu-item" type="button" role="menuitem" (click)="openHelpDocument('changelog'); closeMenu()"><ng-icon name="lucideList" size="13" /><span>Change Log</span></button></li>
                  <li class="menu-sep" role="separator"></li>
                  <li role="none"><button class="menu-item" type="button" role="menuitem" (click)="showAbout(); closeMenu()"><ng-icon name="lucideInfo" size="13" /><span>About MDZip Studio</span></button></li>
                </ul>
              }
            </div>
          </nav>
          <div class="menubar-spacer"></div>
          @if (currentArchive()) {
            <span class="menubar-status" [class.valid]="saveValidationState() === 'valid'" [class.invalid]="saveValidationState() === 'invalid'">
              <ng-icon [name]="saveValidationState() === 'valid' ? 'lucideCircleCheck' : saveValidationState() === 'invalid' ? 'lucideCircleX' : 'lucideCircleMinus'" size="12"></ng-icon>
              {{ saveValidationLabel() }}
            </span>
          }
        </div>
        }
        @if (reader.strip(); as strip) {
          <app-reader-strip
            [strip]="strip"
            [contents]="reader.contents()"
            [currentPage]="reader.page()"
            [filesShown]="reader.filesShown()"
            (pageSelected)="reader.goTo($event.file, $event.anchor)"
            (filesToggled)="reader.toggleFiles()"
            [canShowFiles]="sourceFormat() === 'mdz'"
            [canSaveCopy]="canSaveReaderCopy()"
            (saveCopyRequested)="saveReaderCopy()"
          />
        }
        @if (reader.linkStatus(); as link) {
          <!-- Where an outside link goes, at the bottom left, as a browser shows it. -->
          <div class="reader-link-status" role="status">{{ link }}</div>
        }
        <div class="toolbar" [style.display]="readerView() ? 'none' : null">
          <button class="tb-btn" type="button" [title]="'New (' + shortcut('N') + ')'" (click)="newArchive()"><ng-icon name="lucidePlus" size="15" /></button>
          <button class="tb-btn" type="button" [title]="'Open (' + shortcut('O') + ')'" (click)="openFilePicker()"><ng-icon name="lucideFolderOpen" size="15" /></button>
          @if (isDesktopShell()) {
            <button class="tb-btn" type="button" [title]="readOnly() ? readOnlyHint : (needsSave() ? 'Save — you have unsaved changes (' + shortcut('S') + ')' : 'Saved (' + shortcut('S') + ')')" [disabled]="!currentArchive() || readOnly() || !needsSave()" (click)="saveArchive()"><ng-icon name="lucideSave" size="15" />@if (needsSave()) {<span class="tb-dot"></span>}</button>
          } @else {
            <button class="tb-btn" type="button" [title]="needsSave() ? 'Download — you have unsaved changes (' + shortcut('S') + ')' : 'Saved (' + shortcut('S') + ')'" [disabled]="!currentArchive() || !needsSave()" (click)="saveArchive()"><ng-icon name="lucideDownload" size="15" />@if (needsSave()) {<span class="tb-dot"></span>}</button>
          }
        </div>
        <input #fileInput class="file-input" type="file" accept=".md,.markdown,.mdown,.mkdn,.mkd,.mdwn,.mdtxt,.mdtext,.mmd,.mermaid,.mdz,.json,text/markdown,application/json" (change)="openArchive($event)" />
        <input #assetInput class="file-input" type="file" multiple accept="image/*,video/*,audio/*,application/pdf,.svg" (change)="onAssetFileSelected($event)" />
        <input #markdownImageInput class="file-input" type="file" accept="image/*,.svg" (change)="onMarkdownImageSelected($event)" />
        <input #folderInput class="file-input" type="file" webkitdirectory (change)="onFolderInputSelected($event)" />
      </header>

      <section class="workspace">
        @if (externalChangeBannerVisible()) {
          <div class="external-change-banner" role="status">
            <ng-icon name="lucideTriangleAlert" size="14" />
            <span>This file was changed by another program since it was opened.</span>
            <div class="external-change-actions">
              <button type="button" class="external-change-reload" (click)="reloadDocumentFromDisk()">
                <ng-icon name="lucideRefreshCw" size="12" />Reload from disk
              </button>
              <button type="button" class="external-change-dismiss" (click)="externalChangeBannerVisible.set(false)">Dismiss</button>
            </div>
          </div>
        }
        <section class="content">
          @if (!currentArchive()) {
            <div class="empty-state">
              <div class="empty-main">
              <h2>Create or open a document</h2>
              <p>Write, add images, and save everything together in one portable file.</p>
              <div class="empty-actions">
                <p-button label="New Markdown (.md)" (onClick)="newArchive('markdown')">
                  <ng-template #icon><ng-icon name="lucidePlus" size="14" /></ng-template>
                </p-button>
                <p-button label="New MDZip (.mdz)" (onClick)="newArchive('mdz')">
                  <ng-template #icon><ng-icon name="lucidePlus" size="14" /></ng-template>
                </p-button>
                <p-button label="Open Document" severity="secondary" (onClick)="openFilePicker()">
                  <ng-template #icon><ng-icon name="lucideFolderOpen" size="14" /></ng-template>
                </p-button>
              </div>
              @if (startFiles().length > 0) {
                <div class="recent-files">
                  <div class="recent-list">
                    @for (path of startFiles(); track path) {
                      @if ($index === 0 && pinnedFiles().length > 0) {
                        <div class="recent-header"><h3>Pinned</h3></div>
                      }
                      @if ($index === pinnedFiles().length) {
                        <div class="recent-header">
                          <h3>Recent</h3>
                          <button class="recent-clear" type="button" (click)="clearRecentDialogOpen.set(true)">Clear</button>
                        </div>
                      }
                      <div class="recent-item"
                        (mouseenter)="hoveredRecent.set(path)" (mouseleave)="hoveredRecent.set(null)"
                        (focusin)="focusedRecent.set(path)" (focusout)="focusedRecent.set(null)">
                        <button class="recent-open" type="button" (click)="openRecent(path)" [title]="path">
                          <span class="recent-file-icon" aria-hidden="true">
                            @if (recentFileType(path) === 'mdz') {
                              <picture>
                                <source srcset="assets/mdzip-mark/mdzip-mark-square-dark.svg" media="(prefers-color-scheme: dark)" />
                                <img src="assets/mdzip-mark/mdzip-mark-square.svg" alt="" />
                              </picture>
                            } @else {
                              <picture>
                                <source srcset="assets/mdzip-mark/markdown-mark-dark.svg" media="(prefers-color-scheme: dark)" />
                                <img src="assets/mdzip-mark/markdown-mark.svg" alt="" />
                              </picture>
                            }
                          </span>
                          <div class="recent-meta">
                            <span class="recent-name">{{ recentDisplayName(path) }}</span>
                            <span class="recent-path">{{ recentFilePath(path) }}</span>
                          </div>
                        </button>
                        @if (canShowInFolder) {
                          <button class="recent-action" type="button" (click)="showRecentInFolder(path)" [title]="showInFolderLabel()" [attr.aria-label]="showInFolderLabel()">
                            <ng-icon name="lucideFolderOpen" size="14" />
                          </button>
                        }
                        @if ($index < pinnedFiles().length) {
                          <button class="recent-action recent-pin pinned" type="button" (click)="togglePinned(path, $event)" title="Unpin" aria-label="Unpin">
                            <ng-icon name="lucidePin" size="14" />
                          </button>
                        } @else {
                          <button class="recent-action recent-pin" type="button" (click)="togglePinned(path, $event)" title="Pin to the top" aria-label="Pin to the top">
                            <ng-icon name="lucidePin" size="14" />
                          </button>
                          <button class="recent-action" type="button" (click)="removeRecent(path)" title="Remove from recent" aria-label="Remove from recent">
                            <ng-icon name="lucideX" size="14" />
                          </button>
                        }
                      </div>
                    }
                  </div>
                </div>
              }
              </div>
              <app-recent-preview class="empty-side" [path]="previewedRecent()" [colorScheme]="initialColorScheme()" [markdownExtensions]="recentPreviewExtensions">
                <app-start-panel
                  [hasRecents]="startFiles().length > 0"
                  (openSample)="openSampleDocument()"
                  (importDocument)="importDialog?.start()"
                  (systemIntegration)="openSystemIntegration(null)"
                  (changelog)="openHelpDocument('changelog')"
                  (help)="showStudioHelp($event.page, $event.anchor)"
                />
              </app-recent-preview>
            </div>
          }

          @if (currentArchive()) {
            <section class="panel workspace-panel" [class.reader-view]="readerView()" [class.studio-document-style]="documentStyleActive()">
              <mdzip-workspace
                #workspaceEditor
                [bytes]="workspaceBytes()"
                [fileName]="workspaceFileName()"
                [preserveSelectionOnReopen]="keepSelectionOnReopen()"
                [mode]="readerView() ? 'read-only' : 'editable'"
                [sourceFormat]="sourceFormat()"
                [controls]="readerView() ? reader.controls() : workspaceControls()"
                [imageHydrationAnimation]="'initial'"
                [imageInsertMode]="'ask'"
                [markdownExtensions]="documentExtensions()"
                [frontMatter]="frontMatterOptions()"
                [onConversionRequested]="handleConversionRequested"
                [initialLayout]="readerView() ? 'preview' : startLayout()"
                [navigationButtonActive]="navigationActive()"
                [progressiveTextRendering]="true"
                [initialColorScheme]="initialColorScheme()"
                [previewMaxWidth]="previewWidth()"
                [outline]="readerView() ? helpOutlineOptions() : outlineOptions()"
                [onExtractFiles]="handleExtractFiles"
                [fileCardHelp]="fileCardHelp"
                [hostFileActions]="hostFileActions"
                [fileNote]="fileNote"
                [resolveOutsideVideo]="resolveOutsideVideo"
                (colorSchemePreferenceChanged)="onColorSchemePreferenceChanged($event)"
                (previewWidthChanged)="onPreviewWidthChanged($event)"
                (outlineVisibilityChanged)="onOutlineVisibilityChanged($event)"
                (outlinePositionChanged)="onOutlinePositionChanged($event)"
                (outlineWidthChanged)="onOutlineWidthChanged($event)"
                (changed)="onWorkspaceChanged($event)"
                (selectionChanged)="onWorkspaceSelectionChanged($event)"
                (manifestChanged)="onWorkspaceManifestChanged($event)"
                (dirtyChanged)="onWorkspaceDirtyChanged($event)"
                (snapshotChanged)="onWorkspaceSnapshotChanged($event)"
                (saved)="onWorkspaceSaved($event)"
                (previewRendered)="onWorkspacePreviewRendered($event)"
                (failed)="onWorkspaceFailed($event)"
              >
              </mdzip-workspace>
            </section>
          }
        </section>
      </section>

      <footer class="statusbar" [style.display]="readerView() ? 'none' : null">
        <span class="statusbar-left">
          @if (currentArchive()) {
            <ng-icon
              class="statusbar-format"
              [name]="sourceFormat() === 'mdz' ? 'lucideFileArchive' : 'lucideFileText'"
              size="13"
              [attr.title]="sourceFormat() === 'mdz' ? 'MDZip archive (.mdz)' : mermaidFile() ? 'Mermaid diagram (.' + mermaidFile() + ')' : 'Markdown (.md)'"
            />
          }
          @if (displayStatus().kind === 'document') {
            <span class="statusbar-document">
              <span class="statusbar-action">{{ displayStatus().action }}</span>
              <span class="statusbar-target">{{ displayStatus().target }}</span>
              @if (displayStatus().context) {
                <span class="statusbar-context">({{ displayStatus().context }})</span>
              }
            </span>
          } @else {
            <span class="statusbar-message" [class.statusbar-url]="displayStatus().kind === 'url'">{{ displayStatus().text }}</span>
            @if (printCapture()) {
              <span class="statusbar-links">
                @if (printProgress(); as progress) {
                  <progress class="statusbar-progress" [value]="progress.loaded" [max]="progress.total"
                            [attr.aria-label]="'Pictures loaded for printing'"></progress>
                  <span class="statusbar-progress-text">Pictures {{ progress.loaded }} of {{ progress.total }}</span>
                }
                <button type="button" class="statusbar-link" (mousedown)="$event.preventDefault()" (click)="cancelPrintCapture()">Cancel</button>
              </span>
            }
            @if (displayStatus().kind === 'message' && lastExtract(); as extracted) {
              @if (extracted.message === statusMessage()) {
                <span class="statusbar-links">
                  <button type="button" class="statusbar-link" (mousedown)="$event.preventDefault()" (click)="openExtracted()">{{ extracted.folder ? 'Open Folder' : 'Open' }}</button>
                  @if (!extracted.folder) {
                    <button type="button" class="statusbar-link" (mousedown)="$event.preventDefault()" (click)="showExtracted()">Show in Folder</button>
                  }
                </span>
              }
            }
          }
        </span>
        <span class="statusbar-right">
          @if (documentStatsLabel()) {
            <span class="statusbar-stats" [attr.title]="documentStatsTitle()">{{ documentStatsLabel() }}</span>
          }
          <span class="statusbar-version">v{{ appVersion }}</span>
        </span>
      </footer>
    </main>

    <p-dialog header="Unsaved changes" [visible]="unsavedDialogOpen()" (visibleChange)="onUnsavedDialogVisibleChange($event)" [modal]="true" [style]="{ width: 'min(92vw, 440px)' }">
      <p class="unsaved-message">You have unsaved changes to <strong>{{ currentArchive()?.name || 'this document' }}</strong>. Do you want to save them before continuing?</p>
      <ng-template pTemplate="footer">
        <p-button label="Cancel" severity="secondary" [text]="true" (onClick)="cancelUnsavedDialog()" />
        <p-button label="Don't Save" severity="secondary" (onClick)="discardUnsavedThenContinue()" />
        <p-button [label]="readOnly() ? 'Save As...' : 'Save'" (onClick)="saveUnsavedThenContinue()">
          <ng-template #icon><ng-icon name="lucideSave" size="14" /></ng-template>
        </p-button>
      </ng-template>
    </p-dialog>

    <p-dialog header="Clear recent files" [visible]="clearRecentDialogOpen()" (visibleChange)="clearRecentDialogOpen.set($event)" [modal]="true" [style]="{ width: 'min(92vw, 440px)' }">
      <p class="unsaved-message">Clear the list of recent files? {{ pinnedFiles().length > 0 ? 'Pinned files stay, and the' : 'The' }} files themselves aren't deleted.</p>
      <ng-template pTemplate="footer">
        <p-button label="Cancel" severity="secondary" [text]="true" (onClick)="clearRecentDialogOpen.set(false)" />
        <p-button label="Clear List" (onClick)="clearRecentFiles()" />
      </ng-template>
    </p-dialog>

    <p-dialog header="File changed on disk" [visible]="saveConflictDialogOpen()" (visibleChange)="onSaveConflictDialogVisibleChange($event)" [modal]="true" [style]="{ width: 'min(92vw, 460px)' }">
      <p class="unsaved-message"><strong>{{ currentArchive()?.name || 'This file' }}</strong> was changed by another program since Studio last read it. Overwriting now will discard those external changes.</p>
      <ng-template pTemplate="footer">
        <p-button label="Cancel" severity="secondary" [text]="true" (onClick)="cancelSaveConflict()" />
        <p-button label="Overwrite Anyway" (onClick)="confirmOverwriteExternalChange()">
          <ng-template #icon><ng-icon name="lucideSave" size="14" /></ng-template>
        </p-button>
      </ng-template>
    </p-dialog>

    <p-dialog header="Pack Folder to .mdz" [visible]="packFolderDialogOpen()" (visibleChange)="packFolderDialogOpen.set($event)" [modal]="true" [style]="{ width: 'min(92vw, 560px)' }">
      <div class="dialog-form">
        <p>Packaging <strong>{{ packFolderName() }}</strong> — {{ packFileCount() }} file{{ packFileCount() === 1 ? '' : 's' }} found. Only files matching the include filters are added.</p>
        <label class="full-width">
          Include filters <small>(one glob per line)</small>
          <textarea class="pack-filters" [ngModel]="packFilters()" (ngModelChange)="packFilters.set($event)" rows="6" spellcheck="false"></textarea>
        </label>
        <div class="pack-fields">
          <label>
            Mode
            <select [ngModel]="packMode()" (ngModelChange)="packMode.set($any($event))">
              <option value="document">Document — open in memory</option>
              <option value="project">Project — save to disk first</option>
            </select>
          </label>
          <label>
            Entry point
            <select [ngModel]="packEntryPoint()" (ngModelChange)="packEntryPoint.set($event)">
              <option value="">auto-detect</option>
              @for (path of packEntryOptions(); track path) {
                <option [value]="path">{{ path }}</option>
              }
            </select>
          </label>
          <label>
            Title
            <input type="text" [ngModel]="packTitle()" (ngModelChange)="packTitle.set($event)" placeholder="Optional" />
          </label>
          <label>
            Author
            <input type="text" [ngModel]="packAuthor()" (ngModelChange)="packAuthor.set($event)" placeholder="Optional" />
          </label>
          <label class="full-width">
            Description
            <input type="text" [ngModel]="packDescription()" (ngModelChange)="packDescription.set($event)" placeholder="Optional" />
          </label>
        </div>
      </div>
      <ng-template pTemplate="footer">
        <p-button label="Cancel" severity="secondary" [text]="true" (onClick)="packFolderDialogOpen.set(false)" />
        <p-button label="Pack" (onClick)="confirmPackFolder()">
          <ng-template #icon><ng-icon name="lucideFolder" size="14" /></ng-template>
        </p-button>
      </ng-template>
    </p-dialog>

    <p-dialog [header]="insertTemplateDialogTitle()" [visible]="insertTemplateDialogOpen()" (visibleChange)="onInsertTemplateDialogVisibleChange($event)" [modal]="true" [style]="{ width: 'min(92vw, 440px)' }">
      <div class="dialog-form">
        <p>{{ insertTemplateDialogMessage() }}</p>
      </div>
      <ng-template pTemplate="footer">
        <p-button label="Cancel" severity="secondary" [text]="true" (onClick)="cancelInsertTemplate()" />
        <p-button label="Replace" (onClick)="confirmInsertTemplate()" />
      </ng-template>
    </p-dialog>

    <p-dialog header="Word Template" [visible]="!!wordTemplateNotice()" (visibleChange)="$event || wordTemplateNotice.set(null)" [modal]="true" [style]="{ width: 'min(92vw, 520px)' }">
      @if (wordTemplateNotice(); as notice) {
        <div class="dialog-form">
          @if (notice.kind === 'added') {
            <p>
              Added <strong>{{ notice.path }}</strong>, Pandoc's own Word styles. File &gt; Export… as Word now uses
              its styles; the manifest names it (<code>pandoc.referenceDoc</code>).
            </p>
            @if (canOpenInApp()) {
              <p>
                To make exported documents look your way, choose <strong>{{ openInAppLabel(notice.path) }}</strong>
                and change its styles (not its text). Each time you save it there, the change comes back here;
                then save the document.
              </p>
            } @else {
              <p>
                To make exported documents look your way: in the contents pane, right-click it and choose
                <strong>Extract…</strong>; open it in Word, change its styles (not its text) and save it; then
                right-click it again and choose <strong>Replace…</strong>. Save the document.
              </p>
            }
            @if (notice.command) {
              <app-command-box label="Made with" [command]="notice.command" />
            }
          } @else {
            <p class="dialog-error" role="alert">{{ notice.message }}</p>
            @if (notice.fix) {
              <app-command-box label="To fix it, run" [command]="notice.fix" note="Run it in a terminal, then try again." />
            }
          }
        </div>
      }
      <ng-template pTemplate="footer">
        @if (wordTemplateNotice(); as notice) {
          @if (notice.kind === 'added') {
            <p-button label="How to change the styles" severity="secondary" [text]="true" (onClick)="wordTemplateNotice.set(null); showStudioHelp('import-export.md', 'word-styles')" />
            @if (canOpenInApp()) {
              <p-button label="Close" severity="secondary" [text]="true" (onClick)="wordTemplateNotice.set(null)" />
              <p-button [label]="openInAppLabel(notice.path)" (onClick)="wordTemplateNotice.set(null); editExternally(notice.path, 'open')" />
            } @else {
              <p-button label="OK" (onClick)="wordTemplateNotice.set(null)" />
            }
          } @else {
            <p-button label="System Integration…" severity="secondary" [text]="true" (onClick)="wordTemplateNotice.set(null); openSystemIntegration('helpers')" />
            <p-button label="OK" (onClick)="wordTemplateNotice.set(null)" />
          }
        }
      </ng-template>
    </p-dialog>

    <p-dialog header="Convert to MDZip" [visible]="convertDialogOpen()" (visibleChange)="onConvertDialogVisibleChange($event)" [modal]="true" [style]="{ width: 'min(92vw, 460px)' }">
      <div class="dialog-form">
        <p>Convert this Markdown document into an MDZip archive? Its relative images are embedded so the archive is self-contained.</p>
        @if (convertWebImageCount() > 0) {
          <div class="web-images-choice">
            <p>This document uses {{ imageCount(convertWebImageCount()) }} from the web.</p>
            <label class="check"><input type="checkbox" [checked]="convertDownloadWebImages()" (change)="convertDownloadWebImages.set($any($event.target).checked)" /> Download them into the file</label>
            <label class="check indent"><input type="checkbox" [disabled]="!convertDownloadWebImages()" [checked]="webImagesRecordSources()" (change)="webImagesRecordSources.set($any($event.target).checked)" /> Note where each one came from</label>
            <p class="web-images-hint">Downloading contacts those websites. Only copy images you're allowed to share.</p>
          </div>
        }
      </div>
      <ng-template pTemplate="footer">
        <p-button label="Cancel" severity="secondary" [text]="true" (onClick)="cancelConvertToMdz()" />
        <p-button label="Convert" (onClick)="confirmConvertToMdz()" />
      </ng-template>
    </p-dialog>

    <p-dialog header="Images from the web" [visible]="webImagesOffer() !== null" (visibleChange)="!$event && webImagesOffer.set(null)" [modal]="true" [style]="{ width: 'min(92vw, 480px)' }">
      @if (webImagesOffer(); as offer) {
        <div class="dialog-form web-images-choice">
          <p>This document uses {{ imageCount(offer.count) }} from the web. They still load from their websites, so the file isn't self-contained. Download them into the file?</p>
          @if (offer.badges > 0) {
            <p class="web-images-hint">{{ offer.badges === 1 ? '1 status badge stays a link' : offer.badges + ' status badges stay links' }}, since it's meant to show the latest status.</p>
          }
          <label class="check"><input type="checkbox" [checked]="webImagesRecordSources()" (change)="webImagesRecordSources.set($any($event.target).checked)" /> Note where each one came from</label>
          <p class="web-images-hint">Downloading contacts those websites. Only copy images you're allowed to share.</p>
        </div>
      }
      <ng-template pTemplate="footer">
        <p-button label="Not now" severity="secondary" [text]="true" (onClick)="webImagesOffer.set(null)" />
        <p-button label="Download" (onClick)="confirmWebImagesOffer()" />
      </ng-template>
    </p-dialog>

    <p-dialog header="Downloading images" [visible]="webImagesProgress() !== null" [modal]="true" [closable]="false" [style]="{ width: 'min(92vw, 420px)' }">
      @if (webImagesProgress(); as progress) {
        <div class="dialog-form">
          <p>Downloading {{ progress.done < progress.total ? progress.done + 1 : progress.total }} of {{ progress.total }}…</p>
          <progress class="web-images-progress" [value]="progress.done" [max]="progress.total || 1"></progress>
        </div>
      }
      <ng-template pTemplate="footer">
        <p-button label="Cancel" severity="secondary" [text]="true" (onClick)="cancelWebImageDownload()" />
      </ng-template>
    </p-dialog>

    <p-dialog header="Images from the web" [visible]="webImagesResult() !== null" (visibleChange)="!$event && closeWebImagesResult()" [modal]="true" [style]="{ width: 'min(92vw, 520px)' }">
      @if (webImagesResult(); as result) {
        <div class="dialog-form web-images-result">
          <p>{{ result.summary }}</p>
          @if (result.failed.length) {
            <ul class="web-images-failures">
              @for (item of result.failed; track item.url) {
                <li><code [title]="item.url">{{ item.short }}</code> — <span class="web-images-reason">{{ item.reason }}</span></li>
              }
            </ul>
          }
          @if (result.added > 0) {
            <p class="web-images-hint">The document isn't saved yet.</p>
          }
        </div>
      }
      <ng-template pTemplate="footer">
        @if (webImagesResult()?.canUndo) {
          <p-button label="Undo" severity="secondary" [text]="true" (onClick)="undoWebImageDownload()" />
        }
        <p-button label="OK" (onClick)="closeWebImagesResult()" />
      </ng-template>
    </p-dialog>

    <p-dialog
      header="Add Image"
      [visible]="imageDestinationDialogOpen()"
      (visibleChange)="onImageDestinationDialogVisibleChange($event)"
      [modal]="true"
      [style]="{ width: 'min(92vw, 520px)' }"
    >
      <div class="image-destination-dialog">
        <p>Choose how this image should be stored.</p>

        <button
          type="button"
          class="destination-option"
          [disabled]="!canWriteLinkedMarkdownImage()"
          (click)="chooseMarkdownImageDestination('same')"
        >
          <strong>Put file in same folder</strong>
          <span>Copy the image beside the Markdown file and insert a relative link.</span>
        </button>

        <div class="destination-option destination-subfolder" [class.disabled]="!canWriteLinkedMarkdownImage()">
          <button
            type="button"
            [disabled]="!canWriteLinkedMarkdownImage() || !isValidImageSubfolder()"
            (click)="chooseMarkdownImageDestination('subfolder')"
          >
            <strong>Put file in subfolder</strong>
            <span>Create or use a folder beside the Markdown file.</span>
          </button>
          <label>
            Subfolder name
            <input
              type="text"
              [ngModel]="imageSubfolder()"
              (ngModelChange)="imageSubfolder.set($event)"
              placeholder="images"
              [disabled]="!canWriteLinkedMarkdownImage()"
            />
          </label>
        </div>

        <button type="button" class="destination-option" (click)="convertMarkdownForImage()">
          <strong>Convert to .mdz</strong>
          <span>Embed the image in a portable MDZip document.</span>
        </button>

        @if (!canWriteLinkedMarkdownImage()) {
          <p class="destination-note">Save this Markdown file to disk before placing linked images beside it.</p>
        }
      </div>
      <ng-template pTemplate="footer">
        <p-button label="Cancel" severity="secondary" [text]="true" (onClick)="cancelImageDestination()" />
      </ng-template>
    </p-dialog>

    <p-dialog header="About MDZip Studio" [visible]="aboutOpen()" (visibleChange)="aboutOpen.set($event)" [modal]="true" [style]="{ width: 'min(92vw, 640px)' }">
      <p-tabs [value]="aboutTab()" (valueChange)="aboutTab.set($any($event))">
        <p-tablist>
          <p-tab value="about">About</p-tab>
          <p-tab value="libraries">Libraries</p-tab>
          <p-tab value="license">License</p-tab>
          <p-tab value="debug">Debug</p-tab>
        </p-tablist>
        <p-tabpanels>
          <p-tabpanel value="about">
            <div class="about-dialog">
              <img class="about-mark" src="assets/studio-icon.svg" alt="" />
              <div class="about-body">
                <h2>MDZip Studio</h2>
                <p class="about-version">Version {{ appVersion }}@if (installKind) { · {{ installKind }}}</p>
                @if (aboutOpen()) { <app-update-panel /> }
                <p>A Markdown editor that saves as <strong>MDZip</strong> when you need it - portable documents with embedded images and assets. It uses CommonMark-based editing, GFM-style preview rendering, HTML sanitization, highlighted fenced code blocks, and inline Mermaid diagrams.</p>
                <div class="about-links">
                  <a href="https://mdzip.org" target="_blank" rel="noopener">mdzip.org</a>
                  <a href="https://github.com/mdzip-project" target="_blank" rel="noopener">GitHub</a>
                  <button type="button" (click)="showPrivacyPolicy()">Privacy Policy</button>
                </div>
              </div>
            </div>
          </p-tabpanel>
          <p-tabpanel value="libraries">
            <div class="about-tab-scroll">
              <p class="about-section-note">MDZip Studio is built with these open source libraries. Thank you to their authors and contributors.</p>
              <h3 class="about-section-title">MDZip Libraries</h3>
              <table class="library-table">
                <thead>
                  <tr><th>Library</th><th>Version</th><th>License</th></tr>
                </thead>
                <tbody>
                  @for (lib of firstPartyLibraries; track lib.name) {
                    <tr>
                      <td><a [href]="lib.homepage" target="_blank" rel="noopener">{{ lib.name }}</a></td>
                      <td>{{ lib.version }}</td>
                      <td>{{ lib.license }}</td>
                    </tr>
                  }
                </tbody>
              </table>
              <h3 class="about-section-title">Third-Party Libraries</h3>
              <table class="library-table">
                <thead>
                  <tr><th>Library</th><th>Version</th><th>License</th></tr>
                </thead>
                <tbody>
                  @for (lib of openSourceLibraries; track lib.name) {
                    <tr>
                      <td><a [href]="lib.homepage" target="_blank" rel="noopener">{{ lib.name }}</a></td>
                      <td>{{ lib.version }}</td>
                      <td>{{ lib.license }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </p-tabpanel>
          <p-tabpanel value="license">
            <div class="about-tab-scroll">
              <p class="about-section-note">MDZip Studio is released under the {{ appLicenseName }} license.</p>
              <pre class="license-text">{{ appLicenseText }}</pre>
            </div>
          </p-tabpanel>
          <p-tabpanel value="debug">
            <div class="about-tab-scroll">
              <div class="debug-header">
                <p class="about-section-note">Detailed version information for bug reports.</p>
                <p-button [label]="debugCopied() ? 'Copied' : 'Copy'" severity="secondary" size="small" (onClick)="copyDebugInfo()">
                  <ng-template #icon><ng-icon [name]="debugCopied() ? 'lucideCheck' : 'lucideCopy'" size="13" /></ng-template>
                </p-button>
              </div>
              <table class="library-table debug-table">
                <tbody>
                  @for (entry of debugInfo(); track entry.label) {
                    <tr>
                      <td>{{ entry.label }}</td>
                      <td>{{ entry.value }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </p-tabpanel>
        </p-tabpanels>
      </p-tabs>
      <ng-template pTemplate="footer">
        <p-button label="Close" (onClick)="aboutOpen.set(false)" />
      </ng-template>
    </p-dialog>

    <app-help-dialog [markdownExtensions]="markdownExtensions" />

    <p-dialog header="Default Markdown editor" [visible]="mdDefaultPromptOpen()" (visibleChange)="mdDefaultPromptOpen.set($event)" [modal]="true" [closable]="!mdDefaultBusy()" [style]="{ width: 'min(92vw, 460px)' }">
      <div class="dialog-form">
        <p>Make MDZip Studio the default app for Markdown files: <strong>.md</strong>, <strong>.markdown</strong> and the like? Windows only lets you choose that yourself, so <strong>Set as Default</strong> opens the place to do it.</p>
      </div>
      <ng-template pTemplate="footer">
        <p-button label="Not now" severity="secondary" [text]="true" [disabled]="mdDefaultBusy()" (onClick)="dismissMarkdownDefaultPrompt()" />
        <p-button label="Set as Default" [loading]="mdDefaultBusy()" (onClick)="setMarkdownDefault()" />
      </ng-template>
    </p-dialog>

    <app-system-integration-dialog [visible]="systemIntegrationOpen()" [initialTab]="systemIntegrationTab()" (visibleChange)="systemIntegrationOpen.set($event)" (learnMore)="showSystemIntegrationHelp($any($event))" />
    <app-import-dialog
      (imported)="openImported($event)"
      (importedElsewhere)="statusMessage.set('Imported ' + $event + ' in a new window')"
      (showSystemIntegration)="openSystemIntegration('helpers')"
      (help)="showStudioHelp('import-export.md', $event)" />
    <app-export-dialog
      [runExport]="runExport"
      (showSystemIntegration)="openSystemIntegration('helpers')"
      (help)="showStudioHelp('import-export.md', $event)" />

    <!-- Hidden print-capture workspace. Off-screen but laid out (not
         display:none): Mermaid needs real geometry to measure its diagrams.
         Forced light so the PDF never bakes in dark-scheme colors. -->
    @if (printCapture(); as capture) {
      <div class="print-capture-host" aria-hidden="true">
        <mdzip-workspace
          #printWorkspace
          [bytes]="capture.bytes"
          [fileName]="capture.fileName"
          mode="read-only"
          [sourceFormat]="sourceFormat()"
          controls="preview"
          initialLayout="preview"
          initialColorScheme="light"
          [imageHydrationAnimation]="'off'"
          [markdownExtensions]="documentExtensions()"
          [frontMatter]="frontMatterOptions()"
          [navigationButtonActive]="false"
          [progressiveTextRendering]="false"
          [eagerImages]="true"
          (assetsProgress)="onPrintCaptureProgress($event)"
          (assetsHydrated)="onPrintCaptureReady()"
          (failed)="onPrintCaptureFailed($event)"
        />
      </div>
    }
  `,
  styleUrls: ['./app.component.scss'],
})
export class AppComponent implements OnDestroy {
  @ViewChild('fileInput') private fileInput?: ElementRef<HTMLInputElement>;
  @ViewChild('assetInput') private assetInput?: ElementRef<HTMLInputElement>;
  @ViewChild('markdownImageInput') private markdownImageInput?: ElementRef<HTMLInputElement>;
  @ViewChild('folderInput') private folderInput?: ElementRef<HTMLInputElement>;
  @ViewChild('workspaceEditor') private workspaceEditor?: MdzipWorkspaceComponent;
  @ViewChild(HelpDialogComponent) helpDialog?: HelpDialogComponent;
  @ViewChild(ImportDialogComponent) importDialog?: ImportDialogComponent;
  @ViewChild(ExportDialogComponent) exportDialog?: ExportDialogComponent;
  @ViewChild('printWorkspace', { read: ElementRef }) private printWorkspaceRef?: ElementRef<HTMLElement>;

  readonly currentArchive = this.archiveService.currentArchive;
  readonly isDesktopShell = signal(Boolean(window.mdzipStudio?.isElectron));
  readonly documents = this.archiveService.documents;
  readonly assets = this.archiveService.assets;
  readonly selectedDocumentId = signal<string | null>(null);
  readonly selectedAssetId = signal<string | null>(null);
  readonly assetViewMode = signal<AssetViewMode>('tiles');
  readonly statusMessage = signal('Ready');
  // What Extract… last wrote, for the status bar's Open and Show in Folder.
  // They show only while the status bar still says what was extracted.
  readonly lastExtract = signal<{ path: string; folder: boolean; message: string } | null>(null);
  private readonly hoverUrl = signal<string | null>(null);
  readonly displayStatus = computed<StatusbarDisplay>(() => {
    const url = this.hoverUrl();
    if (url) return { kind: 'url', text: url };

    const text = this.statusMessage();
    const documentStatus = /^(Viewing|Editing)\s+(.+)$/.exec(text);
    if (documentStatus) {
      const target = /^(.*?)\s+\((.+)\)$/.exec(documentStatus[2]);
      return {
        kind: 'document',
        text,
        action: documentStatus[1],
        target: target ? target[1] : documentStatus[2],
        context: target?.[2],
      };
    }

    return { kind: 'message', text };
  });
  readonly isHoveringLink = computed(() => this.hoverUrl() !== null);
  readonly validationIssues = signal<ValidationError[]>([]);
  readonly saveValidationState = signal<SaveValidationState>('unchecked');
  readonly recentFiles = signal<string[]>(this.storageService.getRecentFiles());
  readonly pinnedFiles = signal<string[]>(this.storageService.getPinnedFiles());
  // The start screen's tiles: the pinned files, then the recent ones.
  readonly startFiles = computed(() => [...this.pinnedFiles(), ...this.recentFiles()]);
  // The start screen's preview (#30): the tile under the pointer, else the one
  // with the keyboard focus. A tile removed while pointed at sends no mouseleave.
  readonly recentPreviewsOn = signal(!!window.mdzipStudio?.recentPreview && window.mdzipStudio.viewSettings?.recentPreviews !== false);
  readonly hoveredRecent = signal<string | null>(null);
  readonly focusedRecent = signal<string | null>(null);
  readonly previewedRecent = computed(() => {
    if (!this.recentPreviewsOn()) return null;
    const listed = (path: string | null) => (path && this.startFiles().includes(path) ? path : null);
    return listed(this.hoveredRecent()) ?? listed(this.focusedRecent());
  });
  readonly recentTitles = signal<Record<string, string>>(this.storageService.getRecentTitles());
  readonly workspaceBytes = signal<Uint8Array | null>(null);
  // Whether the workspace nav pane starts open. Off by default; turned on when
  // a packed folder opens, since those archives benefit from the file tree.
  readonly navigationActive = signal(false);
  // The same document coming back with new bytes (reloaded from disk, a file
  // added to it) keeps you on the file you were on; another document starts at
  // its own entry point, even if it has a file of the same name.
  readonly keepSelectionOnReopen = signal(false);
  // The layout a document opens in: View, to read it; Split when there's
  // something to type first (a new or empty document) or, for a Mermaid file,
  // the diagram beside its source. A new value rebuilds the workspace, so it's
  // set together with workspaceBytes.
  readonly startLayout = signal<'preview' | 'split' | 'source'>('preview');
  // The next openDocumentBytes is the open document again (converted, images
  // added): stay in the layout it's in.
  private keepLayoutOnReopen = false;
  readonly workspaceFileName = computed(() => {
    const archive = this.currentArchive();
    const name = archive ? this.toSafeFilename(archive.name) : 'document';
    return this.sourceFormat() === 'markdown' ? `${name}.md` : `${name}.mdz`;
  });
  // A reading window's document as it arrived, for Save a Copy: written
  // unchanged, under the name it came with (mdzip-studio-help-1.7.0.mdz).
  private readerCopy: { bytes: Uint8Array; fileName: string } | null = null;
  readonly latestWorkspaceBytes = signal<Uint8Array | null>(null);
  readonly latestWorkspaceSnapshot = signal<MdzipWorkspaceSnapshot | null>(null);

  // Live word/character/line/reading-time stats for the open Markdown entry,
  // shown in the status bar. Null when nothing markdown-shaped is in view
  // (welcome screen, manifest.json panel, an image entry, …).
  readonly documentStats = signal<MdzipDocumentStats | null>(null);

  // Set when opening an empty, non-default-named file whose title we seeded from
  // the file name (issue #18). The heading exists in the editor but not on disk,
  // so it counts as unsaved (folded into needsSave); cleared on save/close/open.
  readonly headingAutoInserted = signal(false);
  readonly documentStatsLabel = computed(() => {
    const s = this.documentStats();
    if (!s || !this.currentArchive()) return null;
    const n = (value: number) => value.toLocaleString();
    const parts = [
      `${n(s.words)} ${s.words === 1 ? 'word' : 'words'}`,
      `${n(s.characters)} ${s.characters === 1 ? 'char' : 'chars'}`,
      `${n(s.lines)} ${s.lines === 1 ? 'line' : 'lines'}`,
    ];
    if (s.readingTimeMinutes >= 1) {
      parts.push(`${Math.round(s.readingTimeMinutes)} min read`);
    }
    return parts.join(' · ');
  });
  readonly documentStatsTitle = computed(() => {
    const s = this.documentStats();
    if (!s) return null;
    const n = (value: number) => value.toLocaleString();
    return [
      `${n(s.words)} words`,
      `${n(s.characters)} characters (${n(s.charactersNoSpaces)} without spaces)`,
      `${n(s.lines)} lines`,
      `~${Math.max(1, Math.round(s.readingTimeMinutes))} min read at ${MDZIP_DEFAULT_READING_WORDS_PER_MINUTE} wpm`,
    ].join('\n');
  });

  private recomputeDocumentStats(snapshot: MdzipWorkspaceSnapshot | null): void {
    this.documentStats.set(
      snapshot && snapshot.currentPathType === 'markdown' && !this.mermaidFile()
        ? computeDocumentStats(snapshot.currentText)
        : null
    );
  }
  readonly documentTree = computed(() =>
    this.buildTree(this.documents(), 'document')
  );
  readonly assetTree = computed(() =>
    this.buildTree(this.assets(), 'asset')
  );
  readonly selectedDocumentTreeNode = computed(() =>
    this.findTreeNode(this.documentTree(), (node) => node.data?.document?.id === this.selectedDocumentId())
  );
  readonly selectedAssetTreeNode = computed(() =>
    this.findTreeNode(this.assetTree(), (node) => node.data?.asset?.id === this.selectedAssetId())
  );
  readonly selectedDocument = computed(() => {
    const selectedId = this.selectedDocumentId();
    return this.documents().find((document) => document.id === selectedId) ?? this.documents()[0];
  });
  readonly selectedDocumentName = computed(() => this.selectedDocument()?.name ?? 'No document selected');
  readonly documentTitle = computed(() => this.currentArchive()?.name ?? '');
  // True when the opened file carries the OS read-only attribute. The app does
  // not clear it; the user must do so in the OS and reopen to edit/save.
  readonly readOnly = signal(false);
  // Shortcut labels for tooltips and menus: ⌘/⇧ on macOS, Ctrl+/Shift+ elsewhere.
  isMac(): boolean {
    const platform = window.mdzipStudio?.platform;
    return platform ? platform === 'darwin' : /^Mac/i.test(navigator.platform ?? '');
  }
  shortcut(key: string, shift = false): string {
    return this.isMac() ? `${shift ? '⇧' : ''}⌘${key}` : `Ctrl+${shift ? 'Shift+' : ''}${key}`;
  }
  readonly readOnlyHint = 'This file is read-only. Use "Save As" to save your changes to a new file, or clear the read-only attribute in your operating system and reopen it to edit in place.';
  readonly documentTitleDisplay = computed(() => {
    const readerTitle = this.reader.title();
    if (readerTitle) return readerTitle;
    const name = this.documentTitle();
    return name && this.readOnly() ? `${name} (read-only)` : name;
  });
  readonly manifestDraft = computed(() => this.currentArchive()?.manifest ?? null);
  readonly documentPaths = computed(() => this.documents().map((document) => document.name));
  readonly validationSummary = computed(() => {
    const issueCount = this.validationIssues().length;
    if (this.saveValidationState() === 'unchecked') return 'Checks will run the next time you save.';
    if (issueCount === 0) return 'No technical issues reported.';
    return `${issueCount} issue${issueCount === 1 ? '' : 's'} found.`;
  });
  readonly saveValidationLabel = computed(() => {
    switch (this.saveValidationState()) {
      case 'valid':
        return 'Saved checks passed';
      case 'invalid':
        return 'Needs attention';
      default:
        return 'Not checked';
    }
  });

  readonly openMenu = signal<string | null>(null);
  readonly sourceFormat = signal<'markdown' | 'mdz'>('markdown');
  // Set while the open plain-text document is a Mermaid file (.mmd): the
  // extension it was opened with. The editor treats it as Markdown whose
  // preview is one diagram; its text stays plain Mermaid source.
  private readonly mermaidExtension = signal<string | null>(null);
  readonly mermaidFile = computed(() => (this.sourceFormat() === 'markdown' ? this.mermaidExtension() : null));
  // A diagram's own `---` block isn't document front matter to list.
  readonly frontMatterOptions = computed(() => (this.mermaidFile() ? { enabled: false } : {}));

  // The open text as Markdown: a .mmd's source goes in a mermaid block.
  private asMarkdown(text: string): string {
    return this.mermaidFile() ? mermaidFileAsMarkdown(text) : text;
  }
  readonly showLineNumbers = signal(true);
  readonly workspaceControls = computed(() => {
    // Studio wants the full hosted-editor formatting toolbar, including the
    // explicit hard line-break button (`insert-line-break`). Keep this override
    // here instead of relying only on the package preset so future editor
    // preset tweaks do not silently remove the button from Studio.
    // None of it applies to a Mermaid file.
    const formatting = this.mermaidFile() ? false : STUDIO_FORMATTING_CONTROLS;
    return this.isDesktopShell()
      ? { preset: 'hosted-editor' as const, title: false, lineNumbers: this.showLineNumbers(), formatting }
      : { preset: 'hosted-editor' as const, lineNumbers: this.showLineNumbers(), formatting };
  });

  // Mermaid render extension (lazy-loads the mermaid library only when a
  // document actually contains a ```mermaid block). theme: 'auto' follows the
  // editor's color scheme. Stable reference: the workspace diffs extensions by name.
  // Disk path of the currently open plain-Markdown file, and a per-document
  // cache of inlined sibling images. Used to render relative `![](./img.png)`
  // references that the renderer can't resolve against its own origin.
  private currentMarkdownPath: string | null = null;
  // Data-URI cache for a .md's relative images, keyed by archive path. Used to
  // recover bytes when embedding images on conversion/save.
  private readonly mdAssetCache = new Map<string, string>();
  // Per-document image-reference sets for the orphan correction, keyed by
  // lowercased archive path. Cleared on structural (changed) events; the open
  // document is always recomputed from its live text instead.
  private readonly orphanRefsByPath = new Map<string, Set<string>>();
  // Monotonic token so a stale async orphan pass never overwrites a newer one.
  private orphanCorrectionRun = 0;
  // Preview cache of blob: object URLs for the same images. The preview re-runs
  // on every keystroke, so it must reference short, stable URLs the browser can
  // decode once and reuse instead of re-decoding multi-MB data URIs.
  private readonly mdPreviewUrlCache = new Map<string, string>();
  // Relative .md images are deliberately split across transformHtml + mount:
  //
  // 1. transformHtml may only add tiny metadata. Do NOT inline image data here.
  //    The editor sanitizes transformHtml output and then serializes it into the
  //    preview on every keystroke; large data: URLs here make typing laggy.
  //    Once mount has warmed a blob: URL, transformHtml is allowed to substitute
  //    that short stable URL on later renders. That lets the editor skip its
  //    progressive image slot entirely while typing, so the first-load hydration
  //    effect does not replay on every keystroke.
  // 2. mount runs after sanitization and DOM insertion. That is where loose
  //    sibling images are read and swapped to cached blob: URLs for fast typing.
  // 3. The editor's progressive image path may remove the original relative
  //    src before mount runs, so transformHtml preserves it in
  //    MARKDOWN_IMAGE_SOURCE_ATTR. Without that marker, images break again.
  //
  // The extension name is intentionally versioned by behavior. editor-ng keys
  // extension updates by name, so changing hook behavior under the same name can
  // leave a live dev window with a stale extension until the view is recreated.
  //
  // Each has updateColorScheme, if only to do nothing: without it the editor
  // draws the whole preview again on a theme change, and it scrolls to the top.
  readonly markdownExtensions: readonly MdzipMarkdownRenderExtension[] = [
    mermaidFileExtension(
      () => this.mermaidFile() !== null,
      async () => {
        const snapshot = await this.workspaceEditor?.getCurrentSnapshot();
        return snapshot ? new TextDecoder().decode(await snapshot.bytes.arrayBuffer()) : null;
      },
    ),
    mdzipMermaidExtension({ loadMermaid: loadStudioMermaid }),
    mdzipMathExtension(),
    {
      name: 'studio-html-image-layout',
      mount: (container) => this.mountHtmlImageLayout(container),
      updateColorScheme: () => {},
    },
    {
      name: 'studio-relative-images-mounted',
      sanitize: { addAttr: [MARKDOWN_IMAGE_SOURCE_ATTR] },
      transformHtml: (html, context) => this.markRelativeMarkdownImages(html, context),
      mount: (container, context) => this.mountRelativeMarkdownImages(container, context),
      updateColorScheme: () => {},
    },
    {
      // Copying preview text into another app (e.g. Word) loses images: the
      // preview intentionally keeps blob: URLs live (see mountRelativeMarkdownImages)
      // and blob: URLs only resolve inside this renderer, not in another app's
      // paste target. This inlines blob: images as data: URIs in the *copied*
      // HTML only, on demand at copy time — it never touches the live preview DOM,
      // so it doesn't reintroduce the keystroke-lag that data: URIs caused there.
      name: 'studio-copy-images-inline',
      mount: (container) => this.mountCopyImagesInline(container),
      updateColorScheme: () => {},
    },
  ];

  // View > Load Remote Images, as it is now. A change redraws the open document.
  private readonly remoteImages = signal(window.mdzipStudio?.remoteImagesOn?.() ?? true);
  readonly documentExtensions = computed(() => this.remoteImages()
    ? this.markdownExtensions
    : [...this.markdownExtensions, webImagesOffExtension]);
  private readonly handleRemoteImagesCommand = (event: Event) =>
    this.ngZone.run(() => this.remoteImages.set((event as CustomEvent<boolean>).detail === true));

  // The start screen's preview draws diagrams, formulas and picture sizes the same way;
  // the other extensions are for the open document.
  readonly recentPreviewExtensions: readonly MdzipMarkdownRenderExtension[] = [
    mdzipMermaidExtension({ loadMermaid: loadStudioMermaid }),
    mdzipMathExtension(),
    { name: 'studio-html-image-layout', mount: (container) => this.mountHtmlImageLayout(container), updateColorScheme: () => {} },
  ];

  readonly appVersion = APP_VERSION;
  // Windows only: the portable version or an installed one (Help > About).
  readonly installKind = window.mdzipStudio?.platform === 'win32'
    ? (window.mdzipStudio.portable ? 'Portable version' : 'Installed')
    : null;
  // True while the editor holds unsaved edits, driven by the workspace's
  // (dirtyChanged) event. Powers the Save button's emphasis and the
  // unsaved-changes guard on close/new/open.
  readonly isDirty = signal(false);
  // Unsaved-changes confirmation. `pendingDiscardAction` is the close/new/open
  // the user was attempting; it runs only after they Save or choose Don't Save.
  readonly unsavedDialogOpen = signal(false);
  readonly clearRecentDialogOpen = signal(false);
  private pendingDiscardAction: (() => void) | null = null;
  // Optional counterpart to pendingDiscardAction: run when the user backs out of
  // the prompt (Cancel / Esc / a failed Save). Used by the window-close guard so
  // the main process learns the window should stay open. No-op for close/new/open.
  private pendingCancelAction: (() => void) | null = null;
  // In-place Save was blocked because the file changed on disk since Studio
  // last read/wrote it (another program, or the same file open in another
  // Studio window). "Overwrite Anyway" retries the save with force: true.
  readonly saveConflictDialogOpen = signal(false);
  // Live notice (main-process file watch) that the open document changed on
  // disk — a softer heads-up than the save-time guard, shown while editing.
  readonly externalChangeBannerVisible = signal(false);
  // Folder→.mdz packing state (issue #2). Modeled on mdzip.org/packager.html:
  // a path-only scan shows the options instantly; only files matching the
  // include-filters are read at build time.
  readonly packFolderDialogOpen = signal(false);
  readonly packFolderName = signal('');
  readonly packFileCount = signal(0);
  readonly packFilters = signal(MdzPackagerCore.DEFAULT_FILTERS.join('\n'));
  readonly packMode = signal<PackMode>('document');
  readonly packTitle = signal('');
  readonly packEntryPoint = signal('');
  readonly packAuthor = signal('');
  readonly packDescription = signal('');
  readonly packEntryOptions = signal<string[]>([]);
  private packAllPaths: string[] = [];
  private pendingPackSource: PackSource | null = null;
  // Folder read/pack progress overlay (null when idle).
  readonly packProgress = signal<{ phase: 'reading' | 'packing'; done: number; total: number; bytesDone: number; bytesTotal: number } | null>(null);
  private packStartMs = 0;
  // Estimated duration (ms) of the CPU-bound packing step. buildArchive exposes
  // no real progress, so we drive the packing bar from elapsed/this estimate.
  private packEstMs = 0;
  readonly packProgressPercent = computed(() => {
    const p = this.packProgress();
    if (!p || p.bytesTotal === 0) return 0;
    return Math.min(100, Math.round((p.bytesDone / p.bytesTotal) * 100));
  });
  readonly packProgressLabel = computed(() => {
    const p = this.packProgress();
    if (!p) return '';
    return p.phase === 'packing'
      ? `Packing… ${this.packProgressPercent()}%`
      : `Reading files… ${this.packProgressPercent()}%`;
  });
  readonly packProgressDetail = computed(() => {
    const p = this.packProgress();
    if (!p) return '';
    const eta = this.packEtaText();
    if (p.phase === 'packing') return `compressing • ${eta || 'estimating…'}`;
    return `${p.done}/${p.total} files${eta ? ` • ${eta}` : ''}`;
  });
  // New documents are created immediately with a default name (issue #15) —
  // naming/location is deferred to the first Save. Mode stays 'document';
  // nothing in the New flow selects project mode (Pack Folder does that).
  newArchiveMode: 'document' | 'project' = 'document';
  readonly aboutOpen = signal(false);
  readonly aboutTab = signal<'about' | 'libraries' | 'license' | 'debug'>('about');
  // Active tab of the manifest.json entry view (Settings form vs read-only JSON).
  readonly debugCopied = signal(false);
  // This window is for reading: Studio's help (Help > MDZip Studio Help, a
  // (?)) or a document (View > Reading View). Its document, page,
  // contents and strip.
  readonly reader = new ReaderWindow(this.hoverUrl, (page, anchor) => this.goToReaderPage(page, anchor));
  // Read-only, preview only, no menu, toolbar or status bar.
  readonly readerView = this.reader.active;

  // Print flow: setting printCapture mounts the hidden capture workspace; its
  // (assetsHydrated) hands the rendered preview to PrintService → main process.
  // Null means no print is in flight.
  readonly printCapture = signal<{ bytes: Uint8Array; fileName: string; title: string } | null>(null);
  // assetsHydrated fires once per preview render, so a re-render of the capture
  // workspace could re-enter the handler; this makes the capture one-shot.
  private printCaptureHandled = false;
  // Export as PDF: the print capture's PDF goes to a file, and this hears how
  // it went (null: an ordinary print, to the print preview).
  private pdfExportDone: ((result: ExportResult) => void) | null = null;
  private printCaptureTimer: ReturnType<typeof setTimeout> | null = null;
  // The print copy's pictures as they load, for the status bar's progress bar.
  readonly printProgress = signal<{ loaded: number; total: number } | null>(null);
  readonly mdDefaultPromptOpen = signal(false);
  // Help > System Integration... (studio#11).
  readonly systemIntegrationOpen = signal(false);
  // The tab System Integration opens on: Import & export from Import, Export
  // and the Word template notice; null for the last one looked at.
  readonly systemIntegrationTab = signal<SystemIntegrationTab | null>(null);

  openSystemIntegration(tab: SystemIntegrationTab | null): void {
    this.systemIntegrationTab.set(tab);
    this.systemIntegrationOpen.set(true);
  }
  readonly mdDefaultBusy = signal(false);
  private static readonly MD_DEFAULT_PROMPT_KEY = 'mdDefaultPromptSeen';
  readonly imageDestinationDialogOpen = signal(false);
  // Insert AGENTS.md / README.md (issue #12). Only a confirm-replace prompt is
  // needed — nothing to configure — so this mirrors convertDialogOpen's shape:
  // a visibility signal plus a pending-kind field set synchronously before it opens.
  readonly insertTemplateDialogOpen = signal(false);
  private pendingInsertTemplate: TemplateFileKind | null = null;
  // The signal, not pendingInsertTemplate, so the prompt names the file asked for.
  readonly insertTemplateDialogName = computed(() => TEMPLATE_FILES[this.pendingInsertTemplateKind() ?? 'agents'].path);
  readonly insertTemplateDialogTitle = computed(() =>
    this.pendingInsertTemplateKind() === 'word' ? 'Insert Word Template' : `Insert ${this.insertTemplateDialogName()}`);
  // The Word styles the document already has (the file its manifest names, or
  // styles/reference.docx), when Insert Word Template asks to replace them.
  private readonly existingWordStyles = signal<string | null>(null);
  private readonly pendingInsertTemplateKind = signal<TemplateFileKind | null>(null);
  readonly insertTemplateDialogMessage = computed(() => {
    if (this.pendingInsertTemplateKind() !== 'word') {
      return `${this.insertTemplateDialogName()} already exists in this document. Replace it with the built-in version?`;
    }
    const existing = this.existingWordStyles() ?? TEMPLATE_FILES.word.path;
    const kept = existing.toLowerCase() === TEMPLATE_FILES.word.path.toLowerCase() ? '' : ` (${existing} stays in the document.)`;
    return `This document already has Word styles: ${existing}. Replace them with Pandoc's own, in ${TEMPLATE_FILES.word.path}?${kept}`;
  });
  readonly wordTemplateNotice = signal<WordTemplateNotice | null>(null);
  // Insert AGENTS.md/README.md on a plain .md document routes through this same
  // "Convert to MDZip" prompt (set just before opening it) instead of a dead
  // disabled menu item or a separate prompt — see confirmConvertToMdz.
  private pendingInsertTemplateAfterConvert: TemplateFileKind | null = null;
  // Confirmation before converting a Markdown doc to .mdz (nav-button path).
  // A deliberate seam for a future options dialog (title, subfolder, mode…).
  readonly convertDialogOpen = signal(false);
  // Images from the web (studio#45). The Convert dialog's count and choice; the
  // offer after Save As/Pack/Import or File > Download Web Images…; progress;
  // the result. Opt-in: nothing is fetched until the user says so.
  readonly convertWebImageCount = signal(0);
  readonly convertDownloadWebImages = signal(true);
  readonly webImagesRecordSources = signal(true);
  readonly webImagesOffer = signal<{ count: number; badges: number } | null>(null);
  readonly webImagesProgress = signal<{ done: number; total: number } | null>(null);
  readonly webImagesResult = signal<{
    summary: string;
    added: number;
    failed: { url: string; short: string; reason: string }[];
    canUndo: boolean;
  } | null>(null);
  readonly imageCount = imageCount;
  private webImageRun: WebImageRun | null = null;
  private webImagesUndo: { bytes: Uint8Array; name: string; path?: string; dirty: boolean; navigation: boolean } | null = null;
  private convertFromMenuForWebImages = false;
  private convertWebImageScan = 0;
  readonly imageSubfolder = signal('images');
  // Available whenever any document is open, .md included: inserting into a
  // plain .md routes through the "Convert to MDZip" prompt first rather than
  // showing a disabled item (Electron's native Windows menu can't render a
  // visibly-disabled state — see menu.js — so a dead-end item there is worse
  // than one that offers the fix).
  readonly canInsertTemplateFile = computed(() => Boolean(this.currentArchive()));
  readonly canWriteLinkedMarkdownImage = computed(() =>
    Boolean(this.currentArchive()?.path && window.mdzipStudio?.writeMarkdownImage)
  );
  readonly isValidImageSubfolder = computed(() => {
    const name = this.imageSubfolder().trim();
    return Boolean(name)
      && name !== '.'
      && name !== '..'
      && !/[<>:"/\\|?*\x00-\x1f]/.test(name);
  });
  readonly firstPartyLibraries: LibraryInfo[] = FIRST_PARTY_LIBRARIES;
  readonly openSourceLibraries: LibraryInfo[] = OPEN_SOURCE_LIBRARIES;
  readonly appLicenseName = APP_LICENSE_NAME;
  readonly appLicenseText = APP_LICENSE_TEXT;
  readonly debugInfo = computed(() => {
    const bridge = window.mdzipStudio;
    const entries: Array<{ label: string; value: string }> = [
      { label: 'MDZip Studio', value: APP_VERSION },
      ...(this.installKind ? [{ label: 'Installation', value: this.installKind }] : []),
      { label: 'Shell', value: this.isDesktopShell() ? 'Electron (desktop)' : 'Browser' },
      ...this.firstPartyLibraries.map((lib) => ({ label: lib.name, value: lib.version })),
      { label: 'Angular', value: NG_VERSION.full },
    ];
    if (bridge?.versions) {
      entries.push(
        { label: 'Electron', value: bridge.versions.electron ?? 'unknown' },
        { label: 'Chromium', value: bridge.versions.chrome ?? 'unknown' },
        { label: 'Node.js', value: bridge.versions.node ?? 'unknown' },
        { label: 'V8', value: bridge.versions.v8 ?? 'unknown' },
      );
    }
    entries.push(
      { label: 'Platform', value: bridge?.platform ? `${bridge.platform}${bridge.arch ? ` (${bridge.arch})` : ''}` : navigator.platform || 'unknown' },
      { label: 'Language', value: navigator.language },
      { label: 'User agent', value: navigator.userAgent },
    );
    return entries;
  });
  readonly isLoading = signal(false);
  private workspaceLoadPending = false;
  private workspaceLoadTimeoutId: ReturnType<typeof setTimeout> | null = null;
  // What to do once the workspace has the document just opened (it parses the
  // bytes itself, after openDocumentBytes returns): an import switches to View.
  private afterWorkspaceLoad: (() => void) | null = null;
  private pendingConversionAction: MdzipConversionAction | null = null;
  private pendingConversionContext: MdzipConversionContext | null = null;
  // One-shot status held across the conversion's own re-render (see onWorkspaceChanged).
  private postConvertStatus: string | null = null;
  // Set when Studio itself changes the archive and reloads it (Insert
  // AGENTS.md/README.md, Convert to MDZip). The editor reports a freshly loaded
  // archive as clean, and an undo can bring it back to that load, so its dirty
  // flag alone would lose these unsaved changes (#28). Cleared on save, open
  // and close.
  private unsavedAfterReload = false;
  private readonly htmlTagHighlightAppliedEditors = new WeakSet<EditorView>();
  private pendingMarkdownImageDestination: 'same' | 'subfolder' | 'mdz' | null = null;
  private removeOpenDocumentRequestedListener: (() => void) | null = null;
  private removeDocumentChangedExternallyListener: (() => void) | null = null;
  private removeReaderUpdateListener: (() => void) | null = null;
  private removeWindowCloseRequestedListener: (() => void) | null = null;
  private removeDrawMermaidListener: (() => void) | null = null;
  private pendingElectronOpen: Promise<boolean> | null = null;
  private electronOpenRequestedWhilePending = false;

  readonly handleConversionRequested = (
    action: MdzipConversionAction,
    context: MdzipConversionContext
  ): boolean => {
    this.pendingConversionContext = context;
    if (action.kind === 'navigation') {
      // The nav button needs an archive. Show our own convert prompt (the future
      // home for title/subfolder/mode options) instead of the editor's built-in
      // dialog, which can't reach the document's loose image files.
      this.pendingConversionAction = null;
      this.openConvertDialog();
      return true;
    }
    if (this.mermaidFile()) {
      this.pendingConversionContext = null;
      this.statusMessage.set("Pictures can't be added to a Mermaid file");
      return true;
    }
    this.pendingConversionAction = action;
    this.pendingMarkdownImageDestination = null;
    this.imageSubfolder.set('images');
    this.imageDestinationDialogOpen.set(true);
    return true;
  };

  private readonly closeMenuOnDocumentClick = () => {
    this.openMenu.set(null);
  };

  // The editor's color scheme and page width, as last chosen in its toolbar
  // menus (saved in Studio's settings file; see electron/main.js). The color
  // scheme is Studio's own too (View > Appearance): the main process applies it
  // to the app, whose styles follow prefers-color-scheme, and tells every
  // window. The editor takes the initial one only when it's created (a new
  // value would recreate it), so it changes only while no document is open;
  // an open editor is told directly.
  private colorScheme: MdzipColorSchemePreference = window.mdzipStudio?.viewSettings?.colorScheme ?? 'system';
  readonly initialColorScheme = signal<MdzipColorSchemePreference>(this.colorScheme);
  readonly previewWidth = signal<MdzipPreviewWidthChoice>(window.mdzipStudio?.viewSettings?.previewWidth ?? 'default');
  // The document's own stylesheet: its manifest's "styles" (the one-file form
  // proposed in mdzip-spec#19), fitted to the preview and to print
  // (document-style.ts). View > Document Style turns it off.
  readonly documentStylesOn = signal(window.mdzipStudio?.viewSettings?.documentStyles !== false);
  readonly documentStyle = signal<{ path: string; preview: string; print: string } | null>(null);
  // It's for the document's pages, not a picture, the manifest or a file card.
  private readonly viewingMarkdown = signal(true);
  readonly documentStyleActive = computed(() => this.documentStylesOn() && !!this.documentStyle()?.preview && this.viewingMarkdown());
  private documentStyleKey = '';
  private documentStyleRun = 0;
  // The outline panel as last left: shown or not (the toolbar button), its
  // side (View > Outline on the Left) and the width it was dragged to. Read
  // when an editor is created (each document opened gets one), so it follows
  // every change; the component applies visibility and side live.
  // A help window opens with the outline on the left, whatever your setting is.
  readonly helpOutlineOptions = computed<MdzipOutlineViewOptions>(() => ({ ...this.outlineOptions(), visible: true, position: 'left' }));
  readonly outlineOptions = signal<MdzipOutlineViewOptions>((() => {
    const saved = window.mdzipStudio?.viewSettings;
    return {
      visible: saved?.outlineVisible ?? false,
      position: saved?.outlinePosition ?? 'right',
      ...(typeof saved?.outlineWidth === 'number' ? { width: saved.outlineWidth } : {}),
    };
  })());

  // The contents pane's Extract… (mdzip-editor#69): with this the editor's menu
  // says Extract… instead of Download, and Studio writes the files through a
  // Save dialog (one file) or a folder picker (see electron/main.js). Not set
  // outside Electron, where the editor offers browser downloads.
  // The link on the card of a file the preview can't show (a Word document).
  readonly fileCardHelp: MdzipFileCardHelp = {
    label: 'More about files in a document',
    run: () => this.ngZone.run(() => this.showStudioHelp('getting-started.md', 'other-kinds-of-files')),
  };
  // ── Open in <app> / Open With… (#29) ──
  // A file of this document opened in another app: a copy goes out (see
  // electron/lib/external-edit.js) and each save there comes back through
  // replaceAsset, which leaves the document unsaved, like any edit.
  // Archive path → the app (null when Open With… picked one), what the
  // document had when the file last went out or came back, when it last came
  // back, and whether the document was read-only (nothing comes back then).
  private readonly externalEdits = new Map<string, {
    app: string | null;
    synced: Uint8Array;
    updatedAt: Date | null;
    readOnly: boolean;
  }>();
  private externalEditToken = newEditToken();
  // Extension → the app that opens it ("Word"); null when there's none or
  // Studio can't tell (not Windows). Asked once each.
  private readonly appNames = new Map<string, string | null>();
  private readonly appNameAsks = new Map<string, Promise<string | null>>();
  // Goes up as app names arrive, for the template's labels (openInAppLabel).
  private readonly appNamesKnown = signal(0);
  private readonly removeExternalFileListener: (() => void) | null;

  // The app's name if known; undefined while it's being asked (the card's
  // label is drawn again when the answer comes).
  private appNameFor(path: string): string | null | undefined {
    const extension = extensionOf(path);
    if (!extension) return null;
    if (this.appNames.has(extension)) return this.appNames.get(extension);
    if (!window.mdzipStudio?.appForFile) return null;
    void this.askAppName(extension);
    return undefined;
  }

  private askAppName(extension: string): Promise<string | null> {
    const ask = window.mdzipStudio?.appForFile;
    if (!ask) return Promise.resolve(null);
    let asking = this.appNameAsks.get(extension);
    if (!asking) {
      asking = ask(extension)
        .then((result) => result?.name ?? null, () => null)
        .then((name) => {
          this.appNames.set(extension, name);
          this.appNamesKnown.update((count) => count + 1);
          this.workspaceEditor?.refreshFileActions();
          return name;
        });
      this.appNameAsks.set(extension, asking);
    }
    return asking;
  }

  // "Open in Word" for a file, as on its card; for the Word Template dialog.
  readonly canOpenInApp = (): boolean => !!window.mdzipStudio?.editExternally;
  openInAppLabel(path: string): string {
    this.appNamesKnown();
    const app = this.appNameFor(path);
    return app ? `Open in ${app}` : 'Open in Default App';
  }

  // Not Markdown or the manifest (Studio edits those), and not a program or
  // script: those run instead of opening (the main process refuses them too).
  private canOpenOutside(file: MdzipFileActionTarget): boolean {
    return !file.isMarkdown && !file.isManifest && !RUNNABLE_FILE.test(file.path);
  }

  readonly hostFileActions: readonly MdzipFileAction[] = window.mdzipStudio?.editExternally
    ? [
        {
          id: 'open-in-app',
          primary: true,
          label: (file) => {
            const app = this.appNameFor(file.path);
            return app ? `Open in ${app}` : 'Open in Default App';
          },
          appliesTo: (file) => this.canOpenOutside(file),
          description: (file) => {
            const app = this.appNameFor(file.path) ?? 'the app your system uses for it';
            return this.readerView()
              ? `Opens a copy in ${app}. This document is read-only, so changes made there stay in the copy.`
              : `Opens it in ${app}. Each time you save there, the change comes back here; save the document to keep it.`;
          },
          run: (file) => this.ngZone.run(() => this.editExternally(file.path, 'open')),
        },
        {
          id: 'open-with',
          label: 'Open With…',
          appliesTo: (file) => this.canOpenOutside(file)
            && (window.mdzipStudio?.platform === 'win32' || window.mdzipStudio?.platform === 'darwin'),
          description: 'Lets you pick the app to open it in. Saves there come back the same way.',
          run: (file) => this.ngZone.run(() => this.editExternally(file.path, 'open-with')),
        },
      ]
    : [];

  // A video beside the .mdz (`../reel.mp4` in the document): the player names
  // where it is, and once the reader clicks it (or at once, with View > Load
  // Videos Beside the Document), streams it from there.
  readonly resolveOutsideVideo = async (path: string): Promise<MdzipOutsideVideo | null> => {
    const bridge = window.mdzipStudio;
    if (!bridge?.findOutsideVideo || !bridge.allowOutsideVideo) return null;
    const found = await bridge.findOutsideVideo(path);
    if (!found.location) return null;
    return {
      location: found.location,
      trusted: found.trusted === true,
      load: async () => (await bridge.allowOutsideVideo!(path)).url ?? null,
    };
  };

  // A line on the file's card while it's open in another app.
  readonly fileNote = (file: MdzipFileActionTarget): string | null => {
    const entry = this.externalEdits.get(file.path);
    if (!entry) return null;
    const app = entry.app ?? 'another app';
    if (entry.readOnly) {
      return `Open in ${app} as a copy. This document is read-only, so changes made there don't come back.`;
    }
    if (entry.updatedAt) {
      const time = entry.updatedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      return `Open in ${app}. Brought back at ${time}; save the document to keep it.`;
    }
    return `Open in ${app}. Each time you save there, the change comes back here.`;
  };

  async editExternally(path: string, how: 'open' | 'open-with'): Promise<void> {
    const bridge = window.mdzipStudio;
    const editor = this.workspaceEditor;
    if (!bridge?.editExternally || !editor) return;
    const [file] = await editor.extractFiles([path], { includeFolders: false });
    if (!file) {
      this.statusMessage.set(`Could not open ${path}: it isn't in this document`);
      return;
    }
    const token = this.externalEditToken;
    const readOnly = this.readerView();
    let result: Awaited<ReturnType<NonNullable<ElectronBridge['editExternally']>>>;
    try {
      result = await bridge.editExternally({ token, path, bytes: file.bytes, watchChanges: !readOnly, how });
    } catch (error) {
      result = { error: error instanceof Error ? error.message : String(error) };
    }
    if (token !== this.externalEditToken) return;
    if (result?.error) {
      this.statusMessage.set(`Could not open ${path}: ${result.error}`);
      return;
    }
    if (result?.canceled) return;
    const extension = extensionOf(path);
    const app = how === 'open' && extension ? await this.askAppName(extension) : null;
    if (token !== this.externalEditToken) return;
    const previous = this.externalEdits.get(path);
    this.externalEdits.set(path, {
      app: app ?? (how === 'open' ? null : previous?.app ?? null),
      synced: file.bytes.slice(),
      updatedAt: previous?.updatedAt ?? null,
      readOnly,
    });
    const named = app ?? 'the app';
    this.statusMessage.set(readOnly
      ? `Opened a copy of ${path} in ${named}`
      : `Opened ${path} in ${named}. Saves there come back here`);
    editor.refreshFileActions();
  }

  // A save in the other app: put it in the document, unless the document's
  // own copy has changed since it went out and the user keeps that one.
  private async applyExternalChange(change: ExternalFileChange): Promise<void> {
    if (change.token !== this.externalEditToken) return;
    const entry = this.externalEdits.get(change.path);
    const editor = this.workspaceEditor;
    if (!entry || entry.readOnly || !editor) return;
    const app = entry.app ?? 'the other app';
    const bytes = new Uint8Array(change.bytes);
    const [current] = await editor.extractFiles([change.path], { includeFolders: false });
    if (!current) {
      this.statusMessage.set(`${change.path} is no longer in this document, so the change saved in ${app} wasn't brought back`);
      return;
    }
    if (sameBytes(current.bytes, bytes)) {
      entry.synced = bytes;
      return;
    }
    if (!sameBytes(current.bytes, entry.synced)) {
      const answer = await window.mdzipStudio?.confirmExternalReplace?.({ path: change.path, app });
      if (change.token !== this.externalEditToken) return;
      if (!answer?.replace) {
        // Kept: the next save there replaces it without asking again.
        entry.synced = current.bytes.slice();
        this.statusMessage.set(`Kept this document's ${change.path}`);
        return;
      }
    }
    if (!(await editor.replaceAsset(change.path, bytes))) {
      this.statusMessage.set(`Could not bring back ${change.path} from ${app}`);
      return;
    }
    entry.synced = bytes;
    entry.updatedAt = new Date();
    this.statusMessage.set(`Updated ${change.path} from ${app}. Save the document to keep it`);
    editor.refreshFileActions();
  }

  // Another document opened, or this one closed: files out in other apps
  // stop coming back (their copies are removed).
  private resetExternalEdits(): void {
    this.externalEditToken = newEditToken();
    const hadEdits = this.externalEdits.size > 0;
    this.externalEdits.clear();
    if (hadEdits) void window.mdzipStudio?.stopExternalEdits?.();
  }

  readonly handleExtractFiles = window.mdzipStudio?.extractFiles
    ? async (request: MdzipExtractRequest): Promise<void> => {
        try {
          const result = await window.mdzipStudio!.extractFiles!({ files: request.files, selection: request.selection });
          if (!result || result.canceled) return;
          const count = result.fileCount ?? request.files.length;
          // One file goes through a Save dialog; several (or a folder) into a folder.
          const folder = request.files.length > 1 || request.selection.folders.length > 0;
          const message = count === 1 && !folder
            ? `Extracted to ${result.targetPath}`
            : `Extracted ${count} file${count === 1 ? '' : 's'} to ${result.targetPath}`;
          this.ngZone.run(() => {
            this.lastExtract.set(result.targetPath ? { path: result.targetPath, folder, message } : null);
            this.statusMessage.set(message);
          });
        } catch (error) {
          this.statusMessage.set(error instanceof Error ? error.message : 'Could not extract the files');
        }
      }
    : undefined;

  private readonly handleLinkMouseOver = (e: MouseEvent) => {
    if (!this.isDesktopShell()) return;
    // The help strip's own link: the strip shows where links go, not itself.
    if ((e.target as Element).closest('.help-strip')) return;
    const href = (e.target as Element).closest('a')?.getAttribute('href');
    if (href) this.hoverUrl.set(this.linkWithinApp(href));
  };

  // A link to a section of this page that carries the app's own address (the
  // outline's: http://localhost:4200/#basic-syntax) as just its #section; the
  // app's address means nothing to someone reading. Any other link as it is.
  private linkWithinApp(href: string): string {
    try {
      const url = new URL(href, document.baseURI);
      const page = new URL(document.URL);
      if (url.hash && url.origin === page.origin && url.pathname === page.pathname && url.search === page.search) {
        return url.hash;
      }
    } catch {
      // Not a URL: as it is.
    }
    return href;
  }

  private readonly handleLinkMouseOut = (e: MouseEvent) => {
    if (!this.isDesktopShell()) return;
    if ((e.target as Element).closest('a')) this.hoverUrl.set(null);
  };

  private readonly handleNewArchiveCommand = () => this.newArchive();
  private readonly handleOpenArchiveCommand = () => this.openFilePicker();
  private readonly handleSaveArchiveCommand = () => void this.saveArchive();
  private readonly handleSaveArchiveAsCommand = () => void this.saveArchive(true);
  private readonly handleCloseArchiveCommand = () => this.closeDocument();
  private readonly handleExportDraftCommand = () => this.exportDraft();
  private readonly handleShowAboutCommand = () => this.showAbout();
  private readonly handleOpenReadingViewCommand = () => this.ngZone.run(() => void this.openReadingView());
  private readonly handleShowKnownIssuesCommand = () => void this.openHelpDocument('known-issues');
  private readonly handleRecentPreviewsCommand = (event: Event) =>
    this.ngZone.run(() => this.recentPreviewsOn.set((event as CustomEvent<boolean>).detail));
  private readonly handleShowChangelogCommand = () => void this.openHelpDocument('changelog');
  private readonly handleSetMdDefaultCommand = () => void this.promptMarkdownDefaultManually();
  private readonly handleShowSystemIntegrationCommand = () => this.openSystemIntegration(null);
  private readonly handleImportCommand = () => this.ngZone.run(() => void this.importDialog?.start());
  private readonly handleExportCommand = () => this.ngZone.run(() => void this.openExportDialog());
  // Main process: the help window already open was asked for another section.
  private readonly handleHelpAnchorCommand = (event: Event) => {
    const detail = (event as CustomEvent<{ page?: string | null; anchor?: string | null }>).detail;
    if (!this.readerView() || !detail) return;
    this.ngZone.run(() => this.reader.goTo(detail.page ?? null, detail.anchor ?? null));
  };
  private readonly handlePackFolderCommand = () => void this.packFolder();
  private readonly handleInsertAgentsCommand = () => this.insertAgentsGuide();
  private readonly handleInsertReadmeCommand = () => this.insertReadme();
  private readonly handleInsertWordTemplateCommand = () => this.ngZone.run(() => this.insertWordTemplate());
  private readonly handleDownloadWebImagesCommand = () => this.ngZone.run(() => void this.downloadWebImages());
  private readonly handleUnpackMdzCommand = () => void this.unpackMdzToFolder();
  private readonly handleShowInFolderCommand = () => void this.showInFileManager();
  private readonly handleCopyPathCommand = () => void this.runPathAction('copy-path');
  private readonly handleCopyFolderPathCommand = () => void this.runPathAction('copy-folder');
  private readonly handleReloadDocumentCommand = () => void this.reloadDocumentFromDisk();
  private readonly handleToggleLineNumbersCommand = () => this.toggleLineNumbers();
  private readonly handleOutlinePositionCommand = (event: Event) => {
    const position = (event as CustomEvent<unknown>).detail;
    if (position === 'left' || position === 'right') {
      this.outlineOptions.update((options) => ({ ...options, position }));
    }
  };
  private readonly handleColorSchemeCommand = (event: Event) => {
    const scheme = (event as CustomEvent<unknown>).detail;
    if (scheme !== 'light' && scheme !== 'dark' && scheme !== 'system') return;
    this.colorScheme = scheme;
    if (this.currentArchive()) this.workspaceEditor?.setColorScheme(scheme);
    else this.initialColorScheme.set(scheme);
  };
  private readonly handlePrintCommand = () => void this.printDocument();
  private readonly handleDocumentStylesCommand = (event: Event) => {
    const on = (event as CustomEvent<unknown>).detail;
    if (typeof on === 'boolean') this.documentStylesOn.set(on);
  };

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    // Cmd on macOS, Ctrl elsewhere.
    const modifier = this.isMac() ? e.metaKey : e.ctrlKey;
    // A help window has no menu or toolbar: New, Open, Save and Close don't apply.
    if (!modifier || this.readerView()) return;
    switch (e.key) {
      case 'n':
        e.preventDefault();
        this.newArchive();
        break;
      case 'o':
        e.preventDefault();
        void this.openFilePicker();
        break;
      case 's':
        e.preventDefault();
        void this.saveArchive(e.shiftKey);
        break;
      case 'w':
        e.preventDefault();
        this.closeDocument();
        break;
    }
  };

  constructor(
    private archiveService: ArchiveService,
    private printService: PrintService,
    private storageService: StorageService,
    private validationService: ValidationService,
    private ngZone: NgZone,
  ) {
    effect(() => {
      document.title = this.documentTitleDisplay() || 'MDZip Studio';
    });

    // The document's own stylesheet, in the page; it applies only while the
    // preview's panel has the studio-document-style class (documentStyleActive).
    effect(() => {
      const css = this.documentStyle()?.preview ?? '';
      let element = document.getElementById('studio-document-style');
      if (!css) {
        element?.remove();
        return;
      }
      if (!element) {
        element = document.createElement('style');
        element.id = 'studio-document-style';
        document.head.appendChild(element);
      }
      // A fixed-position element stays inside the document.
      element.textContent = `${PREVIEW_SCOPE} .preview-content { contain: layout; }\n${css}`;
    });

    // Keep the native menu's document-only items (Save, Save As, Close, Show in
    // File Manager) enabled only while a document is open.
    effect(() => {
      window.mdzipStudio?.setDocumentOpen?.(!!this.currentArchive());
    });

    // Files open in other apps belong to the document they came from.
    effect(() => {
      this.archiveService.opened();
      untracked(() => this.resetExternalEdits());
    });
    this.removeExternalFileListener = window.mdzipStudio?.onExternalFileChanged?.(
      (change) => this.ngZone.run(() => void this.applyExternalChange(change)),
    ) ?? null;

    window.addEventListener('mdzip-studio:new-archive', this.handleNewArchiveCommand);
    window.addEventListener('mdzip-studio:open-archive', this.handleOpenArchiveCommand);
    window.addEventListener('mdzip-studio:save-archive', this.handleSaveArchiveCommand);
    window.addEventListener('mdzip-studio:save-archive-as', this.handleSaveArchiveAsCommand);
    window.addEventListener('mdzip-studio:close-archive', this.handleCloseArchiveCommand);
    window.addEventListener('mdzip-studio:export-draft', this.handleExportDraftCommand);
    window.addEventListener('mdzip-studio:show-about', this.handleShowAboutCommand);
    window.addEventListener('dragover', this.handleWindowDragOver);
    window.addEventListener('drop', this.handleWindowDrop);
    window.addEventListener('mdzip-studio:show-known-issues', this.handleShowKnownIssuesCommand);
    window.addEventListener('mdzip-studio:show-changelog', this.handleShowChangelogCommand);
    window.addEventListener('mdzip-studio:set-md-default', this.handleSetMdDefaultCommand);
    window.addEventListener('mdzip-studio:show-system-integration', this.handleShowSystemIntegrationCommand);
    window.addEventListener('mdzip-studio:import-document', this.handleImportCommand);
    window.addEventListener('mdzip-studio:export-document', this.handleExportCommand);
    window.addEventListener('mdzip-studio:help-anchor', this.handleHelpAnchorCommand);
    window.addEventListener('mdzip-studio:pack-folder', this.handlePackFolderCommand);
    window.addEventListener('mdzip-studio:insert-agents', this.handleInsertAgentsCommand);
    window.addEventListener('mdzip-studio:insert-readme', this.handleInsertReadmeCommand);
    window.addEventListener('mdzip-studio:insert-word-template', this.handleInsertWordTemplateCommand);
    window.addEventListener('mdzip-studio:download-web-images', this.handleDownloadWebImagesCommand);
    window.addEventListener('mdzip-studio:unpack-mdz', this.handleUnpackMdzCommand);
    window.addEventListener('mdzip-studio:show-in-folder', this.handleShowInFolderCommand);
    window.addEventListener('mdzip-studio:copy-path', this.handleCopyPathCommand);
    window.addEventListener('mdzip-studio:copy-folder-path', this.handleCopyFolderPathCommand);
    window.addEventListener('mdzip-studio:reload-document', this.handleReloadDocumentCommand);
    window.addEventListener('mdzip-studio:toggle-line-numbers', this.handleToggleLineNumbersCommand);
    window.addEventListener('mdzip-studio:outline-position', this.handleOutlinePositionCommand);
    window.addEventListener('mdzip-studio:color-scheme', this.handleColorSchemeCommand);
    window.addEventListener('mdzip-studio:document-styles', this.handleDocumentStylesCommand);
    window.addEventListener('mdzip-studio:remote-images', this.handleRemoteImagesCommand);
    window.addEventListener('mdzip-studio:recent-previews', this.handleRecentPreviewsCommand);
    window.addEventListener('mdzip-studio:print', this.handlePrintCommand);
    window.addEventListener('mdzip-studio:open-reading-view', this.handleOpenReadingViewCommand);
    document.addEventListener('keydown', this.handleKeyDown);
    document.addEventListener('click', this.closeMenuOnDocumentClick);
    document.addEventListener('mouseover', this.handleLinkMouseOver);
    document.addEventListener('mouseout', this.handleLinkMouseOut);
    this.removeOpenDocumentRequestedListener = window.mdzipStudio?.onOpenDocumentRequested?.(
      () => this.ngZone.run(() => {
        if (this.pendingElectronOpen) {
          this.electronOpenRequestedWhilePending = true;
        } else {
          void this.requestPendingElectronDocumentOpen();
        }
      })
    ) ?? null;
    // A window opened for a specific purpose (Open Document from a window that
    // already has one, or a Jump List "New ... Document" task) starts with no
    // document, so there's nothing to guard against losing.
    void window.mdzipStudio?.takeStartupAction?.().then((action) => {
      if (action?.kind === 'open-dialog') {
        this.ngZone.run(() => this.launchFilePicker());
      } else if (action?.kind === 'new-document') {
        this.ngZone.run(() => void this.createNewDocument(action.format));
      } else if (action?.kind === 'help') {
        this.ngZone.run(() => {
          const drawn = this.nextPreviewRendered();
          this.readingWindowDrawn(this.showHelpInThisWindow(action.doc, action.page, action.anchor), drawn);
        });
      } else if (action?.kind === 'reader') {
        this.ngZone.run(() => {
          const drawn = this.nextPreviewRendered();
          this.readingWindowDrawn(this.showReaderInThisWindow(action), drawn);
        });
      } else if (action?.kind === 'imported') {
        this.ngZone.run(() => void this.openImported(action));
      }
    });
    this.removeReaderUpdateListener = window.mdzipStudio?.onReaderUpdate?.(
      (snapshot) => this.ngZone.run(() => void this.showReaderInThisWindow(snapshot)),
    ) ?? null;
    this.removeDocumentChangedExternallyListener = window.mdzipStudio?.onDocumentChangedExternally?.(
      (data) => this.ngZone.run(() => {
        // Guard against a notification arriving for a document this window
        // has since closed or replaced.
        if (this.currentArchive()?.path === data.filePath) {
          this.externalChangeBannerVisible.set(true);
        }
      })
    ) ?? null;
    // Export's diagrams, drawn with the preview's Mermaid.
    this.removeDrawMermaidListener = window.mdzipStudio?.onDrawMermaid?.(
      (sources, done, fail) => {
        drawMermaidPictures(sources, { load: loadStudioMermaid }).then(done, (error) => fail(String(error?.message ?? error)));
      }
    ) ?? null;
    this.removeWindowCloseRequestedListener = window.mdzipStudio?.onWindowCloseRequested?.(
      (requestId) => this.ngZone.run(() => {
        const respond = window.mdzipStudio?.respondWindowClose;
        this.confirmDiscardIfUnsaved(
          () => respond?.(requestId, true),
          () => respond?.(requestId, false),
        );
      })
    ) ?? null;
    if (window.mdzipStudio?.takePendingOpenDocument) {
      // Electron may have launched us with a file (double-click / "Open with").
      // Open it if one is pending; otherwise leave the workspace empty so the
      // welcome screen shows (no archive open) instead of a blank new document.
      this.isLoading.set(true);
      void this.requestPendingElectronDocumentOpen().then((opened) => {
        if (!opened) this.isLoading.set(false);
      });
    }

    void this.maybePromptMarkdownDefault();

    // Seed the taskbar Jump List with the recents we loaded from storage.
    window.mdzipStudio?.setRecentFiles?.(this.startFiles(), this.pinnedFiles().length);
  }

  ngOnDestroy(): void {
    this.removeExternalFileListener?.();
    window.removeEventListener('mdzip-studio:new-archive', this.handleNewArchiveCommand);
    window.removeEventListener('mdzip-studio:open-archive', this.handleOpenArchiveCommand);
    window.removeEventListener('mdzip-studio:save-archive', this.handleSaveArchiveCommand);
    window.removeEventListener('mdzip-studio:save-archive-as', this.handleSaveArchiveAsCommand);
    window.removeEventListener('mdzip-studio:close-archive', this.handleCloseArchiveCommand);
    window.removeEventListener('mdzip-studio:export-draft', this.handleExportDraftCommand);
    window.removeEventListener('mdzip-studio:show-about', this.handleShowAboutCommand);
    window.removeEventListener('dragover', this.handleWindowDragOver);
    window.removeEventListener('drop', this.handleWindowDrop);
    window.removeEventListener('mdzip-studio:show-known-issues', this.handleShowKnownIssuesCommand);
    window.removeEventListener('mdzip-studio:show-changelog', this.handleShowChangelogCommand);
    window.removeEventListener('mdzip-studio:set-md-default', this.handleSetMdDefaultCommand);
    window.removeEventListener('mdzip-studio:show-system-integration', this.handleShowSystemIntegrationCommand);
    window.removeEventListener('mdzip-studio:import-document', this.handleImportCommand);
    window.removeEventListener('mdzip-studio:export-document', this.handleExportCommand);
    window.removeEventListener('mdzip-studio:help-anchor', this.handleHelpAnchorCommand);
    window.removeEventListener('mdzip-studio:pack-folder', this.handlePackFolderCommand);
    window.removeEventListener('mdzip-studio:insert-agents', this.handleInsertAgentsCommand);
    window.removeEventListener('mdzip-studio:insert-readme', this.handleInsertReadmeCommand);
    window.removeEventListener('mdzip-studio:insert-word-template', this.handleInsertWordTemplateCommand);
    window.removeEventListener('mdzip-studio:download-web-images', this.handleDownloadWebImagesCommand);
    window.removeEventListener('mdzip-studio:unpack-mdz', this.handleUnpackMdzCommand);
    window.removeEventListener('mdzip-studio:show-in-folder', this.handleShowInFolderCommand);
    window.removeEventListener('mdzip-studio:copy-path', this.handleCopyPathCommand);
    window.removeEventListener('mdzip-studio:copy-folder-path', this.handleCopyFolderPathCommand);
    window.removeEventListener('mdzip-studio:reload-document', this.handleReloadDocumentCommand);
    window.removeEventListener('mdzip-studio:toggle-line-numbers', this.handleToggleLineNumbersCommand);
    window.removeEventListener('mdzip-studio:outline-position', this.handleOutlinePositionCommand);
    window.removeEventListener('mdzip-studio:color-scheme', this.handleColorSchemeCommand);
    window.removeEventListener('mdzip-studio:document-styles', this.handleDocumentStylesCommand);
    window.removeEventListener('mdzip-studio:remote-images', this.handleRemoteImagesCommand);
    window.removeEventListener('mdzip-studio:recent-previews', this.handleRecentPreviewsCommand);
    window.removeEventListener('mdzip-studio:print', this.handlePrintCommand);
    window.removeEventListener('mdzip-studio:open-reading-view', this.handleOpenReadingViewCommand);
    this.removeReaderUpdateListener?.();
    document.removeEventListener('keydown', this.handleKeyDown);
    document.removeEventListener('click', this.closeMenuOnDocumentClick);
    document.removeEventListener('mouseover', this.handleLinkMouseOver);
    document.removeEventListener('mouseout', this.handleLinkMouseOut);
    this.removeOpenDocumentRequestedListener?.();
    this.removeDocumentChangedExternallyListener?.();
    this.removeWindowCloseRequestedListener?.();
    this.removeDrawMermaidListener?.();
    if (this.workspaceLoadTimeoutId !== null) clearTimeout(this.workspaceLoadTimeoutId);
    if (this.printCaptureTimer !== null) clearTimeout(this.printCaptureTimer);
  }

  toggleMenu(id: string): void {
    this.openMenu.set(this.openMenu() === id ? null : id);
  }

  hoverMenu(id: string): void {
    if (this.openMenu() !== null) {
      this.openMenu.set(id);
    }
  }

  closeMenu(): void {
    this.openMenu.set(null);
  }

  toggleLineNumbers(): void {
    this.showLineNumbers.update((visible) => !visible);
  }

  showAbout(): void {
    this.aboutTab.set('about');
    this.debugCopied.set(false);
    this.aboutOpen.set(true);
  }

  // Opens a help document, at `page` of Studio's help and `anchor` (a heading
  // id) when given: in a help window of its own in the desktop app (the one
  // already open for it, brought forward), else in the help dialog.
  async openHelpDocument(kind: HelpDocumentKind, anchor: string | null = null, page: string | null = null): Promise<void> {
    if (window.mdzipStudio?.openHelpInNewWindow) {
      window.mdzipStudio.openHelpInNewWindow(kind, page, anchor);
      return;
    }
    await this.helpDialog?.open(kind, anchor, page);
  }

  // Studio's help at `page` and `anchor` (Help > MDZip Studio Help, a (?)).
  showStudioHelp(page: string | null = null, anchor: string | null = null): void {
    void this.openHelpDocument('studio-help', anchor, page);
  }

  // Privacy Policy in About: its page of Studio's help, which needs no website.
  showPrivacyPolicy(): void {
    this.showStudioHelp(PRIVACY_PAGE);
  }

  // A (?) in System Integration: its section of the System Integration page.
  showSystemIntegrationHelp(anchor: string | null): void {
    this.showStudioHelp('system-integration.md', anchor);
  }

  // A window opened for help: the document fills it, read-only, kept out of
  // Recent Files, at `page` and `anchor`.
  private async showHelpInThisWindow(kind: HelpDocumentKind, page: string | null, anchor: string | null): Promise<void> {
    const doc = HELP_DOCUMENTS[kind];
    const loaded = await loadHelpDocument(kind);
    // Studio's help pages, or a single document's sections (Known Issues, the
    // Change Log), named as the help names it.
    const contents = await (doc.pages
      ? readHelpContents(loaded.bytes)
      : readDocumentContents(loaded.bytes, doc.fileName, { titles: { [doc.fileName]: doc.title } })
    ).catch(() => []);
    this.reader.show(helpReaderSource(kind, loaded.status), contents, doc.pages ? page : null, anchor);
    this.readerCopy = { bytes: loaded.bytes, fileName: doc.fileName };
    await this.openDocumentBytes(loaded.bytes, doc.fileName, undefined, true, false, !!doc.pages, true);
    this.reader.showLoaded();
  }

  // View > Reading View: the document as it is now, unsaved edits
  // included, in this window's reader window (asking again updates it).
  async openReadingView(): Promise<void> {
    const archive = this.currentArchive();
    if (!archive || this.readerView() || !window.mdzipStudio?.openReaderWindow) return;
    // Same flush as Save and Print, so unsaved typing shows.
    const flushed = await this.flushWorkspaceEdits();
    const bytes = this.latestWorkspaceBytes() ?? this.workspaceBytes();
    if (!bytes) return;
    window.mdzipStudio.openReaderWindow({
      bytes,
      fileName: this.mermaidFile() ? `${this.toSafeFilename(archive.name)}.${this.mermaidFile()}` : this.workspaceFileName(),
      title: flushed?.state.displayTitle || archive.name || 'Document',
    });
  }

  // A reader window: the document from its editing window, read-only, kept
  // out of Recent Files. Updated, it stays on the page you were reading.
  private async showReaderInThisWindow(snapshot: ReaderSnapshot): Promise<void> {
    const bytes = new Uint8Array(snapshot.bytes);
    const contents = await readDocumentContents(bytes, snapshot.fileName).catch(() => []);
    const current = this.readerView() ? this.reader.page() : null;
    const page = current && contents.some((candidate) => candidate.file === current) ? current : null;
    this.reader.show({
      label: snapshot.title,
      title: snapshot.title,
      status: '',
      windowTitle: () => `${snapshot.title} (Reading View)`,
    }, contents, page, null);
    await this.openDocumentBytes(bytes, snapshot.fileName, snapshot.filePath ?? undefined, true, false, /\.mdz$/i.test(snapshot.fileName), true);
    this.readerCopy = { bytes, fileName: snapshot.fileName };
    this.reader.showLoaded();
  }

  // A new help or reader window, hidden until now: show it once the editor has
  // drawn the document's preview (`drawn`, from nextPreviewRendered() taken
  // before loading began), then two frames for the paint. Shown anyway after
  // 2.5 seconds, or at once if loading failed.
  private readingWindowDrawn(loading: Promise<void>, drawn: Promise<void>): void {
    const reveal = () => requestAnimationFrame(() => requestAnimationFrame(() => window.mdzipStudio?.readingWindowReady?.()));
    loading
      .then(() => Promise.race([drawn, new Promise<void>((resolve) => setTimeout(resolve, 2500))]))
      .catch(() => undefined)
      .finally(reveal);
  }

  // Resolves the next time the editor finishes drawing its preview.
  private nextPreviewRendered(): Promise<void> {
    return new Promise((resolve) => this.previewRenderedWaiters.push(resolve));
  }
  private previewRenderedWaiters: Array<() => void> = [];

  // File > Import...: the converted .mdz, open and unsaved (Save asks where
  // to keep it), named after the file it came from.
  async openImported(imported: ImportedDocument): Promise<void> {
    this.isLoading.set(true);
    await this.yieldForPaint();
    let bytes: Uint8Array = new Uint8Array(imported.bytes);
    // A Word document's options: its styles and/or the file itself.
    const added: string[] = [];
    // For the conversion notes: [path, what it is], and what wasn't added.
    const files: [string, string][] = [];
    const skipped: string[] = [];
    if (imported.original) {
      try {
        const result = await addImportedWordFiles(bytes, imported.original);
        bytes = result.bytes;
        if (result.styles) added.push(`its Word styles (${result.styles})`);
        if (result.stylesheet) added.push(`its look (${result.stylesheet})`);
        if (result.original) added.push(`the original (${result.original})`);
        if (result.stylesSkipped) added.push("not its Word styles (it couldn't be read as a Word document)");
        if (result.styles) files.push([result.styles, 'a Word template with its styles, page setup, headers and footers, which Export… as Word uses']);
        if (result.stylesheet) files.push([result.stylesheet, 'its fonts, colors and spacing as the document\'s stylesheet']);
        if (result.original) files.push([result.original, 'the original file, unchanged']);
        if (result.stylesSkipped) skipped.push("its Word styles: it couldn't be read as a Word document");
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'could not add them';
        added.push(`not its styles or the original (${reason})`);
        skipped.push(`its styles or the original: ${reason}`);
      }
    }
    if (imported.notes) {
      try {
        bytes = await addConversionNotes(bytes, {
          info: imported.notes, studioVersion: APP_VERSION, added: files, skipped, warnings: imported.warnings ?? [],
        });
      } catch {
        // The document matters more than its notes: open it without them.
      }
    }
    // An imported document opens in View with the outline on the left, to
    // read through what came across. Saved, as if chosen with the outline
    // button, so View > Outline on the Left and new windows agree.
    this.outlineOptions.update((options) => ({ ...options, visible: true, position: 'left' }));
    window.mdzipStudio?.setViewSetting?.('outlineVisible', true);
    window.mdzipStudio?.setViewSetting?.('outlinePosition', 'left');
    await this.openDocumentBytes(bytes, imported.fileName, undefined, false, false, false, false,
      () => void this.workspaceEditor?.setLayout('preview'));
    const warnings = imported.warnings?.length ?? 0;
    this.statusMessage.set(`Imported ${imported.fileName} (unsaved)`
      + (added.length ? ` with ${added.join(' and ')}` : '')
      + (warnings ? `, ${warnings} warning${warnings === 1 ? '' : 's'}` : ''));
    void this.offerWebImages(bytes, true);
  }

  // File > Export...: the dialog, for the document open here and the page
  // being viewed (when it's another of an .mdz's documents than its entry point).
  async openExportDialog(): Promise<void> {
    const archive = this.currentArchive();
    if (!archive || this.readerView()) return;
    const flushed = await this.flushWorkspaceEdits();
    const viewing = flushed?.state.currentPath ?? null;
    const entryPoint = archive.manifest?.entryPoint ?? 'index.md';
    const document = viewing && /\.(?:md|markdown)$/i.test(viewing) && viewing !== entryPoint ? viewing : null;
    void this.exportDialog?.open(
      this.workspaceFileName(),
      this.sourceFormat() === 'mdz' ? 'mdz' : 'markdown',
      archive.mode === 'project' ? 'project' : 'document',
      document,
    );
  }

  // The Export dialog's Export...: the document as it is now, unsaved edits
  // included (the same flush as Save and Print). PDF goes through Print's
  // rendering, the rest to Pandoc.
  readonly runExport = async (choice: ExportChoice): Promise<ExportResult> => {
    if (choice.format === 'pdf') {
      if (this.printCapture() || this.pdfExportDone) return { error: true, message: 'Studio is already printing; try again in a moment.' };
      const done = new Promise<ExportResult>((resolve) => (this.pdfExportDone = resolve));
      await this.startPrintCapture('Making the PDF…');
      return done;
    }
    const exportRun = window.mdzipStudio?.exportRun;
    if (!exportRun) return { error: true, message: 'Export is available in the desktop app.' };
    await this.flushWorkspaceEdits();
    let bytes = this.latestWorkspaceBytes() ?? this.workspaceBytes();
    if (bytes && this.mermaidFile()) bytes = new TextEncoder().encode(this.asMarkdown(new TextDecoder().decode(bytes)));
    if (!bytes) return { error: true, message: 'The document has no content.' };
    const result = await exportRun({
      format: choice.format,
      bytes,
      fileName: this.workspaceFileName(),
      sourceFormat: this.sourceFormat() === 'mdz' ? 'mdz' : 'markdown',
      combine: choice.combine,
      document: choice.document,
    });
    if (!result.error && !result.canceled) this.statusMessage.set(`Exported ${result.filePath}`);
    return result;
  };

  private finishPdfExport(result: ExportResult): void {
    const done = this.pdfExportDone;
    this.pdfExportDone = null;
    done?.(result);
  }

  canSaveReaderCopy(): boolean {
    return !!window.mdzipStudio?.saveCopy;
  }

  // A reading window's Save a Copy (in the strip's dropdown): the document it
  // shows, written where you choose. The window stays as it is.
  async saveReaderCopy(): Promise<void> {
    const copy = this.readerCopy;
    if (!copy || !window.mdzipStudio?.saveCopy) return;
    try {
      await window.mdzipStudio.saveCopy(copy);
    } catch (error) {
      // No status bar here: the strip says so.
      const reason = error instanceof Error ? error.message : 'unknown error';
      this.reader.source.update((source) => source && { ...source, status: `Could not save a copy: ${reason}` });
    }
  }

  // In a reading window: show `page` at `anchor`.
  private goToReaderPage(page: string | null, anchor: string | null): void {
    setTimeout(() => {
      if (page) void this.workspaceEditor?.openPath(page, anchor ? { anchor } : undefined);
      else if (anchor) void this.workspaceEditor?.scrollToAnchor(anchor);
    }, 0);
  }

  // First run only: offer to become the default .md editor when we aren't
  // already. Runs at most once automatically (tracked in storage) so we never
  // nag; the Help menu re-triggers it on demand afterwards.
  private async maybePromptMarkdownDefault(): Promise<void> {
    const bridge = window.mdzipStudio;
    if (!bridge?.getMarkdownDefaultStatus) return;
    if (this.storageService.getItem<boolean>(AppComponent.MD_DEFAULT_PROMPT_KEY, false)) return;
    try {
      const status = await bridge.getMarkdownDefaultStatus();
      if (!status.supported || status.isDefault) return;
      this.mdDefaultPromptOpen.set(true);
    } catch {
      // Best-effort: never block startup on the association check.
    }
  }

  // Help menu entry: open the prompt on demand, regardless of the first-run flag.
  private async promptMarkdownDefaultManually(): Promise<void> {
    const bridge = window.mdzipStudio;
    if (!bridge?.promptMarkdownDefault) return;
    try {
      const status = await bridge.getMarkdownDefaultStatus?.();
      if (status?.isDefault) {
        this.statusMessage.set('MDZip Studio is already the default for .md files');
        return;
      }
    } catch {
      // Ignore status failures and just offer the dialog.
    }
    this.mdDefaultPromptOpen.set(true);
  }

  async setMarkdownDefault(): Promise<void> {
    const bridge = window.mdzipStudio;
    this.storageService.setItem(AppComponent.MD_DEFAULT_PROMPT_KEY, true);
    if (!bridge?.promptMarkdownDefault) {
      this.mdDefaultPromptOpen.set(false);
      return;
    }
    this.mdDefaultBusy.set(true);
    try {
      const status = await bridge.promptMarkdownDefault();
      this.statusMessage.set(
        status.isDefault
          ? 'MDZip Studio is now the default for .md files'
          : status.openedSettings
            ? 'In Settings, click each Markdown file type (.md, .markdown and so on) and choose MDZip Studio'
            : 'You can set the default anytime from Help'
      );
    } catch {
      this.statusMessage.set('Could not open the Windows default-app dialog');
    } finally {
      this.mdDefaultBusy.set(false);
      this.mdDefaultPromptOpen.set(false);
    }
  }

  dismissMarkdownDefaultPrompt(): void {
    this.storageService.setItem(AppComponent.MD_DEFAULT_PROMPT_KEY, true);
    this.mdDefaultPromptOpen.set(false);
  }

  async copyDebugInfo(): Promise<void> {
    const text = this.debugInfo()
      .map((entry) => `${entry.label}: ${entry.value}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      this.debugCopied.set(true);
      setTimeout(() => this.debugCopied.set(false), 2000);
    } catch {
      this.statusMessage.set('Could not copy to clipboard');
    }
  }

  newArchive(format: 'markdown' | 'mdz' = 'markdown'): void {
    this.confirmDiscardIfUnsaved(() => {
      void this.createNewDocument(format);
    });
  }

  // Default name for a new document, by output format (and .mdz mode). A plain
  // .md is a single document; an .mdz is a bundle/archive — and, in future,
  // project mode would seed "My Project".
  private defaultArchiveName(format: 'markdown' | 'mdz', mode: 'document' | 'project' = this.newArchiveMode): string {
    if (format === 'mdz') return mode === 'project' ? 'My Project' : 'My Document';
    return 'Untitled';
  }

  // Turn a file stem into a friendly title: `my-trip-notes` → `My Trip Notes`.
  // Splits on -/_/space, capitalises the first letter of each word, and leaves
  // the rest of each word alone (so `my-API-client` → `My API Client`).
  private titleFromFileName(stem: string): string {
    return stem
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
      .join(' ');
  }

  // Names for which a blank file should stay blank on open (issue #18): Studio's
  // own New-document defaults, plus the common repo meta files nobody wants a
  // `# Readme` heading on.
  private static readonly HEADING_SKIP_STEMS = new Set([
    'untitled', 'my document', 'my project',
    'readme', 'agents', 'changelog', 'license', 'licence', 'contributing', 'index',
  ]);

  // When opening a file that has a real, user-chosen name but no content yet,
  // seed a top-level heading from the file name so the user isn't staring at a
  // blank page (issue #18). Skips Studio's default names and repo meta files.
  private headingForEmptyFile(stem: string, content: string): string | null {
    if (content.trim() !== '') return null;
    if (AppComponent.HEADING_SKIP_STEMS.has(stem.trim().toLowerCase())) return null;
    const title = this.titleFromFileName(stem);
    return title ? `# ${title}\n` : null;
  }

  // The .mdz counterpart of #18 (issue #19): opening a document-mode archive
  // whose entry-point document is still empty seeds a heading from the archive's
  // file name. Unlike the .md path this has to rewrite the entry inside the zip,
  // so it returns fresh archive bytes — or null to leave the archive untouched.
  private async seedHeadingIntoEmptyMdz(
    bytes: Uint8Array,
    name: string,
    archive: MDZipArchive,
  ): Promise<Uint8Array | null> {
    if (archive.mode !== 'document') return null;
    const entryPoint = archive.manifest.entryPoint;
    if (!entryPoint) return null;
    const mdz = await MdzArchiveCore.open(bytes);
    if (!mdz.hasEntry(entryPoint)) return null;
    const seededHeading = this.headingForEmptyFile(
      name.replace(/\.mdz$/i, ''),
      await mdz.readText(entryPoint),
    );
    if (!seededHeading) return null;
    const result = await MdzArchiveCore.updateFiles(
      bytes,
      [{ path: entryPoint, content: seededHeading }],
      [],
    );
    return new Uint8Array(await result.blob.arrayBuffer());
  }

  // Whether the open document exists on disk (so it can be revealed / saved in place).
  readonly hasFileOnDisk = computed(() => !!this.currentArchive()?.path);

  // Whether Save has something to write: either unsaved edits, or (on desktop) a
  // document that only lives in memory and has never been written to disk —
  // e.g. a new document, a packed folder, or a .md just converted to .mdz. The
  // editor's dirty flag covers edits but not these "never saved" cases, so the
  // Save button keys off this instead of dirty alone. (In the browser shell
  // there is no on-disk path, so we fall back to dirty.)
  // A help window's page has no file on disk, but there's nothing of yours to save.
  readonly needsSave = computed(() => !this.readerView() && (
    this.isDirty()
    || this.headingAutoInserted()
    || (this.isDesktopShell() && !!this.currentArchive() && !this.hasFileOnDisk() && !this.untouchedSample())
  ));
  // The open document is the welcome's sample: until you change it (isDirty),
  // there's nothing of yours to save.
  private readonly untouchedSample = signal(false);

  // The status bar's links after Extract…. Each says what happened, so a
  // click is never silent (the links go once the message changes).
  async openExtracted(): Promise<void> {
    const extracted = this.lastExtract();
    const open = window.mdzipStudio?.openExtracted;
    if (!extracted || !open) {
      this.statusMessage.set('Could not open it: this window has nothing extracted to open');
      return;
    }
    try {
      const result = await open();
      this.statusMessage.set(result?.error
        ? `Could not open ${extracted.path}: ${result.error}`
        : `Opened ${extracted.path}`);
    } catch (error) {
      this.statusMessage.set(`Could not open ${extracted.path}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async showExtracted(): Promise<void> {
    const extracted = this.lastExtract();
    const reveal = window.mdzipStudio?.showInFolder;
    if (!extracted || !reveal) return;
    try {
      const result = await reveal(extracted.path);
      this.statusMessage.set(!result?.error
        ? `Showed ${extracted.path} in its folder`
        : result.error === 'not-found' ? `${extracted.path} is no longer there` : 'Could not open the file manager');
    } catch (error) {
      this.statusMessage.set(`Could not show it: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async showInFileManager(): Promise<void> {
    this.closeMenu();
    const filePath = this.currentArchive()?.path;
    const reveal = window.mdzipStudio?.showInFolder;
    if (!filePath || !reveal) {
      this.statusMessage.set('Save the document first to show it in your file manager');
      return;
    }
    const result = await reveal(filePath);
    if (result?.error) {
      this.statusMessage.set(result.error === 'not-found'
        ? 'File not found on disk — save it again'
        : 'Could not open the file manager');
    }
  }

  async runPathAction(action: 'copy-path' | 'copy-folder'): Promise<void> {
    this.closeMenu();
    const filePath = this.currentArchive()?.path;
    const run = window.mdzipStudio?.pathAction;
    if (!filePath || !run) {
      this.statusMessage.set('Save the document first to use its file location');
      return;
    }
    const result = await run(filePath, action);
    if (result?.error) {
      this.statusMessage.set(result.error === 'not-found'
        ? 'File not found on disk — save it again'
        : 'Could not complete that action');
    } else {
      this.statusMessage.set(`Copied ${result?.text ?? 'path'}`);
    }
  }

  closeDocument(): void {
    if (!this.currentArchive()) return;
    this.confirmDiscardIfUnsaved(() => this.discardAndCloseDocument());
  }

  private discardAndCloseDocument(): void {
    this.archiveService.closeArchive();
    this.initialColorScheme.set(this.colorScheme);
    this.selectedDocumentId.set(null);
    this.validationIssues.set([]);
    this.saveValidationState.set('unchecked');
    this.latestWorkspaceBytes.set(null);
    this.latestWorkspaceSnapshot.set(null);
    this.documentStats.set(null);
    this.headingAutoInserted.set(false);
    this.untouchedSample.set(false);
    // The editor is torn down with the document, so it won't emit dirtyChanged;
    // clear the flag here.
    this.markClean();
    this.sourceFormat.set('markdown');
    this.mermaidExtension.set(null);
    this.workspaceBytes.set(new TextEncoder().encode(''));
    this.currentMarkdownPath = null;
    this.clearMdAssetCaches();
    this.readOnly.set(false);

    this.readerView.set(false);
    this.externalChangeBannerVisible.set(false);
    this.statusMessage.set('Closed document');
  }

  // Unsaved-changes guard. Runs `proceed` immediately when there are no unsaved
  // edits; otherwise stashes it and opens the confirmation dialog, which runs it
  // after the user saves or explicitly discards.
  private confirmDiscardIfUnsaved(proceed: () => void, onCancel?: () => void): void {
    // needsSave (not just isDirty) so a converted/packed/new document that has
    // never been written to disk also prompts — those aren't "dirty" but would
    // be lost on close/new/open.
    if (!this.needsSave()) {
      proceed();
      return;
    }
    this.pendingDiscardAction = proceed;
    this.pendingCancelAction = onCancel ?? null;
    this.unsavedDialogOpen.set(true);
  }

  private runPendingDiscard(): void {
    const action = this.pendingDiscardAction;
    this.pendingDiscardAction = null;
    this.pendingCancelAction = null;
    action?.();
  }

  private runPendingCancel(): void {
    const action = this.pendingCancelAction;
    this.pendingDiscardAction = null;
    this.pendingCancelAction = null;
    action?.();
  }

  async saveUnsavedThenContinue(): Promise<void> {
    this.unsavedDialogOpen.set(false);
    // Read-only files can't save in place, so Save here means Save As.
    await this.saveArchive(this.readOnly());
    // A successful save clears needsSave (path recorded + dirty cleared). If it
    // still needs saving, the save was canceled or blocked, so stay put and treat
    // it as a cancel rather than discarding the user's work.
    if (!this.needsSave()) {
      this.runPendingDiscard();
    } else {
      this.runPendingCancel();
    }
  }

  discardUnsavedThenContinue(): void {
    this.unsavedDialogOpen.set(false);
    this.runPendingDiscard();
  }

  cancelUnsavedDialog(): void {
    this.unsavedDialogOpen.set(false);
    this.runPendingCancel();
  }

  // Dismissing via the X or Esc is a cancel — never an implicit discard.
  onUnsavedDialogVisibleChange(visible: boolean): void {
    if (!visible) {
      this.cancelUnsavedDialog();
    }
  }

  // The user chose to overwrite despite the on-disk change; retry the exact
  // same in-place save, skipping the conflict check this time.
  confirmOverwriteExternalChange(): void {
    this.saveConflictDialogOpen.set(false);
    void this.saveArchive(false, true);
  }

  cancelSaveConflict(): void {
    this.saveConflictDialogOpen.set(false);
  }

  onSaveConflictDialogVisibleChange(visible: boolean): void {
    if (!visible) {
      this.cancelSaveConflict();
    }
  }

  openRecent(path: string): void {
    // A document is already open in this window — open alongside it in a new
    // window instead of prompting to discard it (#23).
    if (window.mdzipStudio?.openPathInNewWindow && this.currentArchive()) {
      window.mdzipStudio.openPathInNewWindow(path);
      return;
    }
    this.confirmDiscardIfUnsaved(() => {
      // In the desktop shell a recent entry is a real filesystem path we can open
      // directly. In the web shell it's only a file name, so fall back to the picker.
      if (window.mdzipStudio?.openDocumentByPath) {
        void this.openRecentElectron(path);
        return;
      }
      this.launchFilePicker();
    });
  }

  // A document dropped on the window opens. The editor's own drops come first
  // (a picture, text into the source, a file into the file list) and are marked
  // as handled; help and reader windows take none.
  private readonly handleWindowDragOver = (event: DragEvent): void => {
    if (event.defaultPrevented || this.readerView() || !event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };

  private readonly handleWindowDrop = (event: DragEvent): void => {
    if (event.defaultPrevented || this.readerView() || !event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (!file) return;
    this.ngZone.run(() => {
      if (!isDocumentFileName(file.name)) {
        this.statusMessage.set(`MDZip Studio can't open ${file.name}`);
        return;
      }
      const path = window.mdzipStudio?.pathForFile?.(file);
      if (path) {
        this.openRecent(path);
        return;
      }
      this.confirmDiscardIfUnsaved(() => void this.openDroppedFile(file));
    });
  };

  // The welcome's sample: a copy with no file behind it, so Save asks where to
  // keep it, and it stays out of Recent.
  async openSampleDocument(): Promise<void> {
    this.isLoading.set(true);
    await this.yieldForPaint();
    try {
      const response = await fetch(SAMPLE_DOCUMENT.url);
      if (!response.ok) throw new Error(String(response.status));
      await this.openDocumentBytes(new Uint8Array(await response.arrayBuffer()), SAMPLE_DOCUMENT.name, undefined, false, false);
      this.untouchedSample.set(true);
    } catch {
      this.isLoading.set(false);
      this.statusMessage.set('Could not open the sample document');
    }
  }

  private async openDroppedFile(file: File): Promise<void> {
    this.isLoading.set(true);
    await this.yieldForPaint();
    try {
      await this.openDocumentBytes(new Uint8Array(await file.arrayBuffer()), file.name);
    } catch {
      this.isLoading.set(false);
      this.statusMessage.set(`Could not open ${file.name}`);
    }
  }

  private async openRecentElectron(path: string): Promise<void> {
    let result: ElectronDocumentOpenResult;
    try {
      result = await window.mdzipStudio!.openDocumentByPath!(path);
    } catch (error) {
      this.statusMessage.set(error instanceof Error ? error.message : `Could not open ${this.recentFileName(path)}`);
      return;
    }
    if (result.error === 'not-found') {
      // A pinned file stays: its drive may only be disconnected.
      if (this.pinnedFiles().includes(path)) {
        this.statusMessage.set(`File not found: ${this.recentFileName(path)}`);
        return;
      }
      this.storageService.removeRecentFile(path);
      this.syncRecentFiles();
      this.statusMessage.set(`File no longer exists: ${this.recentFileName(path)}`);
      return;
    }
    if (result.canceled) {
      this.statusMessage.set(result.error ? `Could not open ${this.recentFileName(path)}` : 'Open canceled');
      return;
    }
    await this.openElectronDocumentResult(result);
  }

  readonly canShowInFolder = !!window.mdzipStudio?.showInFolder;

  showInFolderLabel(): string {
    return this.isMac() ? 'Reveal in Finder' : 'Show in File Manager';
  }

  // A missing file stays listed: its drive may only be disconnected.
  async showRecentInFolder(path: string): Promise<void> {
    const name = this.recentFileName(path);
    try {
      const result = await window.mdzipStudio?.showInFolder?.(path);
      if (result?.error === 'not-found') this.statusMessage.set(`File not found: ${name}`);
      else if (result?.error) this.statusMessage.set(`Could not show ${name}`);
    } catch {
      this.statusMessage.set(`Could not show ${name}`);
    }
  }

  removeRecent(path: string): void {
    this.storageService.removeRecentFile(path);
    this.syncRecentFiles();
  }

  // The tile moves to its new place. The pin button keeps the keyboard focus,
  // and the preview waits for the next tile that's pointed at.
  togglePinned(path: string, event?: Event): void {
    if (this.pinnedFiles().includes(path)) this.storageService.unpinFile(path);
    else this.storageService.pinFile(path);
    this.syncRecentFiles();
    this.hoveredRecent.set(null);
    const item = (event?.currentTarget as HTMLElement | null)?.closest('.recent-item');
    if (item) setTimeout(() => item.querySelector<HTMLElement>('.recent-pin')?.focus());
  }

  // From the confirmation: the list can't be brought back.
  clearRecentFiles(): void {
    this.clearRecentDialogOpen.set(false);
    this.storageService.clearRecentFiles();
    this.syncRecentFiles();
  }

  // Mirror the recents list into the renderer signal and, on the desktop shell,
  // the Windows taskbar Jump List so right-clicking the app icon reopens them.
  private syncRecentFiles(): void {
    this.recentFiles.set(this.storageService.getRecentFiles());
    this.pinnedFiles.set(this.storageService.getPinnedFiles());
    this.recentTitles.set(this.storageService.getRecentTitles());
    window.mdzipStudio?.setRecentFiles?.(this.startFiles(), this.pinnedFiles().length);
  }

  // Add a just-saved file to the recents list (and cache an .mdz manifest title
  // that differs from the file name). `title` is the pre-save archive name, read
  // before updateArchivePath rewrites it to the saved file name.
  private recordSavedRecent(filePath: string | undefined, isMdz: boolean, title: string): void {
    if (!filePath) return;
    this.storageService.addRecentFile(filePath);
    if (isMdz) {
      const fallback = this.recentFileName(filePath).replace(/\.mdz$/i, '');
      if (title && title !== fallback) this.storageService.setRecentTitle(filePath, title);
    }
    this.syncRecentFiles();
  }

  openFilePicker(): void {
    // A document is already open in this window — open alongside it in a new
    // window instead of prompting to discard it (#23).
    if (window.mdzipStudio?.openDocumentInNewWindow && this.currentArchive()) {
      window.mdzipStudio.openDocumentInNewWindow();
      return;
    }
    this.confirmDiscardIfUnsaved(() => this.launchFilePicker());
  }

  // Un-guarded picker launch. Callers that have already cleared the
  // unsaved-changes guard (e.g. openRecent) call this directly to avoid a
  // second prompt.
  private launchFilePicker(): void {
    if (window.mdzipStudio?.openDocument) {
      void this.openFilePickerElectron();
      return;
    }
    if ('showOpenFilePicker' in window) {
      void this.openFilePickerModern();
      return;
    }
    this.ngZone.runOutsideAngular(() => this.fileInput?.nativeElement.click());
  }

  private async openFilePickerModern(): Promise<void> {
    try {
      const [handle] = await (window as any).showOpenFilePicker({
        types: [
          { description: 'MDZip Documents', accept: { 'application/zip': ['.mdz'], 'text/markdown': [...MARKDOWN_DOT_EXTENSIONS], 'text/vnd.mermaid': [...MERMAID_DOT_EXTENSIONS], 'application/json': ['.json'] } },
        ],
        multiple: false,
        excludeAcceptAllOption: false,
      });
      this.isLoading.set(true);
      await this.yieldForPaint();
      const file = await handle.getFile();
      await this.openDocumentBytes(new Uint8Array(await file.arrayBuffer()), file.name);
    } catch (err: unknown) {
      this.isLoading.set(false);
      if ((err as DOMException)?.name !== 'AbortError') {
        this.statusMessage.set('Failed to open file');
      }
    }
  }

  private async openFilePickerElectron(): Promise<void> {
    const result = await window.mdzipStudio!.openDocument!();
    await this.openElectronDocumentResult(result);
  }

  private requestPendingElectronDocumentOpen(): Promise<boolean> {
    const takePending = window.mdzipStudio?.takePendingOpenDocument;
    if (!takePending) return Promise.resolve(false);
    if (this.pendingElectronOpen) return this.pendingElectronOpen;

    this.pendingElectronOpen = takePending()
      .then((result) => this.openPendingElectronDocumentResult(result))
      .catch((error) => {
        this.isLoading.set(false);
        this.statusMessage.set(error instanceof Error ? error.message : 'Failed to open document');
        return false;
      })
      .finally(() => {
        this.pendingElectronOpen = null;
        if (this.electronOpenRequestedWhilePending) {
          this.electronOpenRequestedWhilePending = false;
          void this.requestPendingElectronDocumentOpen();
        }
      });
    return this.pendingElectronOpen;
  }

  reloadDocumentFromDisk(): void {
    const filePath = this.currentArchive()?.path;
    const openByPath = window.mdzipStudio?.openDocumentByPath;
    if (!filePath || !openByPath) {
      this.statusMessage.set('Save the document first to reload it from disk');
      return;
    }

    this.confirmDiscardIfUnsaved(() => {
      this.isLoading.set(true);
      void openByPath(filePath)
        .then((result) => this.openElectronDocumentResult(result))
        .then((opened) => {
          if (!opened) this.isLoading.set(false);
        })
        .catch((error) => {
          this.isLoading.set(false);
          this.statusMessage.set(error instanceof Error ? error.message : 'Failed to reload document');
        });
    });
  }

  private async openPendingElectronDocumentResult(result: ElectronDocumentOpenResult): Promise<boolean> {
    if (result.canceled || !result.bytes || !result.name) return false;

    // OS-level opens (double-click / "Open with" / Jump List) arrive through the
    // single-instance pending-open queue, not the in-app Open command. They still
    // must respect the same unsaved-changes guard before replacing the current
    // workspace. The pending file has already been taken from Electron here, so
    // canceling the prompt discards this one open request instead of leaving it
    // queued to surprise-open later.
    if (this.needsSave()) {
      this.isLoading.set(false);
      this.confirmDiscardIfUnsaved(() => {
        void this.openElectronDocumentResult(result);
      });
      return false;
    }

    return this.openElectronDocumentResult(result);
  }

  private async openElectronDocumentResult(result: ElectronDocumentOpenResult): Promise<boolean> {
    if (result.canceled || !result.bytes || !result.name) return false;
    this.isLoading.set(true);
    await this.yieldForPaint();
    await this.openDocumentBytes(new Uint8Array(result.bytes), result.name, result.filePath, result.readOnly ?? false);
    if (result.saveWebImages) void this.downloadWebImages();
    return true;
  }

  // ── Pack a folder of Markdown into a single .mdz (issue #2) ───────────────
  // Mirrors mdzip.org/packager.html: a path-only scan shows the options
  // instantly, then only files matching the include-filters are read at build.
  async packFolder(): Promise<void> {
    this.closeMenu();
    if (window.mdzipStudio?.pickFolder) {
      let scan: ElectronPickFolderResult;
      try {
        scan = await window.mdzipStudio.pickFolder();
      } catch (error) {
        this.statusMessage.set(error instanceof Error ? error.message : 'Could not read folder');
        return;
      }
      if (scan.canceled) return;
      this.openPackOptions({ kind: 'electron' }, scan.folderName ?? 'folder', scan.paths ?? [], scan.manifestText ?? null);
      return;
    }
    // Browser: the <input webkitdirectory> change handler continues the flow.
    this.folderInput?.nativeElement.click();
  }

  async onFolderInputSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const picked = Array.from(input.files ?? []);
    input.value = '';
    if (!picked.length) return;

    const firstRel = (picked[0] as File & { webkitRelativePath?: string }).webkitRelativePath || picked[0].name;
    const folderName = firstRel.includes('/') ? firstRel.split('/')[0] : 'folder';
    // Keep all File handles; contents are read lazily at build time.
    const entries = picked.map((file) => {
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      const parts = rel.split('/');
      return { path: parts.length > 1 ? parts.slice(1).join('/') : parts[0], file };
    });
    const manifestEntry = entries.find((entry) => entry.path.toLowerCase() === 'manifest.json');
    const manifestText = manifestEntry ? await manifestEntry.file.text() : null;
    this.openPackOptions({ kind: 'browser', entries }, folderName, entries.map((entry) => entry.path), manifestText);
  }

  private openPackOptions(source: PackSource, folderName: string, paths: string[], manifestText: string | null): void {
    if (!paths.length) {
      this.statusMessage.set('That folder has no files to pack');
      return;
    }
    this.pendingPackSource = source;
    this.packAllPaths = paths;
    this.packFolderName.set(folderName);
    this.packFileCount.set(paths.length);
    this.packFilters.set(MdzPackagerCore.DEFAULT_FILTERS.join('\n'));
    this.packEntryOptions.set(paths.filter((p) => !p.includes('/') && /\.(md|markdown)$/i.test(p)).sort());
    this.packMode.set('document');
    this.packTitle.set('');
    this.packEntryPoint.set('');
    this.packAuthor.set('');
    this.packDescription.set('');
    this.prefillPackOptionsFromManifest(manifestText);
    this.packFolderDialogOpen.set(true);
  }

  // Pre-fill the option fields from a source manifest.json, like the packager.
  private prefillPackOptionsFromManifest(manifestText: string | null): void {
    if (!manifestText) return;
    let manifest: Record<string, unknown>;
    try {
      manifest = JSON.parse(manifestText) as Record<string, unknown>;
    } catch {
      return;
    }
    if (manifest['mode'] === 'project') this.packMode.set('project');
    if (typeof manifest['title'] === 'string') this.packTitle.set(manifest['title']);
    if (typeof manifest['entryPoint'] === 'string') this.packEntryPoint.set(manifest['entryPoint']);
    if (typeof manifest['description'] === 'string') this.packDescription.set(manifest['description']);
    const author = manifest['author'] ?? (Array.isArray(manifest['authors']) ? manifest['authors'][0] : null);
    if (author && typeof (author as { name?: unknown }).name === 'string') {
      this.packAuthor.set((author as { name: string }).name);
    }
  }

  async confirmPackFolder(): Promise<void> {
    this.packFolderDialogOpen.set(false);
    await this.runPack();
  }

  private packFiltersList(): string[] {
    const list = this.packFilters().split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    return list.length ? list : MdzPackagerCore.DEFAULT_FILTERS.slice();
  }

  private async runPack(): Promise<void> {
    const source = this.pendingPackSource;
    const folderName = this.packFolderName();
    this.pendingPackSource = null;
    if (!source) return;

    const filters = this.packFiltersList();
    const entryPoint = this.packEntryPoint().trim();
    // manifest.json is regenerated from the options, so never pack it as-is.
    const selected = this.packAllPaths.filter(
      (p) => p.toLowerCase() !== 'manifest.json' && MdzPackagerCore.matchesAnyFilter(p, filters)
    );

    try {
      if (!selected.length) {
        this.statusMessage.set('No files match the include filters');
        return;
      }
      const files = await this.readPackFiles(source, selected);
      // Packing is CPU-bound and buildArchive gives no real progress, but JSZip's
      // generateAsync yields, so we animate the bar from a byte-based time estimate.
      const bytesTotal = files.reduce((sum, file) => sum + file.bytes.length, 0);
      this.packStartMs = performance.now();
      this.packEstMs = Math.max(400, bytesTotal / PACK_BYTES_PER_MS);
      this.packProgress.set({ phase: 'packing', done: files.length, total: files.length, bytesDone: 0, bytesTotal });
      await this.yieldForPaint();
      const packTimer = setInterval(() => {
        const p = this.packProgress();
        if (!p || p.phase !== 'packing') return;
        const pct = Math.min(95, ((performance.now() - this.packStartMs) / this.packEstMs) * 100);
        this.packProgress.set({ ...p, bytesDone: Math.round((pct / 100) * p.bytesTotal) });
      }, 120);
      let bytes: Uint8Array;
      try {
        bytes = await this.buildArchiveFromFolder(files, folderName, {
          mode: this.packMode(),
          entryPoint: entryPoint || undefined,
          createIndex: !entryPoint,
          title: this.packTitle().trim() || undefined,
          author: this.packAuthor().trim() || undefined,
          description: this.packDescription().trim() || undefined,
        });
      } finally {
        clearInterval(packTimer);
      }
      this.packProgress.set(null);
      const defaultName = `${this.toSafeFilename(folderName)}.mdz`;

      if (this.packMode() === 'project') {
        // Projects may be large, so write to disk first, then open the result.
        if (window.mdzipStudio?.saveDocument) {
          const result = await window.mdzipStudio.saveDocument({ defaultName, bytes: Array.from(bytes), saveAs: true });
          if (result.canceled) { this.statusMessage.set('Pack canceled'); return; }
          this.isLoading.set(true);
          await this.yieldForPaint();
          await this.openDocumentBytes(bytes, result.name ?? defaultName, result.filePath, false, true, true);
          this.statusMessage.set(`Packed ${folderName} → ${result.name ?? defaultName}`);
          void this.offerWebImages(bytes, true);
          return;
        }
        // Browser: "save" is a download; then open the packed bytes in memory.
        this.downloadBlob(this.bytesToBlob(bytes, 'application/vnd.mdzip+zip'), defaultName, 'application/vnd.mdzip+zip');
        this.isLoading.set(true);
        await this.yieldForPaint();
        await this.openDocumentBytes(bytes, defaultName, undefined, false, false, true);
        this.statusMessage.set(`Packed ${folderName} (downloaded)`);
        return;
      }

      // Document: open in memory, unsaved (no path → Save prompts for a location).
      this.isLoading.set(true);
      await this.yieldForPaint();
      await this.openDocumentBytes(bytes, defaultName, undefined, false, false, true);
      this.statusMessage.set(`Packed ${folderName} (unsaved)`);
      void this.offerWebImages(bytes, true);
    } catch (error) {
      this.isLoading.set(false);
      this.statusMessage.set(error instanceof Error ? error.message : 'Could not pack folder');
    } finally {
      this.packProgress.set(null);
    }
  }

  // Reads only the selected (filter-matched) files, driving the reading progress
  // bar + ETA. Desktop streams progress over IPC; the browser reads File handles.
  private async readPackFiles(source: PackSource, selected: string[]): Promise<FolderFile[]> {
    this.packStartMs = performance.now();
    if (source.kind === 'electron') {
      const bridge = window.mdzipStudio!;
      this.packProgress.set({ phase: 'reading', done: 0, total: selected.length, bytesDone: 0, bytesTotal: 0 });
      const unsubscribe = bridge.onPackFolderProgress?.((data) => this.packProgress.set({ phase: 'reading', ...data }));
      try {
        const result = await bridge.readFolder!({ paths: selected });
        return (result.files ?? []).map((file) => ({ path: file.path, bytes: new Uint8Array(file.bytes) }));
      } finally {
        unsubscribe?.();
      }
    }

    const wanted = new Set(selected);
    const entries = source.entries.filter((entry) => wanted.has(entry.path));
    const total = entries.length;
    const bytesTotal = entries.reduce((sum, entry) => sum + entry.file.size, 0);
    this.packProgress.set({ phase: 'reading', done: 0, total, bytesDone: 0, bytesTotal });
    const files: FolderFile[] = [];
    let bytesDone = 0;
    for (let i = 0; i < entries.length; i += 1) {
      files.push({ path: entries[i].path, bytes: new Uint8Array(await entries[i].file.arrayBuffer()) });
      bytesDone += entries[i].file.size;
      if (i % 4 === 0 || i === entries.length - 1) {
        this.packProgress.set({ phase: 'reading', done: i + 1, total, bytesDone, bytesTotal });
      }
      if (i % 16 === 0) await this.yieldForPaint(); // let the bar repaint
    }
    return files.sort((a, b) => a.path.localeCompare(b.path));
  }

  private packEtaText(): string {
    const p = this.packProgress();
    if (!p) return '';
    // Packing has no real progress; estimate remaining from the time budget.
    if (p.phase === 'packing') {
      const remaining = (this.packEstMs - (performance.now() - this.packStartMs)) / 1000;
      if (remaining > 1) return `~${Math.ceil(remaining)}s left`;
      return 'almost done';
    }
    if (p.bytesDone === 0) return '';
    const elapsed = (performance.now() - this.packStartMs) / 1000;
    const rate = p.bytesDone / elapsed;
    if (!isFinite(rate) || rate <= 0) return '';
    const remaining = (p.bytesTotal - p.bytesDone) / rate;
    if (!isFinite(remaining) || remaining < 0) return '';
    return remaining < 1 ? 'almost done' : `~${Math.ceil(remaining)}s left`;
  }

  private async buildArchiveFromFolder(
    files: FolderFile[],
    name: string,
    options: { mode: PackMode; entryPoint?: string; createIndex: boolean; title?: string; author?: string; description?: string }
  ): Promise<Uint8Array> {
    // Files were already filtered when read; pack everything that was kept.
    const result = await MdzPackagerCore.buildArchive(
      files.map((file) => ({ path: file.path, data: file.bytes })),
      name,
      {
        createIndex: options.createIndex,
        mapFiles: true,
        filters: ['**/*'],
        title: options.title ?? name,
        mode: options.mode,
        entryPoint: options.entryPoint,
        author: options.author,
        description: options.description,
      }
    );
    return new Uint8Array(await result.blob.arrayBuffer());
  }

  async unpackMdzToFolder(): Promise<void> {
    this.closeMenu();
    const bridge = window.mdzipStudio;
    if (!bridge?.pickMdzForUnpack || !bridge.writeUnpackedFolder) {
      this.statusMessage.set('Unpack is available in the desktop app');
      return;
    }

    try {
      const source = await bridge.pickMdzForUnpack();
      if (source.canceled || !source.bytes?.length || !source.name) return;

      this.statusMessage.set(`Reading ${source.name}...`);
      await this.yieldForPaint();

      const mdz = await MdzArchiveCore.open(new Uint8Array(source.bytes));
      const entries = await this.collectUnpackEntries(mdz);
      if (!entries.length) {
        this.statusMessage.set('That MDZip archive has no files to unpack');
        return;
      }

      const result = await bridge.writeUnpackedFolder({
        defaultFolderName: source.name.replace(/\.mdz$/i, ''),
        entries,
      });
      if (result.canceled) {
        this.statusMessage.set('Unpack canceled');
        return;
      }

      this.statusMessage.set(`Unpacked ${result.fileCount ?? entries.length} files to ${result.folderPath ?? 'folder'}`);
      if (result.folderPath) void bridge.showInFolder?.(result.folderPath);
    } catch (error) {
      this.statusMessage.set(error instanceof Error ? error.message : 'Could not unpack MDZip archive');
    }
  }

  private async collectUnpackEntries(mdz: MdzArchiveCore): Promise<{ path: string; bytes: number[] }[]> {
    const entries = mdz.listEntries({ includeDirectories: false, normalize: true, sort: true })
      .filter((entry) => !entry.isDirectory);
    const files: { path: string; bytes: number[] }[] = [];
    for (const entry of entries) {
      const reason = MdzArchiveCore.validateArchivePath(entry.path);
      if (reason) {
        throw new Error(`Cannot unpack invalid archive path "${entry.path}": ${reason}`);
      }
      files.push({
        path: entry.path,
        bytes: Array.from(await mdz.readBytes(entry.path)),
      });
    }
    return files;
  }

  // Create a fresh in-memory document and open it. No name prompt — the
  // document is untitled/path-less until the first Save routes through the
  // Save As dialog (issue #15). Callers are responsible for the
  // unsaved-changes guard (see newArchive()).
  async createNewDocument(
    format: 'markdown' | 'mdz' = 'markdown',
    name: string = this.defaultArchiveName(format),
    mode: 'document' | 'project' = 'document',
  ): Promise<void> {
    this.archiveService.createNewArchive(name, mode);
    this.archiveService.addDocument({
      id: crypto.randomUUID(),
      name: 'index.md',
      content: '',
      modified: new Date(),
    });
    this.selectedDocumentId.set(this.archiveService.documents()[0]?.id ?? null);
    this.validationIssues.set([]);
    this.saveValidationState.set('unchecked');
    this.latestWorkspaceBytes.set(null);
    this.latestWorkspaceSnapshot.set(null);
    this.documentStats.set(null);
    this.headingAutoInserted.set(false);
    this.untouchedSample.set(false);

    // A markdown document is plain text the editor accepts empty. An .mdz is a
    // zip container, so it needs valid archive bytes — feeding empty bytes makes
    // the workspace fail to parse ("Corrupted zip"). Build them before switching
    // sourceFormat so the workspace never sees mdz mode with zero-length bytes.
    let bytes: Uint8Array = new TextEncoder().encode('');
    if (format === 'mdz') {
      const archive = this.currentArchive();
      if (archive) bytes = await this.buildFreshArchiveBytes(archive);
    }
    this.sourceFormat.set(format);
    this.mermaidExtension.set(null);
    this.startLayout.set('split');
    this.workspaceBytes.set(bytes);
    this.navigationActive.set(false);
    this.currentMarkdownPath = null;
    this.clearMdAssetCaches();
    this.readOnly.set(false);

    this.readerView.set(false);
    this.statusMessage.set(`Created ${name}`);
  }

  async openArchive(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    this.isLoading.set(true);
    await this.yieldForPaint();
    try {
      await this.openDocumentBytes(new Uint8Array(await file.arrayBuffer()), file.name);
    } catch (error) {
      this.isLoading.set(false);
      this.statusMessage.set(error instanceof Error ? error.message : 'Failed to open document');
    }
  }

  private yieldForPaint(): Promise<void> {
    // Two rAF passes: first lets Angular's CD update the DOM, second lets the browser paint it.
    return new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  }

  // Mark relative image sources before the editor's sanitizer/progressive image
  // handling. This must stay cheap: it stores only the original path, not bytes.
  // The mount phase below does the expensive read once and caches a blob URL.
  private markRelativeMarkdownImages(html: string, context: MdzipMarkdownRenderContext): string {
    if (context.sourceFormat !== 'markdown') return html;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    let changed = false;
    for (const img of Array.from(doc.querySelectorAll('img'))) {
      const source = img.getAttribute('src') ?? '';
      const archivePath = this.toArchiveAssetPath(source);
      if (!archivePath) continue;
      img.setAttribute(MARKDOWN_IMAGE_SOURCE_ATTR, source);
      const previewUrl = this.mdPreviewUrlCache.get(archivePath);
      if (previewUrl) {
        // After the first mount resolves a sibling .md image, feed the editor a
        // stable blob URL on subsequent renders. Blob URLs are absolute, so the
        // editor leaves them alone instead of wrapping/removing/restoring the img
        // through its progressive hydration slot on every keystroke.
        img.setAttribute('src', previewUrl);
      }
      changed = true;
    }
    return changed ? doc.body.innerHTML : html;
  }

  private mountHtmlImageLayout(container: HTMLElement): void {
    for (const image of Array.from(container.querySelectorAll('img'))) {
      const height = this.htmlImageLength(image.getAttribute('height'));
      const width = this.htmlImageLength(image.getAttribute('width'));
      if (height) image.style.height = height;
      if (width) image.style.width = width;
      if (height && !width) image.style.width = 'auto';
      if (width && !height) image.style.height = 'auto';

      const align = image.getAttribute('align')?.trim().toLowerCase();
      if (align === 'left' || align === 'right') {
        image.style.cssFloat = align;
      }
      if (align === 'center' || align === 'middle') {
        image.style.display = 'block';
        image.style.marginLeft = 'auto';
        image.style.marginRight = 'auto';
      }
    }
  }

  private htmlImageLength(value: string | null): string | null {
    if (!value) return null;
    const trimmed = value.trim();
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) return `${trimmed}px`;
    if (/^\d+(?:\.\d+)?(?:px|em|rem|vh|vw|vmin|vmax|%)$/i.test(trimmed)) return trimmed;
    return null;
  }

  // Inline relative image references (e.g. `./img.png`) for a plain Markdown file
  // opened from disk. Runs in `mount()` after the editor sanitizer, so cached
  // blob: URLs survive while the Markdown source stays untouched.
  //
  // Keep this path blob-backed. Replacing preview src with data: URLs fixes
  // broken images but reintroduces slow keystrokes for image-heavy Markdown.
  private async mountRelativeMarkdownImages(container: HTMLElement, context: MdzipMarkdownRenderContext): Promise<void> {
    if (context.sourceFormat !== 'markdown') return;
    const documentPath = this.currentMarkdownPath;
    const read = window.mdzipStudio?.readMarkdownAsset;
    if (!documentPath || !read) return;

    await Promise.all(Array.from(container.querySelectorAll('img')).map(async (img) => {
      // Resolve relative sources only; absolute/scheme/escaping paths return null.
      // Prefer the preserved marker because the editor may have removed src when
      // preparing a progressive image placeholder.
      const source = img.getAttribute(MARKDOWN_IMAGE_SOURCE_ATTR) ?? img.getAttribute('src') ?? '';
      const archivePath = this.toArchiveAssetPath(source);
      if (!archivePath) return;
      let previewUrl = this.mdPreviewUrlCache.get(archivePath);
      if (!previewUrl) {
        // readRelativeImageBytes also populates mdAssetCache (the data URI used
        // for embedding on conversion/save), so both caches stay warm.
        const bytes = await this.readRelativeImageBytes(documentPath, archivePath);
        if (!bytes) return;
        previewUrl = URL.createObjectURL(new Blob([bytes as BlobPart], { type: this.imageMimeType(archivePath) }));
        this.mdPreviewUrlCache.set(archivePath, previewUrl);
      }
      img.setAttribute('src', previewUrl);
    }));
  }

  // Binds a `copy` listener once per preview container (idempotent across
  // re-mounts via COPY_IMAGES_BOUND_ATTR). Only intercepts when the browser
  // supports async ClipboardItem writes AND the selection actually contains
  // blob: images; every other copy (plain text, no images, unsupported browser)
  // falls straight through to the default, already-working copy behavior.
  //
  // This used to also own a right-click "Select All" menu for the preview
  // (Ctrl+A with nothing focused selects the whole app chrome, not just the
  // preview). That's now redundant with the editor's own preview context
  // menu, which already offers Copy / Copy All / Copy All with Images
  // (Ctrl+A) and was stacking its menu with this one on right-click.
  private mountCopyImagesInline(container: HTMLElement): void {
    if (container.hasAttribute(COPY_IMAGES_BOUND_ATTR)) return;
    container.setAttribute(COPY_IMAGES_BOUND_ATTR, '1');
    container.addEventListener('copy', (event) => this.handlePreviewCopy(event));
  }

  private handlePreviewCopy(event: ClipboardEvent): void {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return;

    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;

    const range = selection.getRangeAt(0);
    const fragment = range.cloneContents();
    const images = Array.from(fragment.querySelectorAll('img')).filter((img) => img.getAttribute('src')?.startsWith('blob:'));
    if (images.length === 0) return;

    // Committed to handling this copy ourselves: the default HTML (with
    // unresolvable blob: srcs) must not go out, even if the async path below
    // ends up falling back to a text-only clipboard write.
    event.preventDefault();

    const wrapper = document.createElement('div');
    wrapper.appendChild(fragment);
    const plainText = selection.toString();

    this.inlineBlobImages(images)
      .then(() => navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([plainText], { type: 'text/plain' }),
          'text/html': new Blob([wrapper.innerHTML], { type: 'text/html' }),
        }),
      ]))
      .catch(() => navigator.clipboard.writeText(plainText).catch(() => {
        this.statusMessage.set('Could not copy to clipboard');
      }));
  }

  private async inlineBlobImages(images: readonly HTMLImageElement[]): Promise<void> {
    await Promise.all(images.map(async (img) => {
      const src = img.getAttribute('src');
      if (!src) return;
      try {
        const blob = await (await fetch(src)).blob();
        img.setAttribute('src', await this.blobToDataUrl(blob));
      } catch {
        // Leave this one image's blob: src as-is; the rest of the copy still succeeds.
      }
    }));
  }

  private blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  private async openDocumentBytes(bytes: Uint8Array, name: string, filePath?: string, readOnly = false, recordRecent = true, showNavigation = false, reading = false, afterLoad?: () => void): Promise<void> {
    this.afterWorkspaceLoad = afterLoad ?? null;
    this.keepSelectionOnReopen.set(!reading && !!filePath && filePath === this.currentArchive()?.path);
    const keptLayout = !reading && (this.keepLayoutOnReopen || this.keepSelectionOnReopen()) ? this.currentLayout() : null;
    this.keepLayoutOnReopen = false;
    if (keptLayout) {
      // Not through startLayout: rebuilding the workspace would lose the place in it.
      this.afterWorkspaceLoad = () => {
        if (this.currentLayout() !== keptLayout) void this.workspaceEditor?.setLayout(keptLayout);
        afterLoad?.();
      };
    }
    this.readOnly.set(readOnly);
    this.readerView.set(reading);
    if (!reading) this.readerCopy = null;
    // Decide nav-pane visibility before the workspace (re)mounts, so the freshly
    // created view picks it up. Off for normal opens, on for packed folders.
    this.navigationActive.set(showNavigation);
    // isLoading is set (and a paint yielded) by the caller before reading bytes.
    this.latestWorkspaceBytes.set(null);
    this.latestWorkspaceSnapshot.set(null);
    this.documentStats.set(null);
    this.headingAutoInserted.set(false);
    this.untouchedSample.set(false);
    // Clear any dirty state carried over from a previously open document; the
    // freshly loaded one is clean until the editor reports otherwise.
    this.markClean();
    this.validationIssues.set([]);
    this.saveValidationState.set('unchecked');
    this.externalChangeBannerVisible.set(false);
    // Reset relative-image resolution; set below only for a plain .md from disk.
    this.currentMarkdownPath = null;
    this.clearMdAssetCaches();

    try {
      // Title pulled from an .mdz manifest, cached so the recents list can show
      // a friendly name instead of the bare file name.
      let recentTitle: string | undefined;
      const lowerName = name.toLowerCase();
      if (lowerName.endsWith('.mdz')) {
        const archive = await this.parseMdzBytes(bytes, name, filePath);
        // Empty entry-point document + real file name → seed a heading from the
        // file name (issue #19), mirroring the .md path below. The seeded
        // heading isn't on disk, so headingAutoInserted marks it unsaved.
        const seededBytes = await this.seedHeadingIntoEmptyMdz(bytes, name, archive);
        if (seededBytes) {
          bytes = seededBytes;
          this.headingAutoInserted.set(true);
        }
        this.archiveService.loadArchive(archive);
        this.sourceFormat.set('mdz');
        if (!keptLayout) this.startLayout.set(this.headingAutoInserted() ? 'split' : 'preview');
        this.workspaceBytes.set(bytes);
        // parseMdzBytes falls back to the file name when the manifest has no
        // title; only cache a real manifest title (one that differs from it).
        const fallbackName = name.replace(/\.mdz$/i, '');
        if (archive.name && archive.name !== fallbackName) recentTitle = archive.name;
      } else if (isMarkdownFileName(lowerName) || mermaidExtensionOf(lowerName)) {
        const rawContent = new TextDecoder().decode(bytes);
        const archiveName = withoutDocumentExtension(name);
        // Empty file with a real name → seed a heading from the file name so the
        // user doesn't open onto a blank page (issue #18). The heading is not on
        // disk yet, so headingAutoInserted marks the document as needing a save.
        const mermaid = mermaidExtensionOf(lowerName);
        const seededHeading = mermaid ? null : this.headingForEmptyFile(archiveName, rawContent);
        const content = seededHeading ?? rawContent;
        if (seededHeading) {
          bytes = new TextEncoder().encode(content);
          this.headingAutoInserted.set(true);
        }
        // Remember the disk path so the preview can resolve relative images.
        this.currentMarkdownPath = filePath ?? null;
        this.archiveService.createNewArchive(archiveName, 'document');
        // Name the entry `index.md` to match the manifest's default entry point
        // (and how new docs are named), so a later .mdz pack doesn't fail with
        // ENTRYPOINT_MISSING. Relative image links stay relative to this root.
        this.archiveService.addDocument({
          id: crypto.randomUUID(),
          name: 'index.md',
          content,
          modified: new Date(),
        });
        // Record the on-disk path (createNewArchive doesn't) so an opened .md
        // counts as saved — no false unsaved dot — and Save writes back in place
        // instead of prompting Save As. New documents pass no filePath and stay
        // path-less (correctly unsaved).
        if (filePath) {
          this.archiveService.currentArchive.update((archive) =>
            archive ? { ...archive, path: filePath } : archive
          );
        }
        this.sourceFormat.set('markdown');
        this.mermaidExtension.set(mermaid);
        if (!keptLayout) this.startLayout.set(mermaid || this.headingAutoInserted() ? 'split' : 'preview');
        this.workspaceBytes.set(bytes);
      } else {
        const archive = this.parseArchiveDraft(new TextDecoder().decode(bytes), name, filePath);
        this.archiveService.loadArchive(archive);
        this.sourceFormat.set('mdz');
        void this.rebuildWorkspaceBytes();
      }

      // In-memory packs (no real path on disk) shouldn't pollute the recent list.
      window.mdzipStudio?.setCurrentDocumentPath?.(filePath);
      if (recordRecent) {
        const recentKey = filePath ?? name;
        this.storageService.addRecentFile(recentKey);
        if (recentTitle) this.storageService.setRecentTitle(recentKey, recentTitle);
        this.syncRecentFiles();
      }
      this.selectedDocumentId.set(this.archiveService.documents()[0]?.id ?? null);
      this.statusMessage.set(`Opened ${name}`);
      // Defer clearing isLoading until the workspace fires its first changed event,
      // since the workspace component does its own async zip parse after receiving bytes.
      this.armWorkspaceLoadTimeout();
    } finally {
      if (!this.workspaceLoadPending) this.isLoading.set(false);
    }
  }

  // The layout on screen.
  private currentLayout(): 'preview' | 'split' | 'source' {
    return this.workspaceEditor?.['view']?.layoutMode ?? this.startLayout();
  }

  private armWorkspaceLoadTimeout(): void {
    this.workspaceLoadPending = true;
    if (this.workspaceLoadTimeoutId !== null) clearTimeout(this.workspaceLoadTimeoutId);
    // Safety valve: force-clear the overlay after 30 s if the workspace never responds.
    this.workspaceLoadTimeoutId = setTimeout(() => {
      this.workspaceLoadPending = false;
      this.workspaceLoadTimeoutId = null;
      this.afterWorkspaceLoad = null;
      this.isLoading.set(false);
    }, 30_000);
  }

  private clearWorkspaceLoad(loaded = true): void {
    if (!this.workspaceLoadPending) return;
    this.workspaceLoadPending = false;
    if (this.workspaceLoadTimeoutId !== null) {
      clearTimeout(this.workspaceLoadTimeoutId);
      this.workspaceLoadTimeoutId = null;
    }
    this.isLoading.set(false);
    const after = this.afterWorkspaceLoad;
    this.afterWorkspaceLoad = null;
    if (loaded) after?.();
  }

  private updateArchivePath(filePath: string | undefined, fileName: string | undefined): void {
    if (!filePath && !fileName) {
      return;
    }
    // A successful save just re-synced this file with disk, resolving any
    // pending external-change notice and the auto-heading "unsaved" marker.
    this.externalChangeBannerVisible.set(false);
    this.headingAutoInserted.set(false);
    // Keep relative-image resolution pointed at the saved location (e.g. Save As).
    if (filePath && this.sourceFormat() === 'markdown') {
      this.currentMarkdownPath = filePath;
      this.clearMdAssetCaches();
    }
    this.archiveService.currentArchive.update((archive) =>
      archive
        ? {
            ...archive,
            path: filePath ?? archive.path,
            name: fileName ? withoutDocumentExtension(fileName) : archive.name,
          }
        : archive
    );
  }

  private directoryName(filePath: string | null | undefined): string | undefined {
    if (!filePath) return undefined;
    const trimmed = filePath.replace(/[\\/]+$/, '');
    const index = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
    if (index < 0) return undefined;
    if (index === 0) return trimmed.slice(0, 1);
    return trimmed.slice(0, index);
  }

  // force skips the on-disk conflict check — used only to retry after the
  // user chooses "Overwrite Anyway" in the save-conflict dialog.
  async saveArchive(saveAs = false, force = false): Promise<void> {
    const archive = this.currentArchive();
    if (!archive) return;

    // In-place Save is blocked for read-only files (covers the Ctrl+S shortcut
    // and the native File menu, which call this directly). Save As is allowed —
    // it writes the edits to a new, user-chosen file via the save dialog.
    if (this.readOnly() && !saveAs) {
      this.statusMessage.set(this.readOnlyHint);
      return;
    }

    // Saving rebuilds the archive bytes (and, for .mdz, re-embeds images), which
    // can take a noticeable moment on larger documents. Show progress right away
    // and yield so the message paints before the work starts. performSave
    // overwrites it with the final "Saved …" / "Save canceled" / failure result.
    this.statusMessage.set(`Saving ${archive.name || 'document'}…`);
    await this.yieldForPaint();

    // Surface any failure: callers invoke this as `void saveArchive(...)`, which
    // would otherwise swallow a thrown error and look like nothing happened.
    try {
      await this.performSave(archive, saveAs, force);
    } catch (error) {
      // An invalid manifest.json blocks saving (the editor's flush throws
      // MdzipManifestInvalidError): show it, with its problems marked.
      if (error instanceof Error && error.name === 'MdzipManifestInvalidError') {
        this.statusMessage.set('Not saved: manifest.json has errors — fix them and save again');
        void this.workspaceEditor?.openPath('manifest.json');
        return;
      }
      this.statusMessage.set(`Save failed: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }

  private async performSave(archive: MDZipArchive, saveAs: boolean, force = false): Promise<void> {
    // Pull the editor's latest text into fresh bytes before saving. The embedded
    // editor only emits `changed` (with rebuilt bytes) on structural edits, so
    // plain text edits live only inside the editor until flushed — without this
    // a native Save would write the stale cached bytes and silently drop edits.
    await this.flushWorkspaceEdits();

    if (this.sourceFormat() === 'markdown') {
      const bytes = this.latestWorkspaceBytes()
        ?? this.workspaceBytes()
        ?? new TextEncoder().encode(archive.documents[0]?.content ?? '');
      // Keep the file's own extension (.mkd stays .mkd); .md for a new one.
      const mermaid = this.mermaidFile();
      const defaultName = `${this.toSafeFilename(archive.name)}.${mermaid ?? markdownExtensionOf(archive.path)}`;

      if (window.mdzipStudio?.saveDocument) {
        const markdownContent = this.asMarkdown(new TextDecoder().decode(bytes));
        // A .mmd saved as .md: the diagram in a block, not the bare source.
        const markdownBytes = saveAs && mermaid ? new TextEncoder().encode(markdownContent) : undefined;
        // The .mdz form is only needed when a Save As dialog could turn this
        // document into an archive (the user picking the .mdz filter). An
        // in-place .md save just writes the markdown text, so skip the image
        // collection + archive build — those are slow for docs with images and
        // were previously run on every save only to be discarded.
        let mdzBytes: Uint8Array | undefined;
        if (saveAs) {
          const convertedArchive: MDZipArchive = {
            ...archive,
            documents: archive.documents.map((document, index) =>
              index === 0 ? { ...document, content: markdownContent } : document
            ),
          };
          // Embed the document's relative images so a saved .mdz is self-contained.
          const embeddedImages = await this.collectMarkdownImages(markdownContent);
          mdzBytes = await this.buildFreshArchiveBytes(convertedArchive, embeddedImages);
        }
        let result: ElectronDocumentSaveResult;
        try {
          result = await window.mdzipStudio.saveDocument({
            filePath: archive.path,
            defaultDirectory: this.directoryName(archive.path ?? this.currentMarkdownPath),
            defaultName,
            bytes: Array.from(bytes),
            mdzBytes: mdzBytes ? Array.from(mdzBytes) : undefined,
            markdownBytes: markdownBytes ? Array.from(markdownBytes) : undefined,
            saveAs,
            force,
          });
        } catch (error) {
          this.statusMessage.set(`Save failed: ${error instanceof Error ? error.message : 'unknown error'}`);
          return;
        }
        if (result.canceled) {
          if (result.conflict) {
            this.saveConflictDialogOpen.set(true);
            this.statusMessage.set('Save blocked — the file changed on disk');
            return;
          }
          this.statusMessage.set('Save canceled');
          return;
        }

        this.recordSavedRecent(result.filePath, result.format === 'mdz', archive.name);
        this.updateArchivePath(result.filePath, result.name);
        this.workspaceEditor?.markPersisted();
        this.markClean();
        this.readOnly.set(false);

        this.readerView.set(false);
        // A markdown source only becomes .mdz via Save As, so mdzBytes was built above.
        if (result.format === 'mdz' && mdzBytes) {
          const firstDocument = archive.documents[0];
          if (firstDocument) {
            this.archiveService.updateDocument(firstDocument.id, markdownContent);
          }
          this.sourceFormat.set('mdz');
          this.startLayout.set(this.currentLayout());
          this.workspaceBytes.set(mdzBytes);
          this.latestWorkspaceBytes.set(null);
          this.latestWorkspaceSnapshot.set(null);
        } else if (markdownBytes && isMarkdownFileName(result.filePath ?? result.name)) {
          this.mermaidExtension.set(null);
          this.startLayout.set(this.currentLayout());
          this.workspaceBytes.set(markdownBytes);
          this.latestWorkspaceBytes.set(null);
          this.latestWorkspaceSnapshot.set(null);
        }
        // Otherwise the editor already holds what was saved: a Save As only
        // changes `fileName`, which it takes in place. New `[bytes]` would
        // reopen the document.
        this.statusMessage.set(`Saved ${result.filePath ?? result.name ?? archive.name}`);
        // Now an .mdz: its web images could go inside it too.
        if (result.format === 'mdz' && mdzBytes) void this.offerWebImages(mdzBytes, true);
        return;
      }

      this.downloadBlob(this.bytesToBlob(bytes, 'text/markdown'), defaultName, 'text/markdown');
      this.workspaceEditor?.markPersisted();
      this.markClean();
      this.headingAutoInserted.set(false);
      this.statusMessage.set(`Saved ${defaultName}`);
      return;
    }

    const validation = this.runValidationCheck(archive);
    const bytes = await this.buildDocumentBytes(archive);
    const defaultName = `${this.toSafeFilename(archive.name)}.mdz`;

    if (window.mdzipStudio?.saveDocument) {
      let result: ElectronDocumentSaveResult;
      try {
        result = await window.mdzipStudio.saveDocument({
          filePath: archive.path,
          defaultDirectory: this.directoryName(archive.path ?? this.currentMarkdownPath),
          defaultName,
          bytes: Array.from(bytes),
          saveAs,
          force,
        });
      } catch (error) {
        this.statusMessage.set(`Save failed: ${error instanceof Error ? error.message : 'unknown error'}`);
        return;
      }
      if (result.canceled) {
        if (result.conflict) {
          this.saveConflictDialogOpen.set(true);
          this.statusMessage.set('Save blocked — the file changed on disk');
          return;
        }
        this.statusMessage.set('Save canceled');
        return;
      }
      this.recordSavedRecent(result.filePath, true, archive.name);
      // No new `[bytes]` here: the editor already holds what was saved, and
      // takes a new name (Save As) in place.
      this.updateArchivePath(result.filePath, result.name);
      this.workspaceEditor?.markPersisted();
      this.markClean();
      this.readOnly.set(false);

      this.readerView.set(false);
      const savedTarget = result.filePath ?? result.name ?? archive.name;
      this.statusMessage.set(validation.valid ? `Saved ${savedTarget}` : `Saved ${savedTarget} with technical issues`);
      return;
    }

    this.downloadBlob(this.bytesToBlob(bytes, 'application/vnd.mdzip+zip'), defaultName, 'application/vnd.mdzip+zip');
    this.workspaceEditor?.markPersisted();
    this.markClean();
    this.headingAutoInserted.set(false);
    this.statusMessage.set(validation.valid ? `Saved ${archive.name}.mdz` : `Saved ${archive.name}.mdz with technical issues`);
  }

  private async flushWorkspaceEdits(): Promise<MdzipEditorSnapshot | null> {
    // `flush()` materializes the editor's pending text into the archive bytes and
    // returns a snapshot whose bytes match the active source format (raw markdown
    // for `.md`, archive bytes for `.mdz`) — the same representation the save
    // paths expect from `latestWorkspaceBytes`.
    const snapshot = await this.workspaceEditor?.flush();
    if (snapshot) {
      this.latestWorkspaceBytes.set(new Uint8Array(await snapshot.bytes.arrayBuffer()));
      this.syncManifestFromWorkspace(snapshot.workspace?.manifest);
      void this.refreshDocumentStyle(snapshot.workspace?.manifest, this.latestWorkspaceBytes());
    }
    return snapshot ?? null;
  }

  // File → Print… (Ctrl+P). Renders the document in a hidden light-scheme
  // workspace, converts the captured preview to standalone HTML, and hands it
  // to the main process, which shows it as a paginated PDF print preview.
  private async printDocument(): Promise<void> {
    const archive = this.currentArchive();
    // Browser mode has no native menu (and no printPreview bridge): no-op in V1.
    if (!archive || !window.mdzipStudio?.printPreview) return;
    if (this.printCapture()) return; // a print is already in flight
    this.pdfExportDone = null;
    await this.startPrintCapture('Preparing print preview…');
  }

  // Renders the document for printing (or Export as PDF); onPrintCaptureReady
  // takes it from there.
  private async startPrintCapture(status: string): Promise<void> {
    const archive = this.currentArchive();
    if (!archive) return;
    this.statusMessage.set(status);
    await this.yieldForPaint();
    try {
      // Same flush as Save, so unsaved typing prints.
      const flushed = await this.flushWorkspaceEdits();
      let bytes = this.latestWorkspaceBytes() ?? this.workspaceBytes();
      if (!bytes) throw new Error('the document has no content');

      const title = flushed?.state.displayTitle || archive.name || 'Document';
      if (this.sourceFormat() === 'mdz') {
        bytes = await this.retargetPrintEntryPoint(bytes, flushed?.state.currentPath ?? null);
      } else {
        // Pre-resolve the .md's sibling images into cached blob: URLs so the
        // capture render substitutes them synchronously in transformHtml —
        // assetsHydrated does not wait for Studio's async image mount extension.
        await this.warmMarkdownImageCaches(new TextDecoder().decode(bytes));
      }

      this.printCaptureHandled = false;
      this.printProgress.set(null);
      this.printCapture.set({ bytes, fileName: this.workspaceFileName(), title });
      this.armPrintCaptureTimer();
    } catch (error) {
      this.printCapture.set(null);
      this.finishPdfExport({ error: true, message: error instanceof Error ? error.message : 'Could not make the PDF.' });
      this.statusMessage.set(`Print failed: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }

  // Prints the entry currently being viewed: patches it in as the manifest
  // entryPoint of the print-render bytes only (the real document is untouched).
  // Non-markdown selections — an image asset, manifest.json's Internals view —
  // aren't printable pages, so those keep the real entry point.
  private async retargetPrintEntryPoint(bytes: Uint8Array, currentPath: string | null): Promise<Uint8Array> {
    if (!currentPath || !/\.(?:md|markdown)$/i.test(currentPath)) return bytes;
    const manifest = await (await MdzArchiveCore.open(bytes)).readManifest();
    if (!manifest || manifest.entryPoint === currentPath) return bytes;
    const result = await MdzArchiveCore.updateFiles(bytes, [], [], {
      manifest: { ...manifest, entryPoint: currentPath },
    });
    return new Uint8Array(await result.blob.arrayBuffer());
  }

  async onPrintCaptureReady(): Promise<void> {
    if (this.printCaptureHandled) return;
    this.printCaptureHandled = true;
    const capture = this.printCapture();
    try {
      const previewRoot = this.printWorkspaceRef?.nativeElement
        .querySelector<HTMLElement>('[data-ref="preview-content"], .preview-content');
      if (!capture || !previewRoot) throw new Error('could not capture the rendered document');
      const documentCss = this.documentStylesOn() ? this.documentStyle()?.print ?? '' : '';
      const html = await this.printService.buildPrintDocument(previewRoot, capture.title, undefined, documentCss);
      if (this.pdfExportDone) {
        const result = await window.mdzipStudio?.exportPdf?.({ html, fileName: this.workspaceFileName() });
        this.statusMessage.set(result && !result.error && !result.canceled ? `Exported ${result.filePath}` : '');
        this.finishPdfExport(result ?? { error: true, message: 'Could not make the PDF.' });
        return;
      }
      const result = await window.mdzipStudio?.printPreview?.({ html, title: capture.title });
      if (result?.error) throw new Error(result.error);
      this.statusMessage.set('Opened print preview');
    } catch (error) {
      this.finishPdfExport({ error: true, message: error instanceof Error ? error.message : 'Could not make the PDF.' });
      this.statusMessage.set(`Print failed: ${error instanceof Error ? error.message : 'unknown error'}`);
    } finally {
      this.clearPrintCapture();
    }
  }

  // A wedged render (bad bytes, a picture that never loads) must not leave
  // printing armed forever: fail when nothing has happened for a minute.
  // Each picture that loads starts the minute again, so a long document with
  // many pictures takes as long as it needs.
  private armPrintCaptureTimer(): void {
    if (this.printCaptureTimer !== null) clearTimeout(this.printCaptureTimer);
    this.printCaptureTimer = setTimeout(
      () => this.ngZone.run(() => this.failPrintCapture('nothing happened for a minute while rendering the document')),
      PRINT_STALL_MS
    );
  }

  onPrintCaptureProgress(progress: { loaded: number; total: number }): void {
    if (this.printCaptureHandled) return;
    this.printProgress.set(progress);
    this.armPrintCaptureTimer();
  }

  // The status bar's Cancel while preparing: stop, print nothing.
  cancelPrintCapture(): void {
    if (this.printCaptureHandled || !this.printCapture()) return;
    this.printCaptureHandled = true;
    this.clearPrintCapture();
    this.finishPdfExport({ canceled: true });
    this.statusMessage.set('Print canceled');
  }

  onPrintCaptureFailed(error: unknown): void {
    this.failPrintCapture(error instanceof Error ? error.message : 'the document could not be rendered');
  }

  private failPrintCapture(message: string): void {
    if (this.printCaptureHandled) return;
    this.printCaptureHandled = true;
    this.clearPrintCapture();
    this.finishPdfExport({ error: true, message: `Could not make the PDF: ${message}` });
    this.statusMessage.set(`Print failed: ${message}`);
  }

  private clearPrintCapture(): void {
    if (this.printCaptureTimer !== null) {
      clearTimeout(this.printCaptureTimer);
      this.printCaptureTimer = null;
    }
    this.printProgress.set(null);
    this.printCapture.set(null);
  }

  // Warm mdPreviewUrlCache for every relative image the markdown references.
  // Best-effort: anything unreadable keeps its relative src and prints broken,
  // matching how the visible preview treats it.
  private async warmMarkdownImageCaches(markdown: string): Promise<void> {
    const documentPath = this.currentMarkdownPath;
    if (!documentPath || !window.mdzipStudio?.readMarkdownAsset) return;
    const seen = new Set<string>();
    for (const ref of this.extractMarkdownImageRefs(markdown)) {
      const archivePath = this.toArchiveAssetPath(ref);
      if (!archivePath || seen.has(archivePath) || this.mdPreviewUrlCache.has(archivePath)) continue;
      seen.add(archivePath);
      const imageBytes = await this.readRelativeImageBytes(documentPath, archivePath);
      if (!imageBytes) continue;
      this.mdPreviewUrlCache.set(
        archivePath,
        URL.createObjectURL(new Blob([imageBytes as BlobPart], { type: this.imageMimeType(archivePath) }))
      );
    }
  }

  private async buildDocumentBytes(archive: MDZipArchive): Promise<Uint8Array> {
    // For lazy-loaded .mdz archives (no document content extracted), the original
    // Bytes are the safe fallback and avoid saving a package of empty documents.
    const base = this.latestWorkspaceBytes()
      ?? (archive.documents.every(d => !d.content) ? this.workspaceBytes() : null);
    // Patch the current manifest into the bytes so Internals-tab edits survive
    // even when the bytes came from the editor or straight from disk.
    if (base) return this.patchManifestIntoBytes(base, archive);
    return this.buildFreshArchiveBytes(archive);
  }

  private async patchManifestIntoBytes(bytes: Uint8Array, archive: MDZipArchive): Promise<Uint8Array> {
    const current = await (await MdzArchiveCore.open(bytes)).readManifest();
    const result = await MdzArchiveCore.updateFiles(bytes, [], [], {
      manifest: this.toMdzManifest(archive, current),
    });
    return new Uint8Array(await result.blob.arrayBuffer());
  }

  private async buildFreshArchiveBytes(
    archive: MDZipArchive,
    extraFiles: readonly { path: string; bytes: Uint8Array }[] = []
  ): Promise<Uint8Array> {
    // The packer rejects a manifest entry point that isn't one of the packed
    // files (ERR_PACK_ENTRYPOINT_MISSING). Fall back to the first document when
    // the manifest's entry point doesn't match any document name.
    const documentNames = archive.documents.map((document) => document.name);
    const entryPoint = documentNames.includes(archive.manifest.entryPoint)
      ? archive.manifest.entryPoint
      : documentNames[0] ?? archive.manifest.entryPoint;
    const manifest = this.toMdzManifest(archive);
    manifest.entryPoint = entryPoint;
    const result = await MdzPackagerCore.buildArchive(
      [
        ...archive.documents.map((document) => ({
          path: document.name,
          text: document.content,
        })),
        // Binary assets (e.g. images pulled in when converting a .md). DEFAULT_FILTERS
        // already includes common image extensions, so these survive packing.
        ...extraFiles.map((file) => ({ path: file.path, data: file.bytes })),
        {
          path: 'manifest.json',
          text: JSON.stringify(manifest, null, 2),
        },
      ],
      archive.name,
      {
        createIndex: archive.documents.length === 0,
        mapFiles: true,
        // Keep the defaults, plus the exact paths of any explicitly-provided
        // assets so they survive even if their extension isn't a default filter.
        filters: extraFiles.length
          ? [...MdzPackagerCore.DEFAULT_FILTERS, ...extraFiles.map((file) => file.path)]
          : MdzPackagerCore.DEFAULT_FILTERS,
        title: archive.name,
        mode: archive.mode,
        entryPoint,
      }
    );
    return new Uint8Array(await result.blob.arrayBuffer());
  }

  // ── Embedding loose images when converting Markdown → MDZip ────────────────
  // A plain .md keeps images as sibling files on disk. When converting to a
  // self-contained .mdz we read those siblings and pack them at archive paths
  // that match the existing relative links (so no link rewriting is needed).

  // Image references in text: `![](path)` (brackets in the alt text too),
  // HTML `<img src>` and reference-style `![alt][label]`, outside code.
  private extractMarkdownImageRefs(markdown: string): string[] {
    return findImageSources(markdown).map((image) => image.src);
  }

  // Normalize a relative reference to an archive-relative path, or null if it is
  // absolute, a URL/scheme, or escapes the archive root (`..`).
  private toArchiveAssetPath(ref: string): string | null {
    let path = ref.trim().split(/[?#]/)[0];
    if (!path) return null;
    if (path.startsWith('/') || path.startsWith('\\') || /^[a-z][a-z0-9+.-]*:/i.test(path)) return null;
    try { path = decodeURI(path); } catch { /* use as-is */ }
    path = path.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
    if (!path || path.split('/').some((segment) => segment === '..')) return null;
    return path;
  }

  private resolveArchiveAssetRef(ref: string, baseDir: string): string | null {
    let path = ref.trim().split(/[?#]/)[0];
    if (!path) return null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(path)) return null;
    try { path = decodeURIComponent(path); } catch { /* use as-is */ }
    path = path.replace(/\\/g, '/');

    const source = path.startsWith('/') ? path.slice(1) : `${baseDir}${path}`;
    const out: string[] = [];
    for (const segment of source.split('/')) {
      if (!segment || segment === '.') continue;
      if (segment === '..') {
        if (out.length === 0) return null;
        out.pop();
      } else {
        out.push(segment);
      }
    }
    return out.length > 0 ? out.join('/') : null;
  }

  private async correctWorkspaceOrphansForHtmlImages(snapshot: MdzipWorkspaceSnapshot): Promise<void> {
    if (snapshot.sourceFormat !== 'mdz') return;

    const editor = this.workspaceEditor as unknown as {
      view?: {
        workspace?: {
          liveOrphanedPaths?: string[] | null;
          readPathBytes?: (archivePath: string) => Promise<Uint8Array | undefined>;
        };
        render?: () => void;
      };
    } | undefined;
    const workspace = editor?.view?.workspace;
    if (!workspace) return;

    const run = ++this.orphanCorrectionRun;
    const refs = new Set<string>();
    const collectRefs = (text: string, documentPath: string, into: Set<string>) => {
      const baseDir = documentPath.includes('/')
        ? documentPath.slice(0, documentPath.lastIndexOf('/') + 1)
        : '';
      for (const ref of this.extractMarkdownImageRefs(text)) {
        const resolved = this.resolveArchiveAssetRef(ref, baseDir);
        // Paths match case-sensitively after NFC (spec 1.2.0 §5.4.1), as in the editor.
        if (resolved) into.add(nfc(resolved));
      }
    };

    // The open document contributes its live editor text…
    if (snapshot.currentPathType === 'markdown') {
      collectRefs(snapshot.currentText, snapshot.currentPath, refs);
    }
    // …and every other markdown document is read from the archive (cached per
    // path; those texts only change through structural edits, which clear the
    // cache in onWorkspaceChanged). Without the full scan, an image referenced
    // only from another document would be flagged as an orphan.
    for (const entry of snapshot.content.paths) {
      if (entry.isImage || !/\.(?:md|markdown)$/i.test(entry.path)) continue;
      if (entry.path === snapshot.currentPath) continue;
      let cached = this.orphanRefsByPath.get(entry.path);
      if (!cached) {
        const bytes = await workspace.readPathBytes?.(entry.path);
        if (this.orphanCorrectionRun !== run) return; // superseded by a newer pass
        cached = new Set<string>();
        if (bytes) collectRefs(new TextDecoder().decode(bytes), entry.path, cached);
        this.orphanRefsByPath.set(entry.path, cached);
      }
      for (const ref of cached) refs.add(ref);
    }

    const cover = (snapshot.workspace.manifest as { cover?: unknown } | null | undefined)?.cover;
    if (typeof cover === 'string') {
      const resolved = this.resolveArchiveAssetRef(cover, '');
      if (resolved) refs.add(nfc(resolved));
    }

    const nextOrphans = snapshot.content.paths
      .filter((entry) => entry.isImage && !refs.has(nfc(entry.path)))
      .map((entry) => entry.path);

    // Host-side bridge until @mdzip/core-js/@mdzip/editor include raw HTML
    // <img src> references in their orphan analysis. Always seed the editor's
    // live orphan state, even before it has analyzed anything itself: the nav
    // pane's lazy ensureOrphanedAssetsAnalyzed() only runs while that state is
    // null, so seeding both corrects the badges and stops the editor's
    // markdown-only analysis from overwriting them afterwards.
    const existingOrphans = workspace.liveOrphanedPaths ?? null;
    const nextKey = nextOrphans.map((path) => path.toLowerCase()).sort().join('\n');
    if (existingOrphans !== null
      && existingOrphans.map((path) => path.toLowerCase()).sort().join('\n') === nextKey) {
      return;
    }
    workspace.liveOrphanedPaths = nextOrphans;
    editor?.view?.render?.();
  }

  private applyStudioHtmlTagHighlightToEditor(): void {
    const editor = this.workspaceEditor as unknown as {
      view?: { cmEditor?: EditorView };
    } | undefined;
    const cmEditor = editor?.view?.cmEditor;
    if (!cmEditor || this.htmlTagHighlightAppliedEditors.has(cmEditor)) return;

    cmEditor.dispatch({
      effects: StateEffect.appendConfig.of(studioHtmlTagMarkerHighlight),
    });
    this.htmlTagHighlightAppliedEditors.add(cmEditor);
  }

  private scheduleStudioHtmlTagHighlight(): void {
    this.applyStudioHtmlTagHighlightToEditor();
    requestAnimationFrame(() => this.applyStudioHtmlTagHighlightToEditor());
  }

  private dataUriToBytes(dataUri: string): Uint8Array | null {
    const comma = dataUri.indexOf(',');
    if (comma < 0) return null;
    try {
      const binary = atob(dataUri.slice(comma + 1));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes;
    } catch {
      return null;
    }
  }

  // Drop both relative-image caches, revoking the preview's blob: object URLs so
  // they don't leak. Call whenever the document (or its on-disk path) changes.
  private clearMdAssetCaches(): void {
    for (const url of this.mdPreviewUrlCache.values()) {
      if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    }
    this.mdPreviewUrlCache.clear();
    this.mdAssetCache.clear();
  }

  // Read a document-relative image's bytes via Electron, reusing the preview's
  // data-URI cache. Returns null outside the desktop shell or if unreadable.
  private async readRelativeImageBytes(documentPath: string, archivePath: string): Promise<Uint8Array | null> {
    const cached = this.mdAssetCache.get(archivePath);
    if (cached) return this.dataUriToBytes(cached);
    const read = window.mdzipStudio?.readMarkdownAsset;
    if (!read) return null;
    try {
      const result = await read({ documentPath, relativePath: archivePath });
      if (!result?.dataUri) return null;
      this.mdAssetCache.set(archivePath, result.dataUri);
      return this.dataUriToBytes(result.dataUri);
    } catch {
      return null;
    }
  }

  // Gather embeddable sibling images referenced by a Markdown document so a
  // conversion can pack them. Desktop-only; best-effort (skips anything it can't
  // read, leaving its link untouched). Keyed by archive path so duplicates and
  // already-embedded references collapse.
  private async collectMarkdownImages(markdown: string): Promise<{ path: string; bytes: Uint8Array }[]> {
    const documentPath = this.currentMarkdownPath;
    if (!documentPath || !window.mdzipStudio?.readMarkdownAsset) return [];
    const seen = new Set<string>();
    const collected: { path: string; bytes: Uint8Array }[] = [];
    for (const ref of this.extractMarkdownImageRefs(markdown)) {
      const archivePath = this.toArchiveAssetPath(ref);
      if (!archivePath || seen.has(archivePath)) continue;
      seen.add(archivePath);
      const bytes = await this.readRelativeImageBytes(documentPath, archivePath);
      if (bytes) collected.push({ path: archivePath, bytes });
    }
    return collected;
  }

  private async rebuildWorkspaceBytes(): Promise<void> {
    const archive = this.currentArchive();
    if (!archive) { this.workspaceBytes.set(null); return; }
    if (this.sourceFormat() === 'markdown') return; // editor manages its own state
    // Skip rebuild for lazy-loaded .mdz archives where no document content has been extracted.
    // The original bytes (already in workspaceBytes) remain the correct representation.
    if (archive.documents.every(d => !d.content)) return;
    this.workspaceBytes.set(await this.buildFreshArchiveBytes(archive));
  }

  exportDraft(): void {
    const archive = this.currentArchive();
    if (!archive) return;

    const blob = new Blob([JSON.stringify(archive, null, 2)], { type: 'application/json' });
    this.downloadBlob(blob, `${this.toSafeFilename(archive.name)}.mdzip.json`, 'application/json');
    this.statusMessage.set(`Exported ${archive.name} draft`);
  }

  private downloadBlob(blob: Blob, filename: string, type: string): void {
    const typedBlob = blob.type === type ? blob : new Blob([blob], { type });
    const url = URL.createObjectURL(typedBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  private bytesToBlob(bytes: Uint8Array, type: string): Blob {
    const buffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    return new Blob([buffer], { type });
  }

  addDocument(): void {
    if (!this.currentArchive()) return;
    const nextNumber = this.documents().length + 1;
    const document: Document = {
      id: crypto.randomUUID(),
      name: `document-${nextNumber}.md`,
      content: `# Document ${nextNumber}\n\n`,
      modified: new Date(),
    };
    this.archiveService.addDocument(document);
    this.selectedDocumentId.set(document.id);
    this.latestWorkspaceBytes.set(null);
    this.saveValidationState.set('unchecked');
    this.bumpWorkspaceRevision();
    this.statusMessage.set(`Added ${document.name}`);
  }

  updateSelectedDocument(content: string): void {
    const document = this.selectedDocument();
    if (!document) return;
    this.archiveService.updateDocument(document.id, content);
    this.latestWorkspaceBytes.set(null);
    this.saveValidationState.set('unchecked');
    this.bumpWorkspaceRevision();
  }

  removeSelectedDocument(): void {
    const document = this.selectedDocument();
    if (!document) return;
    this.archiveService.removeDocument(document.id);
    this.selectedDocumentId.set(this.documents()[0]?.id ?? null);
    this.latestWorkspaceBytes.set(null);
    this.saveValidationState.set('unchecked');
    this.bumpWorkspaceRevision();
    this.statusMessage.set(`Deleted ${document.name}`);
  }

  selectDocument(id: string): void {
    this.selectedDocumentId.set(id);
  }

  addAsset(): void {
    if (!this.currentArchive()) return;
    if (this.sourceFormat() === 'markdown') {
      // Sync current markdown text into the archive document before upgrading to .mdz
      const currentBytes = this.latestWorkspaceBytes() ?? this.workspaceBytes();
      if (currentBytes) {
        const doc = this.archiveService.documents()[0];
        if (doc) {
          this.archiveService.updateDocument(doc.id, new TextDecoder().decode(currentBytes));
        }
      }
      this.sourceFormat.set('mdz');
      this.latestWorkspaceBytes.set(null);
    }
    this.assetInput?.nativeElement.click();
  }

  async onAssetFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length || !this.currentArchive()) return;

    for (const file of files) {
      const previewUrl = file.type.startsWith('image/')
        ? URL.createObjectURL(file)
        : undefined;
      this.archiveService.addAsset({
        id: crypto.randomUUID(),
        name: `images/${file.name}`,
        type: file.type || 'application/octet-stream',
        size: file.size,
        previewUrl,
      });
    }
    this.latestWorkspaceBytes.set(null);
    this.saveValidationState.set('unchecked');
    this.bumpWorkspaceRevision();
    this.statusMessage.set(`Added ${files.length} file${files.length > 1 ? 's' : ''}`);
  }

  selectAsset(id: string): void {
    this.selectedAssetId.set(id);
  }

  removeAsset(id: string): void {
    this.archiveService.removeAsset(id);
    this.latestWorkspaceBytes.set(null);
    this.bumpWorkspaceRevision();
    this.statusMessage.set('Deleted media');
  }

  onDeleteAsset(event: MouseEvent, id: string): void {
    event.stopPropagation();
    this.removeAsset(id);
  }

  onImageDestinationDialogVisibleChange(visible: boolean): void {
    this.imageDestinationDialogOpen.set(visible);
    if (!visible && this.pendingMarkdownImageDestination === null) {
      this.clearPendingMarkdownImage();
    }
  }

  cancelImageDestination(): void {
    this.clearPendingMarkdownImage();
    this.imageDestinationDialogOpen.set(false);
  }

  // Insert AGENTS.md / README.md (issue #12), matching mdzip-vscode's
  // mdzip.addAgentsGuide: a single fixed, bundled template per file, added or
  // (with confirmation) replaced in the current .mdz — never silently
  // overwritten. Unlike vscode's version, this doesn't require the document
  // to already be saved to disk first: it edits the in-memory workspace and
  // marks it dirty, consistent with how New/Pack Folder leave a document
  // unsaved for the user to commit with Ctrl+S.
  insertAgentsGuide(): void {
    void this.insertTemplateFile('agents');
  }

  insertReadme(): void {
    void this.insertTemplateFile('readme');
  }

  // Insert Word Template: Pandoc's own Word styles as styles/reference.docx,
  // named in the manifest (pandoc.referenceDoc) so Export as Word uses them.
  // You change the styles in Word; the notice says how.
  insertWordTemplate(): void {
    void this.insertTemplateFile('word');
  }

  private async insertTemplateFile(kind: TemplateFileKind): Promise<void> {
    if (!this.canInsertTemplateFile()) return;

    if (this.sourceFormat() !== 'mdz') {
      // No archive to add a second file into yet — offer the fix instead of a
      // dead end. confirmConvertToMdz()/cancelConvertToMdz() pick this back up.
      this.pendingInsertTemplateAfterConvert = kind;
      this.openConvertDialog();
      return;
    }

    await this.flushWorkspaceEdits();
    const bytes = this.latestWorkspaceBytes() ?? this.workspaceBytes();
    if (!bytes) return;

    const { path } = TEMPLATE_FILES[kind];
    let alreadyExists: boolean;
    let existingStyles: string | null = null;
    try {
      const opened = await MdzArchiveCore.open(bytes);
      const has = (target: string) => opened.listPaths().some((entry) => entry.toLowerCase() === target.toLowerCase());
      alreadyExists = has(path);
      if (kind === 'word') {
        // Styles the manifest already names count too, if they're there.
        const named = manifestReferenceDoc(await opened.readManifest());
        existingStyles = named && has(named) ? named : alreadyExists ? path : null;
        alreadyExists = existingStyles !== null;
      }
    } catch (error) {
      this.statusMessage.set(`Could not read archive: ${error instanceof Error ? error.message : 'unknown error'}`);
      return;
    }

    if (alreadyExists) {
      this.pendingInsertTemplate = kind;
      this.pendingInsertTemplateKind.set(kind);
      this.existingWordStyles.set(existingStyles);
      this.insertTemplateDialogOpen.set(true);
      return;
    }

    await this.performInsertTemplate(kind, bytes, false, false);
  }

  // Converts the current Markdown document to MDZip in memory (self-contained:
  // unlike convertPendingMarkdownToMdz, this doesn't depend on a conversion
  // context supplied by the embedded editor's own "Convert" affordance, so it
  // can be triggered from the File menu). Mirrors performSave's Save-As
  // markdown→mdz branch: same buildFreshArchiveBytes + embedded-images path,
  // just without writing to disk.
  private async convertMarkdownToMdzInMemory(): Promise<boolean> {
    const archive = this.currentArchive();
    if (!archive || this.sourceFormat() !== 'markdown') return false;
    try {
      await this.flushWorkspaceEdits();
      const markdownBytes = this.latestWorkspaceBytes() ?? this.workspaceBytes();
      const markdown = this.asMarkdown(
        markdownBytes ? new TextDecoder().decode(markdownBytes) : (archive.documents[0]?.content ?? '')
      );
      const embeddedImages = await this.collectMarkdownImages(markdown);
      const convertedArchive: MDZipArchive = {
        ...archive,
        documents: archive.documents.map((document, index) =>
          index === 0 ? { ...document, content: markdown } : document
        ),
      };
      const bytes = await this.buildFreshArchiveBytes(convertedArchive, embeddedImages);
      // The old .md path no longer matches this content/format — same as
      // convertPendingMarkdownToMdz, force a Save As next time.
      this.archiveService.currentArchive.update((current) => (current ? { ...current, path: undefined } : current));
      this.sourceFormat.set('mdz');
      this.startLayout.set(this.currentLayout());
      this.workspaceBytes.set(bytes);
      this.latestWorkspaceBytes.set(bytes);
      this.markUnsavedAfterReload();
      return true;
    } catch (error) {
      this.statusMessage.set(`Could not convert to MDZip: ${error instanceof Error ? error.message : 'unknown error'}`);
      return false;
    }
  }

  private async convertThenInsertTemplate(kind: TemplateFileKind, downloadWebImages = false): Promise<void> {
    if (!await this.convertMarkdownToMdzInMemory()) return;
    const bytes = this.latestWorkspaceBytes() ?? this.workspaceBytes();
    if (!bytes) return;
    // A document that was just converted from Markdown can't already contain
    // AGENTS.md/README.md, so no need to re-check and possibly prompt again.
    await this.performInsertTemplate(kind, bytes, false, true);
    if (downloadWebImages) await this.runWebImageDownload();
  }

  private async performInsertTemplate(
    kind: TemplateFileKind,
    bytes: Uint8Array,
    replacing: boolean,
    converted: boolean
  ): Promise<void> {
    const archive = this.currentArchive();
    if (!archive) return;
    const { path, assetUrl } = TEMPLATE_FILES[kind];
    let wordCommand: string | null = null;
    try {
      let nextBytes: Uint8Array;
      if (kind === 'word') {
        const template = await this.wordTemplateContent();
        if (!template) return;
        wordCommand = template.command;
        // The manifest keeps every field it has; this adds pandoc.referenceDoc.
        const manifest = (await (await MdzArchiveCore.open(bytes)).readManifest()) ?? {};
        const pandoc = (manifest as { pandoc?: Record<string, unknown> }).pandoc ?? {};
        const result = await MdzArchiveCore.updateFiles(bytes, [{ path, content: template.bytes }], [], {
          manifest: { ...manifest, pandoc: { ...pandoc, referenceDoc: path } } as MdzManifest,
        });
        nextBytes = new Uint8Array(await result.blob.arrayBuffer());
      } else {
        const response = await fetch(assetUrl!, { cache: 'no-store' });
        if (!response.ok) throw new Error(`Could not load ${assetUrl}`);
        const content = await response.text();
        const result = await MdzArchiveCore.addFile(bytes, path, content);
        nextBytes = new Uint8Array(await result.blob.arrayBuffer());
      }
      // Route through the same full reopen every other bytes-replacing action
      // uses (Open/New/Pack Folder/post-save) instead of poking workspaceBytes
      // directly, so the nav tree, ArchiveService's document/asset lists, and
      // the embedded editor's own state all stay consistent with the new file
      // — not just the raw bytes. Preserves the archive's current name/path
      // (this isn't a new document) and whatever nav-pane visibility is
      // already showing (no unrequested layout change).
      const name = archive.path ? this.recentFileName(archive.path) : `${this.toSafeFilename(archive.name)}.mdz`;
      this.isLoading.set(true);
      await this.yieldForPaint();
      this.keepLayoutOnReopen = true;
      await this.openDocumentBytes(nextBytes, name, archive.path, false, false, this.navigationActive());
      this.markUnsavedAfterReload();
      this.statusMessage.set(
        converted
          ? `Converted to MDZip and added ${path} — not saved yet`
          : `${replacing ? 'Replaced' : 'Added'} ${path}`
      );
      if (kind === 'word') this.wordTemplateNotice.set({ kind: 'added', path, command: wordCommand });
    } catch (error) {
      this.isLoading.set(false);
      this.statusMessage.set(`Could not insert ${path}: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }

  confirmInsertTemplate(): void {
    const kind = this.pendingInsertTemplate;
    this.insertTemplateDialogOpen.set(false);
    if (!kind) return;
    const bytes = this.latestWorkspaceBytes() ?? this.workspaceBytes();
    this.pendingInsertTemplate = null;
    if (!bytes) return;
    void this.performInsertTemplate(kind, bytes, true, false);
  }

  cancelInsertTemplate(): void {
    this.insertTemplateDialogOpen.set(false);
    this.pendingInsertTemplate = null;
  }

  // Pandoc's own Word styles, from the main process; null (and the notice
  // says why) when Pandoc isn't ready or failed.
  private async wordTemplateContent(): Promise<{ bytes: Uint8Array; command: string | null } | null> {
    const make = window.mdzipStudio?.wordTemplate;
    if (!make) {
      this.wordTemplateNotice.set({ kind: 'error', message: 'Insert Word Template needs the desktop app (it uses Pandoc).', fix: null });
      return null;
    }
    const result = await make();
    if (result.error || !result.bytes) {
      this.wordTemplateNotice.set({ kind: 'error', message: result.message ?? "Couldn't make the Word template.", fix: result.fix ?? null });
      return null;
    }
    // With the same samples as a template made from a Word document (lists
    // included, which Pandoc's lacks), and marked as current Word, so Word
    // doesn't open it in Compatibility Mode.
    const bytes = new Uint8Array(result.bytes);
    return { bytes: stylesOnlyCopy(bytes) ?? markAsCurrentWord(bytes), command: result.command ?? null };
  }

  onInsertTemplateDialogVisibleChange(visible: boolean): void {
    this.insertTemplateDialogOpen.set(visible);
    if (!visible) this.pendingInsertTemplate = null;
  }

  confirmConvertToMdz(): void {
    // Capture pending context synchronously, before closing the dialog (whose
    // visibleChange would otherwise clear it).
    const insertAfterConvert = this.pendingInsertTemplateAfterConvert;
    this.pendingInsertTemplateAfterConvert = null;
    const fromMenu = this.convertFromMenuForWebImages;
    this.convertFromMenuForWebImages = false;
    const downloadWebImages = this.convertWebImageCount() > 0 && this.convertDownloadWebImages();
    if (insertAfterConvert) {
      void this.convertThenInsertTemplate(insertAfterConvert, downloadWebImages);
      this.convertDialogOpen.set(false);
      return;
    }
    if (fromMenu) {
      // File > Download Web Images… on a .md: convert, then download.
      this.convertDialogOpen.set(false);
      void (async () => {
        if (!await this.convertMarkdownToMdzInMemory()) return;
        this.statusMessage.set('Converted to MDZip · not saved yet');
        if (downloadWebImages) await this.runWebImageDownload(this.latestWorkspaceBytes() ?? undefined);
      })();
      return;
    }
    if (this.mermaidFile()) {
      // The editor's own conversion would keep the bare source as the page.
      this.clearPendingMarkdownImage();
      this.convertDialogOpen.set(false);
      void this.convertMarkdownToMdzInMemory().then((converted) => {
        if (!converted) return;
        this.navigationActive.set(true);
        this.postConvertStatus = 'Converted to MDZip · not saved yet — use Save to write it to disk';
        this.statusMessage.set(this.postConvertStatus);
      });
      return;
    }
    void this.convertPendingMarkdownToMdz(true, downloadWebImages);
    this.convertDialogOpen.set(false);
  }

  cancelConvertToMdz(): void {
    this.convertDialogOpen.set(false);
    this.pendingInsertTemplateAfterConvert = null;
    this.convertFromMenuForWebImages = false;
    this.clearPendingMarkdownImage();
  }

  onConvertDialogVisibleChange(visible: boolean): void {
    this.convertDialogOpen.set(visible);
    // Dismissed (X / Esc) without confirming — drop the pending conversion.
    if (!visible) {
      this.pendingInsertTemplateAfterConvert = null;
      this.convertFromMenuForWebImages = false;
      this.clearPendingMarkdownImage();
    }
  }

  // The Convert dialog, with a line for the document's web images when it has
  // any (counted from its text; nothing is fetched).
  private openConvertDialog(): void {
    this.convertWebImageCount.set(0);
    this.convertDownloadWebImages.set(window.mdzipStudio?.remoteImagesOn?.() ?? true);
    this.convertDialogOpen.set(true);
    if (!window.mdzipStudio?.fetchWebImage) return;
    const scan = ++this.convertWebImageScan;
    void (async () => {
      const snapshot = await this.workspaceEditor?.flush();
      const bytes = snapshot ? new Uint8Array(await snapshot.bytes.arrayBuffer()) : (this.latestWorkspaceBytes() ?? this.workspaceBytes());
      if (scan !== this.convertWebImageScan || !bytes) return;
      this.convertWebImageCount.set(scanMarkdownWebImages(new TextDecoder().decode(bytes)).urls.length);
    })();
  }

  // ── Images from the web (studio#45) ────────────────────────────────────────
  // File > Download Web Images…: an .mdz gets the offer; a .md gets the Convert
  // dialog with the download ticked, since its images need an archive to go in.
  async downloadWebImages(): Promise<void> {
    const archive = this.currentArchive();
    if (!archive || this.readOnly() || this.readerView()) return;
    if (!window.mdzipStudio?.fetchWebImage) {
      this.statusMessage.set('Downloading images needs the desktop app');
      return;
    }
    if (this.sourceFormat() !== 'mdz') {
      await this.flushWorkspaceEdits();
      const bytes = this.latestWorkspaceBytes() ?? this.workspaceBytes();
      const scan = scanMarkdownWebImages(bytes ? new TextDecoder().decode(bytes) : '');
      if (!scan.urls.length) {
        this.statusMessage.set(this.noWebImagesMessage(scan.badges.length));
        return;
      }
      this.convertFromMenuForWebImages = true;
      this.openConvertDialog();
      this.convertDownloadWebImages.set(true);
      return;
    }
    await this.offerWebImages();
  }

  private noWebImagesMessage(badges: number): string {
    return badges
      ? 'This document has no images from the web to download (status badges stay links)'
      : 'This document has no images from the web';
  }

  // Asks whether to download the document's web images, if it has any. `quiet`:
  // say nothing when it has none (after Save As, Pack Folder and Import).
  private async offerWebImages(bytes?: Uint8Array, quiet = false): Promise<void> {
    const archive = this.currentArchive();
    if (!archive || !window.mdzipStudio?.fetchWebImage || this.readOnly()) return;
    try {
      if (!bytes) {
        await this.flushWorkspaceEdits();
        bytes = await this.buildDocumentBytes(archive);
      }
      const scan = await scanArchiveWebImages(bytes);
      if (!scan.urls.length) {
        if (!quiet) this.statusMessage.set(this.noWebImagesMessage(scan.badges.length));
        return;
      }
      this.webImagesOffer.set({ count: scan.urls.length, badges: scan.badges.length });
    } catch (error) {
      if (!quiet) this.statusMessage.set(`Could not read the document: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }

  confirmWebImagesOffer(): void {
    this.webImagesOffer.set(null);
    void this.runWebImageDownload();
  }

  cancelWebImageDownload(): void {
    this.webImageRun?.cancel();
  }

  // Downloads the web images of `source` (default: the open .mdz as it is now)
  // into it, then reopens the result, unsaved. Undo in the result dialog goes
  // back to `source`.
  private async runWebImageDownload(source?: Uint8Array): Promise<void> {
    const archive = this.currentArchive();
    const bridge = window.mdzipStudio;
    if (!archive || !bridge?.fetchWebImage || this.webImageRun) return;
    let bytes = source;
    let result: MdzipWebImageDownloadResult;
    try {
      if (!bytes) {
        await this.flushWorkspaceEdits();
        bytes = await this.buildDocumentBytes(archive);
      }
      this.webImagesProgress.set({ done: 0, total: 0 });
      this.webImageRun = startWebImageDownload(bytes, bridge, {
        recordSources: this.webImagesRecordSources(),
        onProgress: (progress) => this.ngZone.run(() => this.webImagesProgress.set(progress)),
      });
      result = await this.webImageRun.result;
    } catch (error) {
      this.statusMessage.set(`Could not download the images: ${error instanceof Error ? error.message : 'unknown error'}`);
      return;
    } finally {
      this.webImageRun = null;
      this.webImagesProgress.set(null);
    }
    if (result.canceled) {
      this.statusMessage.set("Download canceled · the document wasn't changed");
      return;
    }
    const name = archive.path ? this.recentFileName(archive.path) : `${this.toSafeFilename(archive.name)}.mdz`;
    const added = result.added.length;
    if (added) {
      this.webImagesUndo = { bytes, name, path: archive.path, dirty: this.isDirty(), navigation: this.navigationActive() };
      this.isLoading.set(true);
      await this.yieldForPaint();
      this.keepLayoutOnReopen = true;
      await this.openDocumentBytes(result.bytes, name, archive.path, false, false, this.navigationActive());
      this.markUnsavedAfterReload();
      this.statusMessage.set(`Added ${imageCount(added)} from the web · not saved yet`);
    }
    this.webImagesResult.set({
      summary: webImageResultSummary(result),
      added,
      failed: result.failed.map((item) => ({
        url: item.url,
        short: shortImageUrl(item.url),
        reason: webImageFailureText(item.reason, item.status),
      })),
      canUndo: added > 0,
    });
  }

  async undoWebImageDownload(): Promise<void> {
    const undo = this.webImagesUndo;
    this.closeWebImagesResult();
    if (!undo) return;
    this.isLoading.set(true);
    await this.yieldForPaint();
    this.keepLayoutOnReopen = true;
    await this.openDocumentBytes(undo.bytes, undo.name, undo.path, false, false, undo.navigation);
    if (undo.dirty) this.markUnsavedAfterReload();
    else this.markClean();
    this.statusMessage.set('Undid the image download');
  }

  closeWebImagesResult(): void {
    this.webImagesResult.set(null);
    this.webImagesUndo = null;
  }

  chooseMarkdownImageDestination(destination: 'same' | 'subfolder'): void {
    if (!this.canWriteLinkedMarkdownImage()) {
      this.statusMessage.set('Save the Markdown file before adding a linked image');
      return;
    }
    if (destination === 'subfolder' && !this.isValidImageSubfolder()) {
      this.statusMessage.set('Enter a valid subfolder name');
      return;
    }

    this.pendingMarkdownImageDestination = destination;
    this.imageDestinationDialogOpen.set(false);
    const action = this.pendingConversionAction;
    if (action?.kind === 'image-file') {
      void this.finishPendingMarkdownImage(action.file);
    } else {
      this.markdownImageInput?.nativeElement.click();
    }
  }

  convertMarkdownForImage(): void {
    this.pendingMarkdownImageDestination = 'mdz';
    this.imageDestinationDialogOpen.set(false);
    void this.convertPendingMarkdownToMdz();
  }

  async onMarkdownImageSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      this.clearPendingMarkdownImage();
      return;
    }
    await this.finishPendingMarkdownImage(file);
  }

  private async finishPendingMarkdownImage(file: File): Promise<void> {
    const destination = this.pendingMarkdownImageDestination;
    try {
      if (!file.type.startsWith('image/') && !/\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(file.name)) {
        throw new Error('Choose an image file.');
      }
      if (destination === 'same' || destination === 'subfolder') {
        await this.writeLinkedMarkdownImage(
          file,
          destination === 'subfolder' ? this.imageSubfolder().trim() : ''
        );
      }
    } catch (error) {
      this.statusMessage.set(error instanceof Error ? error.message : 'Could not add image');
    } finally {
      this.clearPendingMarkdownImage();
    }
  }

  private async writeLinkedMarkdownImage(file: File, relativeDirectory: string): Promise<void> {
    const documentPath = this.currentArchive()?.path;
    const writeImage = window.mdzipStudio?.writeMarkdownImage;
    if (!documentPath || !writeImage) {
      throw new Error('Save the Markdown file before adding a linked image.');
    }

    // The same Markdown-vs-HTML / alt text / size / alignment choice a .mdz gets.
    // Asked before writing, so cancelling leaves nothing on disk.
    const context = this.pendingConversionContext;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const decision = await context?.promptImageInsert({
      bytes,
      fileName: file.name || 'image',
      altText: this.markdownImageAlt(file.name),
    });
    if (!context || !decision) {
      return;
    }

    const result = await writeImage({
      documentPath,
      relativeDirectory,
      fileName: file.name || 'image',
      bytes: Array.from(bytes),
    });
    if (!await this.insertPendingMarkdown(
      context.formatImageInsert(this.markdownImageSrc(result.relativePath), decision)
    )) {
      throw new Error('The image was saved, but its Markdown link could not be inserted.');
    }
    this.statusMessage.set(`Added ${result.relativePath}`);
  }

  private async insertPendingMarkdown(text: string): Promise<boolean> {
    return await this.pendingConversionContext?.insertMarkdown(text) ?? false;
  }

  private async convertPendingMarkdownToMdz(revealNav = false, downloadWebImages = false): Promise<void> {
    const context = this.pendingConversionContext;
    const editor = this.workspaceEditor;
    // Read first: the editor's own conversion goes back to the starting layout.
    const layout = this.currentLayout();
    let convertedBytes: Uint8Array | null = null;
    try {
      // Capture the current Markdown first so we can embed its loose relative
      // images as archive assets once it becomes an .mdz.
      const preSnapshot = await editor?.flush();
      const markdown = preSnapshot ? new TextDecoder().decode(await preSnapshot.bytes.arrayBuffer()) : '';
      const embeddedImages = markdown ? await this.collectMarkdownImages(markdown) : [];

      if (!context || !editor || !await context.convertToMdz()) {
        throw new Error('Could not convert this document to MDZip.');
      }

      // Pack the document's pre-existing relative images so their links resolve
      // inside the archive. Best-effort: a failed asset just keeps its old link.
      let embeddedCount = 0;
      for (const image of embeddedImages) {
        try {
          await editor.addAsset(image.path, image.bytes);
          embeddedCount++;
        } catch {
          /* leave this image's link as-is */
        }
      }

      const snapshot = await editor.flush();
      if (snapshot) {
        const bytes = new Uint8Array(await snapshot.bytes.arrayBuffer());
        convertedBytes = bytes;
        this.archiveService.currentArchive.update((archive) =>
          archive ? { ...archive, path: undefined } : archive
        );
        this.sourceFormat.set('mdz');
        this.startLayout.set(layout);
        this.workspaceBytes.set(bytes);
        this.latestWorkspaceBytes.set(bytes);
        this.latestWorkspaceSnapshot.set(null);
        this.markUnsavedAfterReload();
        // Reveal the file tree when the conversion was triggered by the nav button.
        if (revealNav) this.navigationActive.set(true);
      }
      const imagesNote = embeddedCount > 0
        ? ` — embedded ${embeddedCount} image${embeddedCount === 1 ? '' : 's'}`
        : '';
      // A converted archive lives in memory only until the user saves it.
      const convertedMessage = `Converted to MDZip${imagesNote} · not saved yet — use Save to write it to disk`;
      this.statusMessage.set(convertedMessage);
      // The post-conversion re-render fires a `changed` event that would
      // immediately overwrite this with "Viewing/Editing …". Hold the message
      // through that one programmatic change so the user actually sees it.
      this.postConvertStatus = convertedMessage;
    } catch (error) {
      this.statusMessage.set(error instanceof Error ? error.message : 'Could not add image');
    } finally {
      this.clearPendingMarkdownImage();
    }
    if (downloadWebImages && convertedBytes) await this.runWebImageDownload(convertedBytes);
  }

  private markdownImageAlt(fileName: string): string {
    return fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
  }

  private markdownImageSrc(relativePath: string): string {
    return relativePath
      .split('/')
      .map((segment) => encodeURIComponent(segment).replace(/[!'()*]/g, (character) =>
        `%${character.charCodeAt(0).toString(16).toUpperCase()}`
      ))
      .join('/');
  }

  private markdownImageReference(fileName: string, relativePath: string): string {
    const alt = this.markdownImageAlt(fileName).replace(/[[\]\\]/g, '\\$&');
    return `![${alt || 'image'}](${this.markdownImageSrc(relativePath)})`;
  }

  private clearPendingMarkdownImage(): void {
    this.pendingConversionAction = null;
    this.pendingConversionContext = null;
    this.pendingMarkdownImageDestination = null;
  }

  setAssetViewMode(mode: AssetViewMode): void {
    this.assetViewMode.set(mode);
  }

  // Manifest edits no longer invalidate workspace bytes or reload the editor:
  // the current manifest is patched into the bytes at save time
  // (patchManifestIntoBytes), so unsaved editor document edits survive.
  updateManifestField<K extends keyof Manifest>(key: K, value: Manifest[K]): void {
    this.archiveService.updateManifest({ [key]: value });
    if (key === 'mode') {
      this.archiveService.currentArchive.update((archive) =>
        archive ? { ...archive, mode: value as MDZipArchive['mode'] } : archive
      );
    }
    this.saveValidationState.set('unchecked');
  }

  updateDocumentTitle(value: string): void {
    this.archiveService.currentArchive.update((archive) =>
      archive
        ? {
            ...archive,
            name: value || 'Untitled Document',
          }
        : archive
    );
    this.saveValidationState.set('unchecked');
  }

  metadataField(key: string): string {
    const value = this.currentArchive()?.manifest.metadata?.[key];
    if (typeof value === 'string') return value;
    // Spec-shaped author is an object ({ name, email?, url? }); show the name.
    if (value && typeof value === 'object' && typeof (value as { name?: unknown }).name === 'string') {
      return (value as { name: string }).name;
    }
    return '';
  }

  updateMetadataField(key: string, value: string): void {
    const normalized = value.trim();
    const archive = this.currentArchive();
    const metadata = { ...(archive?.manifest.metadata ?? {}) };
    if (normalized) {
      metadata[key] = normalized;
    } else {
      delete metadata[key];
    }
    this.archiveService.updateManifest({ metadata });
    this.saveValidationState.set('unchecked');
  }

  onManifestEditorChange(change: ManifestEditorChange): void {
    switch (change.field) {
      case 'title':
        this.updateDocumentTitle(change.value);
        break;
      case 'author':
      case 'description':
        this.updateMetadataField(change.field, change.value);
        break;
      case 'mode':
      case 'entryPoint':
        this.updateManifestField(change.field, change.value);
        break;
    }
  }

  onWorkspaceChanged(event: MdzipWorkspaceChange): void {
    this.clearWorkspaceLoad();
    this.scheduleStudioHtmlTagHighlight();
    this.latestWorkspaceBytes.set(event.bytes);
    this.latestWorkspaceSnapshot.set(event.snapshot);
    this.syncManifestFromWorkspace(event.snapshot.workspace?.manifest);
    this.viewingMarkdown.set(isMarkdownPath(event.snapshot.currentPath));
    void this.refreshDocumentStyle(event.snapshot.workspace?.manifest, event.bytes);
    this.recomputeDocumentStats(event.snapshot);
    // Structural change: other documents' texts may have changed, so their
    // cached image-reference sets are stale.
    this.orphanRefsByPath.clear();
    void this.correctWorkspaceOrphansForHtmlImages(event.snapshot);
    // (changed) fires on load and on structural edits with an authoritative
    // snapshot, so keep isDirty in sync here too. (dirtyChanged only fires on
    // transitions, so on a clean load it wouldn't clear a stale value left over
    // from the previously open document — which showed a false unsaved dot.)
    this.isDirty.set(event.snapshot.dirty || this.unsavedAfterReload);
    this.saveValidationState.set('unchecked');
    // Preserve a just-set conversion message through the conversion's own
    // re-render (one-shot); normal "Viewing/Editing" resumes afterward.
    if (this.postConvertStatus !== null) {
      this.statusMessage.set(this.postConvertStatus);
      this.postConvertStatus = null;
      return;
    }
    this.setViewingStatus(event.snapshot);
  }

  // Opening another file in the archive. Since @mdzip/editor 1.4.8, (changed)
  // no longer fires for navigation (no archive bytes changed), so the
  // "Viewing <file>" label follows the selection from here instead.
  onWorkspaceSelectionChanged(snapshot: MdzipWorkspaceSnapshot): void {
    this.viewingMarkdown.set(isMarkdownPath(snapshot.currentPath));
    if (this.readerView()) {
      // Moving to another help page: the strip follows it.
      this.reader.pageShown(snapshot.currentPath ?? null);
      return;
    }
    if (this.postConvertStatus !== null) return;
    this.setViewingStatus(snapshot);
  }

  private setViewingStatus(snapshot: MdzipWorkspaceSnapshot): void {
    const displayName = this.documentStatusLabel(snapshot.currentPath);
    this.statusMessage.set(snapshot.dirty ? `Editing ${displayName}` : `Viewing ${displayName}`);
  }

  onWorkspacePreviewRendered(snapshot: MdzipWorkspaceSnapshot): void {
    for (const resolve of this.previewRenderedWaiters.splice(0)) resolve();
    void this.correctWorkspaceOrphansForHtmlImages(snapshot);
  }

  // Fires on every text change (including plain typing, which (changed) does
  // not) — the live feed for the status-bar document stats.
  onWorkspaceSnapshotChanged(snapshot: MdzipWorkspaceSnapshot): void {
    this.recomputeDocumentStats(snapshot);
  }

  // Status-bar label for the open document. For Markdown it's "<file>.md"; for
  // an MDZip archive it's "<entry> (<file>.mdz)" — you're viewing one entry of
  // a bundle. Uses the on-disk file name when saved, falling back to the archive
  // name (+ extension) for a document that only lives in memory.
  private documentStatusLabel(currentPath: string): string {
    const archive = this.currentArchive();
    const stem = archive?.name?.trim() || 'Untitled';
    if (this.sourceFormat() === 'markdown') {
      return archive?.path ? this.recentFileName(archive.path) : `${stem}.${this.mermaidFile() ?? 'md'}`;
    }
    const file = archive?.path ? this.recentFileName(archive.path) : `${stem}.mdz`;
    const entry = currentPath || archive?.manifest.entryPoint || 'index.md';
    return `${entry} (${file})`;
  }

  // The editor's (changed) only fires on structural edits, so plain-text typing
  // is tracked via the dedicated (dirtyChanged) signal instead. This is the
  // single source of truth for the Save button emphasis and the discard guard.
  onWorkspaceDirtyChanged(snapshot: MdzipWorkspaceSnapshot): void {
    this.scheduleStudioHtmlTagHighlight();
    this.isDirty.set(snapshot.dirty || this.unsavedAfterReload);
  }

  private markClean(): void {
    this.unsavedAfterReload = false;
    this.isDirty.set(false);
  }

  private markUnsavedAfterReload(): void {
    this.unsavedAfterReload = true;
    this.isDirty.set(true);
  }

  onColorSchemePreferenceChanged(preference: MdzipColorSchemePreference): void {
    this.colorScheme = preference;
    window.mdzipStudio?.setViewSetting?.('colorScheme', preference);
  }

  onPreviewWidthChanged(width: MdzipPreviewWidthChoice): void {
    this.previewWidth.set(width);
    window.mdzipStudio?.setViewSetting?.('previewWidth', width);
  }

  onOutlineVisibilityChanged(visible: boolean): void {
    // A help window's outline is its own: it doesn't change your saved setting.
    if (this.readerView()) return;
    this.outlineOptions.update((options) => ({ ...options, visible }));
    window.mdzipStudio?.setViewSetting?.('outlineVisible', visible);
  }

  // The outline button goes left, right, off: a change of side is saved like
  // View > Outline on the Left, whose check mark follows it.
  onOutlinePositionChanged(position: MdzipOutlinePosition): void {
    if (this.readerView()) return;
    this.outlineOptions.update((options) => ({ ...options, position }));
    window.mdzipStudio?.setViewSetting?.('outlinePosition', position);
  }

  onOutlineWidthChanged(width: number): void {
    if (this.readerView()) return;
    const rounded = Math.round(width);
    this.outlineOptions.update((options) => ({ ...options, width: rounded }));
    window.mdzipStudio?.setViewSetting?.('outlineWidth', rounded);
  }

  onWorkspaceManifestChanged(event: MdzipDocumentChangeEvent): void {
    // Manifest-only edits made inside the editor (e.g. title) no longer flow
    // through (changed) with rebuilt bytes; the editor delegates persistence
    // to the host. Sync the new manifest into app state; it is patched into
    // the archive bytes at save time.
    this.syncManifestFromWorkspace(event.snapshot.workspace?.manifest);
    void this.refreshDocumentStyle(event.snapshot.workspace?.manifest, this.latestWorkspaceBytes() ?? this.workspaceBytes());
  }

  // The document's stylesheet, read again when the document or its manifest
  // changes (a stylesheet edited as text: when it's next saved or flushed).
  private async refreshDocumentStyle(manifest: unknown, bytes: Uint8Array | null): Promise<void> {
    const run = ++this.documentStyleRun;
    const path = this.sourceFormat() === 'mdz' ? documentStylePath(manifest) : null;
    try {
      if (!path || !bytes) throw new Error('none');
      const archive = await MdzArchiveCore.open(bytes);
      const paths = new Set(archive.listPaths());
      if (!paths.has(path)) throw new Error('none');
      const css = await archive.readText(path);
      const key = `${path}\n${css}`;
      if (key === this.documentStyleKey && this.documentStyle()) return;
      const read = async (file: string) => (paths.has(file) ? archive.readDataUri(file) : null);
      const [preview, print] = await Promise.all([
        scopeDocumentStyle(css, path, 'preview', read),
        scopeDocumentStyle(css, path, 'print', read),
      ]);
      if (run !== this.documentStyleRun) return;
      this.documentStyleKey = key;
      this.documentStyle.set({ path, preview, print });
    } catch {
      if (run !== this.documentStyleRun) return;
      this.documentStyleKey = '';
      this.documentStyle.set(null);
    }
  }

  // The editor's manifest view (Document properties form + JSON editor, from
  // @mdzip/editor 2.5) is where the manifest is edited (#43). Save patches
  // Studio's copy (currentArchive) into the bytes, so that copy has to follow
  // the editor's, or the patch would put back the old values (and a removed
  // custom field). Called on manifest changes, structural changes, and after
  // every flush, which is when JSON typed into manifest.json is committed.
  private syncManifestFromWorkspace(workspaceManifest: unknown): void {
    if (this.sourceFormat() !== 'mdz') return;
    const manifest = (workspaceManifest ?? null) as Record<string, unknown> | null;
    if (!manifest || typeof manifest !== 'object') return;
    const title = typeof manifest['title'] === 'string' && manifest['title'] ? manifest['title'] : null;
    this.archiveService.currentArchive.update((archive) =>
      archive
        ? {
            ...archive,
            name: title ?? archive.name,
            mode: manifest['mode'] === 'project' ? 'project' : 'document',
            manifest: {
              ...archive.manifest,
              version: typeof manifest['mdz'] === 'string'
                ? manifest['mdz']
                : typeof (manifest['spec'] as { version?: unknown } | undefined)?.version === 'string'
                  ? (manifest['spec'] as { version: string }).version
                  : archive.manifest.version,
              mode: manifest['mode'] === 'project' ? 'project' : 'document',
              entryPoint: typeof manifest['entryPoint'] === 'string' ? manifest['entryPoint'] : archive.manifest.entryPoint,
              metadata: this.extractEditableManifestMetadata(manifest),
            },
          }
        : archive
    );
    this.saveValidationState.set('unchecked');
  }

  onWorkspaceSaved(event: MdzipWorkspaceSave): void {
    this.latestWorkspaceBytes.set(event.bytes);
    this.latestWorkspaceSnapshot.set(event.snapshot);
    this.validationIssues.set([
      ...event.snapshot.validation.errors.map((message) => ({ type: 'error' as const, message })),
      ...event.snapshot.validation.warnings.map((message) => ({ type: 'warning' as const, message })),
    ]);
    this.saveValidationState.set(event.snapshot.validation.errors.length === 0 ? 'valid' : 'invalid');
    this.statusMessage.set(`Saved ${event.snapshot.displayTitle}`);
  }

  onWorkspaceFailed(error: unknown): void {
    this.clearWorkspaceLoad(false);
    this.statusMessage.set(error instanceof Error ? error.message : 'MDZip editor failed');
  }

  validate(): void {
    const archive = this.currentArchive();
    if (!archive) return;
    const result = this.runValidationCheck(archive);
    this.statusMessage.set(result.valid ? 'Document checks passed' : 'Document has technical issues');
  }

  private runValidationCheck(archive: MDZipArchive): { valid: boolean; errors: ValidationError[] } {
    const snapshot = this.latestWorkspaceSnapshot();
    const latestBytes = this.latestWorkspaceBytes();
    if (snapshot && latestBytes) {
      const errors = [
        ...snapshot.validation.errors.map((message) => ({ type: 'error' as const, message })),
        ...snapshot.validation.warnings.map((message) => ({ type: 'warning' as const, message })),
      ];
      const valid = snapshot.validation.errors.length === 0;
      this.validationIssues.set(errors);
      this.saveValidationState.set(valid ? 'valid' : 'invalid');
      return { valid, errors };
    }

    const result = this.validationService.validateArchive(archive);
    this.validationIssues.set(result.errors);
    this.saveValidationState.set(result.valid ? 'valid' : 'invalid');
    return result;
  }

  treeNodeIcon(node: TreeNode<ArchiveTreeData>): string {
    if (node.data?.kind === 'folder') {
      return node.expanded ? 'lucideFolderOpen' : 'lucideFolder';
    }
    if (node.data?.kind === 'asset') {
      return node.data.asset && this.isImageAsset(node.data.asset) ? 'lucideImage' : 'lucideFile';
    }
    return 'lucideFilePen';
  }

  recentFileName(path: string): string {
    return path.replace(/\\/g, '/').split('/').pop() ?? path;
  }

  recentFileType(path: string): 'md' | 'mdz' {
    return /\.mdz$/i.test(path) ? 'mdz' : 'md';
  }

  // Prefer a cached .mdz manifest title; fall back to the bare file name.
  recentDisplayName(path: string): string {
    return this.recentTitles()[path] ?? this.recentFileName(path);
  }

  recentFilePath(path: string): string {
    return path.replace(/\\/g, '/');
  }

  formatSize(bytes: number): string {
    if (bytes === 0) return '-';
    const units = ['B', 'KB', 'MB', 'GB'];
    const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return `${(bytes / 1024 ** index).toFixed(1)} ${units[index]}`;
  }

  isImageAsset(asset: Asset): boolean {
    return asset.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp|ico|tiff?)$/i.test(asset.name);
  }

  assetDisplayName(asset: Asset): string {
    const parts = this.archivePathParts(asset.name);
    return parts.at(-1) ?? asset.name;
  }

  assetFolder(asset: Asset): string {
    const parts = this.archivePathParts(asset.name);
    return parts.length > 1 ? parts.slice(0, -1).join('/') : 'Document root';
  }

  trackById(_: number, item: { id: string }): string {
    return item.id;
  }

  selectArchiveTreeNode(node: TreeNode<ArchiveTreeData>): void {
    if (node.data?.document) {
      this.selectDocument(node.data.document.id);
    } else if (node.data?.asset) {
      this.selectAsset(node.data.asset.id);
    }
  }

  private parseArchiveDraft(text: string, fallbackName: string, filePath?: string): MDZipArchive {
    const parsed = JSON.parse(text) as Partial<MDZipArchive>;
    if (!parsed.documents || !parsed.manifest) {
      throw new Error('This file is not an MDZip Studio JSON draft.');
    }

    return {
      name: parsed.name ?? fallbackName,
      path: filePath ?? parsed.path,
      mode: parsed.mode === 'project' ? 'project' : 'document',
      documents: parsed.documents.map((document) => ({
        ...document,
        modified: new Date(document.modified),
      })),
      assets: parsed.assets ?? [],
      manifest: parsed.manifest,
    };
  }

  private async parseMdzBytes(bytes: Uint8Array, name: string, filePath?: string): Promise<MDZipArchive> {
    const mdz = await MdzArchiveCore.open(bytes);
    const manifest = await mdz.readManifest();
    const entries = mdz.listEntries().filter((entry) => !entry.isDirectory);
    const documents: Document[] = [];
    const assets: Asset[] = [];

    for (const entry of entries) {
      if (entry.path === 'manifest.json') continue;
      if (entry.isMarkdown) {
        documents.push({
          id: crypto.randomUUID(),
          name: entry.path,
          content: '', // workspace reads content directly from bytes; no need to extract upfront
          modified: new Date(),
        });
      } else {
        // Size and preview are loaded lazily; reading bytes at parse time is too slow for large archives.
        assets.push({
          id: crypto.randomUUID(),
          name: entry.path,
          type: entry.isImage ? this.imageMimeType(entry.path) : 'application/octet-stream',
          size: 0,
          previewUrl: undefined,
        });
      }
    }

    const entryPoint = manifest?.entryPoint ?? documents[0]?.name ?? 'index.md';
    return {
      name: manifest?.title ?? name.replace(/\.mdz$/i, ''),
      path: filePath,
      mode: manifest?.mode ?? 'document',
      documents,
      assets,
      manifest: {
        version: manifest?.version ?? manifest?.spec?.version ?? '1.0.0',
        mode: manifest?.mode ?? 'document',
        entryPoint,
        metadata: this.extractEditableManifestMetadata(manifest as Record<string, unknown> | null),
      },
    };
  }

  private static readonly EDITABLE_MANIFEST_KEYS: readonly string[] = [
    'author',
    'description',
    'keywords',
    'language',
    'license',
    'cover',
  ];

  private toMdzManifest(archive: MDZipArchive, current: MdzManifest | null = null): MdzManifest {
    const metadata = this.editableManifestMetadata(archive.manifest.metadata);
    const updates: Record<string, unknown> = {
      title: archive.name,
      mode: archive.mode,
      entryPoint: archive.manifest.entryPoint,
    };
    // Absent editable fields are passed as null so updateManifest clears them
    // (fields the user emptied in the Internals tab must not survive a merge).
    for (const key of AppComponent.EDITABLE_MANIFEST_KEYS) {
      updates[key] = key in metadata ? metadata[key] : null;
    }
    const manifest = MdzPackagerCore.updateManifest(
      current,
      updates as Parameters<typeof MdzPackagerCore.updateManifest>[1]
    );
    // Carry custom metadata keys the spec helpers don't model. 'authors' is
    // derived from 'author' by updateManifest, so a stale copy must not win.
    for (const [key, value] of Object.entries(metadata)) {
      if (!AppComponent.EDITABLE_MANIFEST_KEYS.includes(key) && key !== 'authors') {
        (manifest as unknown as Record<string, unknown>)[key] = value;
      }
    }
    manifest.producer = {
      ...manifest.producer,
      application: { name: 'MDZip Studio', version: APP_VERSION },
    };
    return manifest;
  }

  private extractEditableManifestMetadata(manifest: Record<string, unknown> | null | undefined): Record<string, unknown> {
    if (!manifest) {
      return {};
    }
    return this.editableManifestMetadata(manifest);
  }

  private editableManifestMetadata(metadata: Record<string, unknown> | undefined): Record<string, unknown> {
    if (!metadata) {
      return {};
    }
    const {
      mdz: _mdz,
      spec: _spec,
      producer: _producer,
      title: _title,
      mode: _mode,
      entryPoint: _entryPoint,
      version: _version,
      modified: _modified,
      files: _files,
      ...editable
    } = metadata;
    return editable;
  }

  private toSafeFilename(name: string): string {
    return name.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'archive';
  }

  private bumpWorkspaceRevision(): void {
    void this.rebuildWorkspaceBytes();
  }

  private buildTree(items: Document[], kind: 'document'): TreeNode<ArchiveTreeData>[];
  private buildTree(items: Asset[], kind: 'asset'): TreeNode<ArchiveTreeData>[];
  private buildTree(items: Array<Document | Asset>, kind: 'document' | 'asset'): TreeNode<ArchiveTreeData>[] {
    const root: TreeNode<ArchiveTreeData>[] = [];

    for (const item of items) {
      const parts = this.archivePathParts(item.name);
      let siblings = root;
      let currentPath = '';

      parts.forEach((part, index) => {
        currentPath = currentPath ? `${currentPath}/${part}` : part;
        const isLeaf = index === parts.length - 1;

        if (isLeaf) {
          siblings.push({
            key: `${kind}:${currentPath}`,
            label: part,
            leaf: true,
            data: {
              kind,
              path: currentPath,
              document: kind === 'document' ? (item as Document) : undefined,
              asset: kind === 'asset' ? (item as Asset) : undefined,
            },
          });
          return;
        }

        let folder = siblings.find(
          (node) => node.data?.kind === 'folder' && node.label?.toLocaleLowerCase() === part.toLocaleLowerCase()
        );
        if (!folder) {
          folder = {
            key: `folder:${currentPath}`,
            label: part,
            expanded: true,
            children: [],
            selectable: false,
            data: {
              kind: 'folder',
              path: currentPath,
            },
          };
          siblings.push(folder);
        }
        siblings = folder.children ?? [];
      });
    }

    return this.sortTree(root);
  }

  private findTreeNode(
    nodes: TreeNode<ArchiveTreeData>[],
    predicate: (node: TreeNode<ArchiveTreeData>) => boolean
  ): TreeNode<ArchiveTreeData> | null {
    for (const node of nodes) {
      if (predicate(node)) {
        return node;
      }
      const match = this.findTreeNode(node.children ?? [], predicate);
      if (match) {
        return match;
      }
    }
    return null;
  }

  private archivePathParts(path: string): string[] {
    return path
      .replace(/\\/g, '/')
      .split('/')
      .map((part) => part.trim())
      .filter(Boolean);
  }

  private imageMimeType(path: string): string {
    const extension = path.split('.').pop()?.toLocaleLowerCase();
    switch (extension) {
      case 'apng': return 'image/apng';
      case 'avif': return 'image/avif';
      case 'bmp': return 'image/bmp';
      case 'gif': return 'image/gif';
      case 'ico': return 'image/x-icon';
      case 'jpg':
      case 'jpeg': return 'image/jpeg';
      case 'png': return 'image/png';
      case 'svg': return 'image/svg+xml';
      case 'tif':
      case 'tiff': return 'image/tiff';
      case 'webp': return 'image/webp';
      default: return 'image/*';
    }
  }

  private sortTree(nodes: TreeNode<ArchiveTreeData>[]): TreeNode<ArchiveTreeData>[] {
    return nodes
      .map((node) => ({
        ...node,
        children: this.sortTree(node.children ?? []),
      }))
      .sort((a, b) => {
        if (a.data?.kind === 'folder' && b.data?.kind !== 'folder') return -1;
        if (a.data?.kind !== 'folder' && b.data?.kind === 'folder') return 1;
        return (a.label ?? '').localeCompare(b.label ?? '', undefined, { sensitivity: 'base' });
      });
  }
}

// A Markdown page of the document (not a picture, the manifest or another file).
function isMarkdownPath(path: string | null | undefined): boolean {
  return !path || /\.(?:md|markdown)$/i.test(path);
}
