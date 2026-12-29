// What the start screen's panel says: the highlights of this release and the
// tips. Plain data, no Angular: the Electron tests check its help links too.

export type StudioPlatform = 'win32' | 'darwin' | 'linux';

export interface HelpLink {
  // A page of Studio's help, and a heading id on it.
  page: string;
  anchor: string;
}

export interface Highlight {
  title: string;
  text: string;
  help?: HelpLink;
  // Only there (everywhere, without it).
  platform?: StudioPlatform;
}

export interface Tip extends Highlight {
  id: string;
}

// Shown once after updating to this minor version. For each release with
// something new to see: change `version` and pick three or four.
export const WHATS_NEW: { version: string; highlights: readonly Highlight[] } = {
  version: '1.11',
  highlights: [
    {
      platform: 'win32',
      title: 'Previews in File Explorer',
      text: 'Markdown files as well as .mdz, with their pictures. Installing them takes seconds now.',
      help: { page: 'system-integration.md', anchor: 'explorer-previews' },
    },
    {
      platform: 'darwin',
      title: 'Previews in Finder',
      text: 'Select a .mdz or Markdown file and press Space.',
    },
    {
      platform: 'linux',
      title: 'Previews in your file manager',
      text: 'Select a .mdz or Markdown file and press Space, in GNOME Files or Nemo.',
      help: { page: 'system-integration.md', anchor: 'linux-previews' },
    },
    {
      title: 'A look before you open',
      text: 'Point at a recent file to see its first page here.',
    },
    {
      title: 'Mermaid diagram files',
      text: 'Open a .mmd file to see the diagram beside its source, drawn again as you type.',
      help: { page: 'getting-started.md', anchor: 'opening-documents' },
    },
    {
      title: 'Light or dark, everywhere',
      text: 'View → Appearance changes all of Studio, or follows your computer.',
      help: { page: 'getting-started.md', anchor: 'source-preview-and-split' },
    },
  ],
};

export const TIPS: readonly Tip[] = [
  {
    id: 'paste-picture',
    title: 'Paste a picture straight into your text',
    text: 'In an .mdz it goes inside the document, so it travels with it.',
    help: { page: 'getting-started.md', anchor: 'images' },
  },
  {
    id: 'import',
    title: 'Start from a Word document',
    text: 'File → Import… turns it into an .mdz, pictures included.',
    help: { page: 'import-export.md', anchor: 'importing-a-word-document' },
  },
  {
    id: 'outline',
    title: 'Find your way around a long document',
    text: 'The outline lists the headings. Click one to jump to it.',
    help: { page: 'getting-started.md', anchor: 'the-outline' },
  },
  {
    id: 'web-images',
    title: 'Keep pictures from the web',
    text: 'File → Download Web Images… puts them inside the document, so they show offline too.',
    help: { page: 'getting-started.md', anchor: 'images-from-the-web' },
  },
  {
    id: 'export',
    title: 'Send it to someone without Studio',
    text: 'File → Export… makes a Word document, a PDF or a web page.',
    help: { page: 'import-export.md', anchor: 'export' },
  },
  {
    id: 'pack-folder',
    title: 'Turn a folder into one file',
    text: 'File → Pack Folder to .mdz… gathers its Markdown files and pictures.',
    help: { page: 'getting-started.md', anchor: 'packing-a-folder' },
  },
  {
    id: 'other-files',
    title: 'Carry other files along',
    text: 'An .mdz can hold a spreadsheet or a Word document too. Open one from the contents pane, and what you save comes back.',
    help: { page: 'getting-started.md', anchor: 'other-kinds-of-files' },
  },
  {
    id: 'md-default',
    platform: 'win32',
    title: 'Open .md files with a double-click',
    text: 'Help → System Integration… shows which app opens them, and lets you choose Studio.',
    help: { page: 'system-integration.md', anchor: 'opening-md-files' },
  },
];

export type StartPanelKind = 'welcome' | 'whats-new' | 'tip';

export interface StartPanelState {
  // The welcome is over: closed, or there was a recent file.
  welcomed: boolean;
  // The minor version whose highlights were closed, or that Studio began with.
  seen: string | null;
}

export const minorVersion = (version: string) => version.split('.').slice(0, 2).join('.');

// Which panel to show. No state is a Studio from before the panel when there
// are recent files, and a first run when there are none.
export function startPanelKind(
  state: StartPanelState | null,
  hasRecents: boolean,
  version: string,
  whatsNew = WHATS_NEW.version,
): StartPanelKind {
  if (!state?.welcomed && !hasRecents) return 'welcome';
  return minorVersion(version) === whatsNew && state?.seen !== whatsNew ? 'whats-new' : 'tip';
}
