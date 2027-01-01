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
// something new to see: change `version` and `since`, and pick three to five.
// `since` is the version most people are coming from, when the one just before
// was out too briefly for many to have it.
export const WHATS_NEW: { version: string; since: string; highlights: readonly Highlight[] } = {
  version: '1.12',
  since: '1.10',
  highlights: [
    {
      platform: 'win32',
      title: 'See and find documents in File Explorer',
      text: 'Previews, thumbnails, and search that looks inside .mdz files. On Mac and Linux too.',
      help: { page: 'system-integration.md', anchor: 'searching-inside-mdz-files' },
    },
    {
      platform: 'darwin',
      title: 'See and find documents in Finder',
      text: 'Quick Look previews, thumbnails, and Spotlight search that looks inside .mdz files. On Windows and Linux too.',
      help: { page: 'system-integration.md', anchor: 'searching-inside-mdz-files' },
    },
    {
      platform: 'linux',
      title: 'See and find documents in your file manager',
      text: 'Previews, thumbnails, and search that looks inside .mdz files. On Windows and Mac too.',
      help: { page: 'system-integration.md', anchor: 'searching-inside-mdz-files' },
    },
    {
      title: 'Math',
      text: 'Write a formula like $x^2$ and the preview, prints and PDFs draw it.',
      help: { page: 'getting-started.md', anchor: 'math' },
    },
    {
      title: 'A new icon for Studio',
      text: 'A folder with a pencil, so you can tell the app from your .mdz files.',
    },
    {
      title: 'Pin your recent files',
      text: 'Point at one and choose its pin to keep it at the top.',
      help: { page: 'getting-started.md', anchor: 'the-start-screen' },
    },
    {
      title: 'Try new features early',
      text: 'Turn on Get beta versions in Help → About.',
      help: { page: 'getting-started.md', anchor: 'getting-help' },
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
