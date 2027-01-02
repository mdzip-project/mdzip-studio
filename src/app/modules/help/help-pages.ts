// Studio's help: these mdzip.org pages, packed into one project-mode
// archive (src/assets/help/mdzip-studio-help.mdz) by
// scripts/sync-help-docs.mjs, so the help window can move between them with
// the editor's file list and links.
// Plain data, no Angular: the sync script and the Electron tests import it too.

export interface HelpPage {
  // The page on mdzip.org: docs-src/<slug>.mdz, published at docs/<slug>.html.
  slug: string;
  // A page outside the docs: page_src/<slug>.mdz, published at <slug>.html.
  topLevel?: boolean;
  // Its file in the help archive.
  file: string;
  // Its name in the help window's strip.
  title: string;
}

// Help > Privacy Policy opens this one (electron/main.js names it too).
export const PRIVACY_PAGE = 'privacy.md';

export const HELP_PAGES: readonly HelpPage[] = [
  { slug: 'studio-help', file: 'index.md', title: 'MDZip Studio Help' },
  { slug: 'studio-getting-started', file: 'getting-started.md', title: 'Getting Started' },
  { slug: 'studio-import-export', file: 'import-export.md', title: 'Import and Export' },
  { slug: 'studio-system-integration', file: 'system-integration.md', title: 'System Integration' },
  // Here so it can be read offline, and where mdzip.org is blocked.
  { slug: 'privacy', file: PRIVACY_PAGE, title: 'Privacy Policy', topLevel: true },
];

export const HELP_ARCHIVE_TITLE = 'MDZip Studio Help';
export const HELP_SITE = 'https://mdzip.org/';

// Where a help page is on the site, from its root: docs/studio-help.html.
export function helpPageSitePath(page: Pick<HelpPage, 'slug' | 'topLevel'>): string {
  return `${page.topLevel ? '' : 'docs/'}${page.slug}.html`;
}

// The page online, at `anchor` when given; null for a file that isn't a help page.
export function helpPageOnlineUrl(file: string, anchor: string | null = null): string | null {
  const page = HELP_PAGES.find((candidate) => candidate.file === file);
  return page ? `${HELP_SITE}${helpPageSitePath(page)}${anchor ? `#${anchor}` : ''}` : null;
}

export function helpPageTitle(file: string): string | null {
  return HELP_PAGES.find((candidate) => candidate.file === file)?.title ?? null;
}
